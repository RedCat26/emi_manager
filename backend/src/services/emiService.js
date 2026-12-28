const { prisma, toNumber, toDateStr } = require('../db/prisma');
const {
  roundCurrency,
  generateInstallmentSchedule,
  computeInstallmentStatus,
  getTodayDateString,
  parseDateUTC,
} = require('../utils/emiMath');
const { AppError } = require('../utils/errors');
const { getFixedBounceAmount } = require('./settingsService');

async function nextCustomerCode(tx = prisma, tenantId) {
  const count = await tx.customer.count({ where: { tenantId } });
  let seq = count + 1;
  while (true) {
    const code = `CUST-${String(seq).padStart(4, '0')}`;
    const exists = await tx.customer.findFirst({ where: { tenantId, customerCode: code }, select: { id: true } });
    if (!exists) return code;
    seq += 1;
  }
}

async function nextLoanId(tx = prisma, tenantId) {
  const year = new Date().getUTCFullYear();
  const prefix = `EMI-${year}-`;
  const existing = await tx.customer.findMany({
    where: { tenantId, loanId: { startsWith: prefix } },
    select: { loanId: true },
  });
  let maxSeq = 0;
  for (const row of existing) {
    const tail = Number(String(row.loanId).slice(prefix.length));
    if (Number.isInteger(tail) && tail > maxSeq) maxSeq = tail;
  }
  let seq = maxSeq + 1;
  while (true) {
    const loanId = `${prefix}${String(seq).padStart(4, '0')}`;
    const dup = await tx.customer.findFirst({ where: { tenantId, loanId }, select: { id: true } });
    if (!dup) return loanId;
    seq += 1;
  }
}

async function nextAccountCode(tx = prisma, tenantId) {
  const count = await tx.emiAccount.count({ where: { tenantId } });
  let seq = count + 1;
  while (true) {
    const code = `EMI-${String(seq).padStart(4, '0')}`;
    const exists = await tx.emiAccount.findFirst({ where: { tenantId, accountCode: code }, select: { id: true } });
    if (!exists) return code;
    seq += 1;
  }
}

/**
 * Resolves a payment method ID from either a UUID or a method name/code.
 */
async function resolvePaymentMethodId(tx, { paymentMethodId, paymentMethodName }) {
  if (paymentMethodId) {
    const row = await tx.paymentMethod.findUnique({ where: { id: paymentMethodId } });
    if (!row) throw new AppError(400, 'Selected payment method does not exist');
    return row.id;
  }
  if (paymentMethodName) {
    const row = await tx.paymentMethod.findFirst({
      where: {
        OR: [
          { name: { equals: paymentMethodName, mode: 'insensitive' } },
          { code: { equals: paymentMethodName.replace(/\s+/g, '_'), mode: 'insensitive' } },
        ],
      },
    });
    if (row) return row.id;
    const created = await tx.paymentMethod.create({
      data: {
        name: paymentMethodName,
        code: paymentMethodName.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 30),
        isActive: true,
      },
    });
    return created.id;
  }
  return null;
}

/**
 * Idempotently syncs payment_status of installments when due_date has passed.
 */
async function syncOverdueInstallments(client = prisma, tenantId = null) {
  const todayStr = getTodayDateString();
  const todayDate = parseDateUTC(todayStr);

  if (tenantId) {
    await client.$executeRaw`
      UPDATE "emi_installments"
      SET "payment_status" = CASE
        WHEN "paid_amount" + 0.009 >= "emi_amount" THEN 'Paid'::"InstallmentPaymentStatus"
        WHEN "due_date" < ${todayDate}::date THEN 'Overdue'::"InstallmentPaymentStatus"
        WHEN "paid_amount" > 0 THEN 'Partial'::"InstallmentPaymentStatus"
        ELSE 'Pending'::"InstallmentPaymentStatus"
      END,
      "updated_at" = NOW()
      WHERE "tenant_id" = ${tenantId}::uuid
        AND "payment_status" <> (
          CASE
            WHEN "paid_amount" + 0.009 >= "emi_amount" THEN 'Paid'::"InstallmentPaymentStatus"
            WHEN "due_date" < ${todayDate}::date THEN 'Overdue'::"InstallmentPaymentStatus"
            WHEN "paid_amount" > 0 THEN 'Partial'::"InstallmentPaymentStatus"
            ELSE 'Pending'::"InstallmentPaymentStatus"
          END
        )
    `;
    return;
  }

  await client.$executeRaw`
    UPDATE "emi_installments"
    SET "payment_status" = CASE
      WHEN "paid_amount" + 0.009 >= "emi_amount" THEN 'Paid'::"InstallmentPaymentStatus"
      WHEN "due_date" < ${todayDate}::date THEN 'Overdue'::"InstallmentPaymentStatus"
      WHEN "paid_amount" > 0 THEN 'Partial'::"InstallmentPaymentStatus"
      ELSE 'Pending'::"InstallmentPaymentStatus"
    END,
    "updated_at" = NOW()
    WHERE "payment_status" <> (
      CASE
        WHEN "paid_amount" + 0.009 >= "emi_amount" THEN 'Paid'::"InstallmentPaymentStatus"
        WHEN "due_date" < ${todayDate}::date THEN 'Overdue'::"InstallmentPaymentStatus"
        WHEN "paid_amount" > 0 THEN 'Partial'::"InstallmentPaymentStatus"
        ELSE 'Pending'::"InstallmentPaymentStatus"
      END
    )
  `;
}

async function syncAccountStatusTx(tx, emiAccountId) {
  const installments = await tx.emiInstallment.findMany({
    where: { emiAccountId },
    select: { emiAmount: true, paidAmount: true },
  });
  if (!installments.length) return;
  const allPaid = installments.every((i) => toNumber(i.paidAmount) + 0.009 >= toNumber(i.emiAmount));
  const account = await tx.emiAccount.findUnique({ where: { id: emiAccountId }, select: { status: true } });
  if (!account || account.status === 'Closed') return;

  const nextStatus = allPaid ? 'Completed' : 'Active';
  if (account.status !== nextStatus) {
    await tx.emiAccount.update({
      where: { id: emiAccountId },
      data: { status: nextStatus },
    });
  }
}

async function checkDuplicateImei(client, tenantId, imei, excludeDeviceId = null) {
  const existing = await client.device.findFirst({
    where: {
      tenantId,
      imei: String(imei).trim(),
      ...(excludeDeviceId ? { id: { not: excludeDeviceId } } : {}),
    },
    include: {
      customer: {
        select: { id: true, customerCode: true, fullName: true, phone: true },
      },
    },
  });
  if (!existing) return null;
  return {
    id: existing.id,
    imei: existing.imei,
    device_name: existing.deviceName,
    customer_id: existing.customer.id,
    customer_code: existing.customer.customerCode,
    customer_name: existing.customer.fullName,
    phone: existing.customer.phone,
  };
}

/**
 * Creates an EMI account and auto-generates monthly installments inside a Prisma transaction.
 */
async function createEmiAccountWithInstallmentsTx(tx, payload) {
  const tenantId = payload.tenantId;
  if (!tenantId) throw new AppError(500, 'Tenant context missing for EMI creation');
  const devicePrice = roundCurrency(payload.devicePrice);
  const downPayment = roundCurrency(payload.downPayment || 0);
  if (devicePrice <= 0) {
    throw new AppError(400, 'Device price must be greater than zero');
  }
  if (downPayment > devicePrice) {
    throw new AppError(400, 'Down payment cannot exceed device price');
  }

  const remainingAmount = roundCurrency(devicePrice - downPayment);
  const durationMonths = Number(payload.durationMonths);
  const dueDay = Number(payload.dueDay);
  const monthlyEmiAmount = payload.monthlyEmiAmount
    ? roundCurrency(payload.monthlyEmiAmount)
    : roundCurrency(remainingAmount / durationMonths);

  if (remainingAmount > 0 && monthlyEmiAmount <= 0) {
    throw new AppError(400, 'Monthly EMI amount must be greater than zero');
  }

  const { installments, totalEmiPayable } = generateInstallmentSchedule({
    startDate: payload.startDate,
    durationMonths,
    monthlyDueDay: dueDay,
    monthlyEmiAmount,
    financedAmount: remainingAmount,
  });

  const accountCode = await nextAccountCode(tx, tenantId);
  const defaultFixedBounce = await getFixedBounceAmount(tx);
  const fixedBounce =
    payload.initialBounceAmount !== undefined && payload.initialBounceAmount !== null
      ? roundCurrency(payload.initialBounceAmount)
      : defaultFixedBounce;

  const account = await tx.emiAccount.create({
    data: {
      tenantId,
      accountCode,
      customerId: payload.customerId,
      deviceId: payload.deviceId,
      devicePrice,
      downPayment,
      remainingAmount,
      monthlyEmiAmount,
      totalEmiPayable,
      startDate: parseDateUTC(payload.startDate),
      durationMonths,
      dueDay,
      initialBounceAmount: fixedBounce,
      additionalBounceAmount: 0,
      bounceIntervalDays: 0,
      maximumBounceAmount: fixedBounce,
      partialPaymentPolicy: payload.partialPaymentPolicy || 'CHARGE_IF_UNPAID',
      status: 'Active',
      notes: payload.notes || null,
    },
  });

  const today = getTodayDateString();
  await tx.emiInstallment.createMany({
    data: installments.map((inst) => ({
      tenantId,
      emiAccountId: account.id,
      customerId: payload.customerId,
      installmentNumber: inst.installmentNumber,
      emiAmount: inst.emiAmount,
      dueDate: parseDateUTC(inst.dueDate),
      paidAmount: 0,
      paymentStatus: computeInstallmentStatus(inst.emiAmount, 0, inst.dueDate, today),
    })),
  });

  return {
    id: account.id,
    accountCode: account.accountCode,
    devicePrice,
    downPayment,
    remainingAmount,
    monthlyEmiAmount,
    totalEmiPayable,
    installmentCount: installments.length,
  };
}

/**
 * Records a regular EMI payment (supports partial and FIFO multi-installment allocation)
 * inside a Prisma transaction. Bounce charges are NEVER inserted here.
 */
async function recordEmiPaymentTx(tx, payload, recordedById) {
  const tenantId = payload.tenantId;
  if (!tenantId) throw new AppError(500, 'Tenant context missing for EMI payment');
  const amount = roundCurrency(payload.amount);
  if (amount <= 0) {
    throw new AppError(400, 'Payment amount must be greater than zero');
  }

  let emiAccountId = payload.emiAccountId || null;
  let targetInstallmentId = payload.installmentId || null;

  if (targetInstallmentId) {
    const inst = await tx.emiInstallment.findFirst({
      where: { id: targetInstallmentId, tenantId },
      select: { id: true, emiAccountId: true },
    });
    if (!inst) throw new AppError(404, 'EMI installment not found');
    emiAccountId = inst.emiAccountId;
  }

  const account = await tx.emiAccount.findFirst({
    where: { id: emiAccountId, tenantId },
    select: { id: true, customerId: true },
  });
  if (!account) throw new AppError(404, 'EMI account not found');

  const allInstallments = await tx.emiInstallment.findMany({
    where: { emiAccountId, tenantId },
    orderBy: { installmentNumber: 'asc' },
  });

  const openInstallments = allInstallments.filter(
    (i) => toNumber(i.paidAmount) + 0.009 < toNumber(i.emiAmount)
  );
  if (!openInstallments.length) {
    throw new AppError(400, 'All installments for this EMI account are already fully paid');
  }

  const totalRemaining = roundCurrency(
    openInstallments.reduce((sum, i) => sum + (toNumber(i.emiAmount) - toNumber(i.paidAmount)), 0)
  );
  if (amount > totalRemaining + 0.01) {
    throw new AppError(
      400,
      `Payment amount (${amount.toFixed(2)}) exceeds total remaining EMI balance (${totalRemaining.toFixed(2)})`,
      { code: 'OVERPAYMENT_EXCEEDS_BALANCE' }
    );
  }

  const ordered = targetInstallmentId
    ? [
        ...openInstallments.filter((i) => i.id === targetInstallmentId),
        ...openInstallments.filter((i) => i.id !== targetInstallmentId),
      ]
    : openInstallments;

  const paymentMethodId = await resolvePaymentMethodId(tx, {
    paymentMethodId: payload.paymentMethodId,
    paymentMethodName: payload.paymentMethod,
  });

  const paymentTimestamp = payload.paymentDate ? new Date(payload.paymentDate) : new Date();
  if (Number.isNaN(paymentTimestamp.getTime())) {
    throw new AppError(400, 'Invalid payment date');
  }

  const today = getTodayDateString();
  let remainingToAllocate = amount;
  const allocations = [];

  for (const inst of ordered) {
    if (remainingToAllocate <= 0.009) break;
    const due = roundCurrency(toNumber(inst.emiAmount) - toNumber(inst.paidAmount));
    if (due <= 0.009) continue;

    const applied = roundCurrency(Math.min(remainingToAllocate, due));
    const newPaid = roundCurrency(toNumber(inst.paidAmount) + applied);
    const dueDateStr = toDateStr(inst.dueDate);
    const newStatus = computeInstallmentStatus(toNumber(inst.emiAmount), newPaid, dueDateStr, today);

    await tx.emiInstallment.update({
      where: { id: inst.id },
      data: {
        paidAmount: newPaid,
        paymentDate: paymentTimestamp,
        paymentStatus: newStatus,
      },
    });

    const created = await tx.emiPayment.create({
      data: {
        tenantId,
        emiAccountId,
        installmentId: inst.id,
        customerId: account.customerId,
        paymentMethodId,
        amount: applied,
        paymentDate: paymentTimestamp,
        transactionReference: payload.transactionReference || null,
        notes: payload.notes || null,
        recordedById: recordedById || null,
      },
    });

    allocations.push({
      id: created.id,
      installmentId: inst.id,
      installmentNumber: inst.installmentNumber,
      amount: applied,
      newStatus,
      newPaidAmount: newPaid,
    });

    remainingToAllocate = roundCurrency(remainingToAllocate - applied);
  }

  await syncAccountStatusTx(tx, emiAccountId);

  return {
    emiAccountId,
    customerId: account.customerId,
    totalRecorded: amount,
    allocations,
  };
}

async function deleteEmiPaymentTx(tx, paymentId, tenantId) {
  const payment = await tx.emiPayment.findFirst({ where: { id: paymentId, tenantId } });
  if (!payment) throw new AppError(404, 'EMI payment not found');

  await tx.emiPayment.delete({ where: { id: paymentId } });

  const remainingPayments = await tx.emiPayment.aggregate({
    where: { installmentId: payment.installmentId },
    _sum: { amount: true },
    _max: { paymentDate: true },
  });

  const inst = await tx.emiInstallment.findUnique({ where: { id: payment.installmentId } });
  if (inst) {
    const newPaid = toNumber(remainingPayments._sum.amount || 0);
    const lastDate = remainingPayments._max.paymentDate || null;
    const status = computeInstallmentStatus(toNumber(inst.emiAmount), newPaid, toDateStr(inst.dueDate));
    await tx.emiInstallment.update({
      where: { id: inst.id },
      data: { paidAmount: newPaid, paymentDate: lastDate, paymentStatus: status },
    });
  }

  await syncAccountStatusTx(tx, payment.emiAccountId);
  return { deletedPaymentId: paymentId, emiAccountId: payment.emiAccountId, amount: toNumber(payment.amount) };
}

module.exports = {
  nextCustomerCode,
  nextLoanId,
  nextAccountCode,
  resolvePaymentMethodId,
  syncOverdueInstallments,
  syncAccountStatusTx,
  checkDuplicateImei,
  createEmiAccountWithInstallmentsTx,
  recordEmiPaymentTx,
  deleteEmiPaymentTx,
};
