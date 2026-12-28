const { prisma, toNumber, toDateStr, logAudit } = require('../db/prisma');
const {
  roundCurrency,
  getTodayDateString,
  parseDateUTC,
  addDaysUTC,
  calculateOverdueDays,
  computeBounceChargeForPeriod,
} = require('../utils/emiMath');
const { syncOverdueInstallments } = require('./emiService');

/**
 * Idempotently evaluates all overdue unpaid/partially-paid EMI installments and
 * inserts automatic bounce charges for every completed bounce interval (default 15 days)
 * that has not yet been charged.
 *
 * Protected at THREE layers against duplicates:
 *   1. In-transaction lookup of existing (installmentId, chargePeriod) rows (even if Paid/Waived/Reversed)
 *   2. PostgreSQL partial UNIQUE index `emi_bounces_installment_charge_period_key`
 *   3. Graceful catch of Prisma P2002 unique violations
 */
async function processOverdueBounceCharges({
  asOfDate = null,
  triggerSource = 'cron',
  triggeredByUserId = null,
  customerId = null,
} = {}) {
  const todayStr = asOfDate && /^\d{4}-\d{2}-\d{2}$/.test(asOfDate) ? asOfDate : getTodayDateString();
  const todayDate = parseDateUTC(todayStr);

  await syncOverdueInstallments(prisma);

  const overdueInstallments = await prisma.emiInstallment.findMany({
    where: {
      dueDate: { lt: todayDate },
      ...(customerId ? { customerId } : {}),
    },
    include: {
      emiAccount: true,
      customer: { select: { id: true, customerCode: true, fullName: true } },
    },
    orderBy: [{ dueDate: 'asc' }, { installmentNumber: 'asc' }],
  });

  const summary = {
    asOfDate: todayStr,
    triggerSource,
    evaluatedInstallments: 0,
    chargesCreated: 0,
    totalNewChargeAmount: 0,
    skippedDuplicates: 0,
    createdIds: [],
  };

  for (const inst of overdueInstallments) {
    const emiAmount = toNumber(inst.emiAmount);
    const paidAmount = toNumber(inst.paidAmount);
    if (paidAmount + 0.009 >= emiAmount) {
      continue; // Fully paid: stop further bounce charges
    }

    const account = inst.emiAccount;
    const intervalDays = Math.max(1, Number(account.bounceIntervalDays || 15));
    const dueDateStr = toDateStr(inst.dueDate);
    const overdueDays = calculateOverdueDays(dueDateStr, todayStr);
    const eligiblePeriods = Math.floor(overdueDays / intervalDays);

    if (eligiblePeriods < 1) {
      continue;
    }

    summary.evaluatedInstallments += 1;

    await prisma.$transaction(async (tx) => {
      // Re-read installment balance inside transaction to avoid race with payment
      const freshInst = await tx.emiInstallment.findUnique({ where: { id: inst.id } });
      if (!freshInst || toNumber(freshInst.paidAmount) + 0.009 >= toNumber(freshInst.emiAmount)) {
        return;
      }

      const existingAutoBounces = await tx.emiBounce.findMany({
        where: { installmentId: inst.id, chargePeriod: { not: null } },
        orderBy: { chargePeriod: 'asc' },
      });

      const existingPeriods = new Set(existingAutoBounces.map((b) => b.chargePeriod));
      let runningTotal = roundCurrency(
        existingAutoBounces
          .filter((b) => b.status !== 'Reversed')
          .reduce((s, b) => s + (toNumber(b.newBounceAmount) || toNumber(b.bounceAmount)), 0)
      );

      for (let period = 1; period <= eligiblePeriods; period += 1) {
        if (existingPeriods.has(period)) {
          summary.skippedDuplicates += 1;
          continue;
        }

        const calc = computeBounceChargeForPeriod({
          period,
          initialBounceAmount: toNumber(account.initialBounceAmount),
          additionalBounceAmount: toNumber(account.additionalBounceAmount),
          previousCumulative: runningTotal,
          maximumBounceAmount:
            account.maximumBounceAmount !== null && account.maximumBounceAmount !== undefined
              ? toNumber(account.maximumBounceAmount)
              : null,
          emiAmount: toNumber(freshInst.emiAmount),
          paidAmount: toNumber(freshInst.paidAmount),
          partialPaymentPolicy: account.partialPaymentPolicy || 'CHARGE_IF_UNPAID',
        });

        if (calc.newCharge <= 0.009) {
          continue;
        }

        const periodOverdueDays = period * intervalDays;
        const chargeDateStr = addDaysUTC(dueDateStr, periodOverdueDays);
        const label = period === 1 ? 'Initial' : 'Additional';

        try {
          const created = await tx.emiBounce.create({
            data: {
              emiAccountId: account.id,
              installmentId: inst.id,
              customerId: inst.customerId,
              deviceId: account.deviceId,
              emiDueDate: parseDateUTC(dueDateStr),
              bounceDate: parseDateUTC(chargeDateStr),
              overdueDays: periodOverdueDays,
              chargePeriod: period,
              previousBounceAmount: runningTotal,
              newBounceAmount: calc.newCharge,
              bounceAmount: calc.newCharge,
              penaltyAmount: 0,
              totalBounceAmount: calc.totalBounce,
              paidAmount: 0,
              waivedAmount: 0,
              isAutoGenerated: true,
              bounceReason: `${label} overdue bounce charge (${periodOverdueDays} days overdue, Period #${period})`,
              status: 'Pending',
              notes: `Auto-generated via ${triggerSource}. Interval: ${intervalDays} days. Policy: ${account.partialPaymentPolicy}.`,
            },
          });

          await logAudit(tx, {
            userId: triggeredByUserId,
            action: 'AUTO_BOUNCE_CHARGE',
            entityType: 'emi_bounce',
            entityId: created.id,
            details: {
              triggerSource,
              customerCode: inst.customer.customerCode,
              installmentNumber: inst.installmentNumber,
              dueDate: dueDateStr,
              chargeDate: chargeDateStr,
              overdueDays: periodOverdueDays,
              chargePeriod: period,
              previousBounceAmount: runningTotal,
              newBounceAmount: calc.newCharge,
              totalBounceAmount: calc.totalBounce,
            },
          });

          runningTotal = calc.totalBounce;
          existingPeriods.add(period);
          summary.chargesCreated += 1;
          summary.totalNewChargeAmount = roundCurrency(summary.totalNewChargeAmount + calc.newCharge);
          summary.createdIds.push(created.id);
        } catch (err) {
          if (err && err.code === 'P2002') {
            summary.skippedDuplicates += 1;
          } else {
            throw err;
          }
        }
      }
    });
  }

  return summary;
}

module.exports = { processOverdueBounceCharges };
