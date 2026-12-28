const express = require('express');
const { prisma, toNumber, toDateStr } = require('../db/prisma');
const env = require('../config/env');
const { authenticate, requireTenant } = require('../middleware/auth');
const { asyncHandler } = require('../utils/errors');
const { buildWhatsAppUrl, roundCurrency, getTodayDateString, parseDateUTC } = require('../utils/emiMath');
const { syncOverdueInstallments } = require('../services/emiService');
const { getRowOutstanding } = require('../services/bounceService');

const router = express.Router();
router.use(authenticate, requireTenant);

function diffDays(dateStrA, dateStrB) {
  return Math.round((parseDateUTC(dateStrA) - parseDateUTC(dateStrB)) / (24 * 60 * 60 * 1000));
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    await syncOverdueInstallments(prisma, req.tenantId);
    const daysAhead = Math.min(30, Math.max(1, Number(req.query.daysAhead || 7)));
    const today = getTodayDateString();
    const upperDt = parseDateUTC(today);
    upperDt.setUTCDate(upperDt.getUTCDate() + daysAhead);
    const upperStr = upperDt.toISOString().slice(0, 10);

    const [openInstallments, pendingBounces] = await Promise.all([
      prisma.emiInstallment.findMany({
        where: { tenantId: req.tenantId, paymentStatus: { in: ['Overdue', 'Pending', 'Partial'] } },
        include: {
          customer: { select: { id: true, customerCode: true, fullName: true, phone: true } },
          emiAccount: { include: { device: { select: { deviceName: true, imei: true } } } },
        },
        orderBy: { dueDate: 'asc' },
      }),
      prisma.emiBounce.findMany({
        where: { tenantId: req.tenantId, status: 'Pending' },
        include: {
          customer: { select: { id: true, customerCode: true, fullName: true, phone: true } },
          device: { select: { deviceName: true, imei: true } },
          bouncePayments: { select: { amount: true } },
        },
        orderBy: { bounceDate: 'desc' },
      }),
    ]);

    const dueToday = [];
    const upcoming = [];
    const overdue = [];

    for (const i of openInstallments) {
      const dueStr = toDateStr(i.dueDate);
      const remaining = Math.max(0, roundCurrency(toNumber(i.emiAmount) - toNumber(i.paidAmount)));
      if (remaining <= 0.009) continue;

      const base = {
        id: i.id,
        emi_account_id: i.emiAccountId,
        customer_id: i.customer.id,
        customer_code: i.customer.customerCode,
        customer_name: i.customer.fullName,
        customer_phone: i.customer.phone,
        device_name: i.emiAccount.device.deviceName,
        imei: i.emiAccount.device.imei,
        installment_number: i.installmentNumber,
        due_date: dueStr,
        remaining_amount: remaining,
        payment_status: i.paymentStatus,
      };

      if (i.paymentStatus === 'Overdue') {
        const daysOverdue = diffDays(today, dueStr);
        overdue.push({
          ...base,
          days_overdue: daysOverdue,
          whatsapp_url: buildWhatsAppUrl({
            phone: i.customer.phone,
            defaultCountryCode: env.business.defaultCountryCode,
            message: `URGENT: Hello ${i.customer.fullName}, EMI #${i.installmentNumber} for ${base.device_name} (IMEI: ${base.imei}) is overdue by ${daysOverdue} day(s) (due ${dueStr}). Pending: INR ${remaining.toFixed(2)}. - ${env.business.name}`,
          }),
        });
      } else if (dueStr === today) {
        dueToday.push({
          ...base,
          whatsapp_url: buildWhatsAppUrl({
            phone: i.customer.phone,
            defaultCountryCode: env.business.defaultCountryCode,
            message: `Hello ${i.customer.fullName}, EMI #${i.installmentNumber} for ${base.device_name} (IMEI: ${base.imei}) of INR ${remaining.toFixed(2)} is due TODAY (${dueStr}). - ${env.business.name}`,
          }),
        });
      } else if (dueStr > today && dueStr <= upperStr) {
        const daysUntilDue = diffDays(dueStr, today);
        upcoming.push({
          ...base,
          days_until_due: daysUntilDue,
          whatsapp_url: buildWhatsAppUrl({
            phone: i.customer.phone,
            defaultCountryCode: env.business.defaultCountryCode,
            message: `Reminder: Hello ${i.customer.fullName}, EMI #${i.installmentNumber} for ${base.device_name} (IMEI: ${base.imei}) of INR ${remaining.toFixed(2)} is due in ${daysUntilDue} day(s) on ${dueStr}. - ${env.business.name}`,
          }),
        });
      }
    }

    const bounces = pendingBounces.map((b) => {
      const outstanding = getRowOutstanding(b);
      return {
        id: b.id,
        customer_id: b.customer.id,
        customer_code: b.customer.customerCode,
        customer_name: b.customer.fullName,
        customer_phone: b.customer.phone,
        device_name: b.device.deviceName,
        imei: b.device.imei,
        bounce_date: toDateStr(b.bounceDate),
        bounce_reason: b.bounceReason,
        outstanding_amount: outstanding,
        whatsapp_url: buildWhatsAppUrl({
          phone: b.customer.phone,
          defaultCountryCode: env.business.defaultCountryCode,
          message: `Hello ${b.customer.fullName}, EMI for ${b.device.deviceName} (IMEI: ${b.device.imei}) bounced on ${toDateStr(b.bounceDate)} (${b.bounceReason}). Pending charge: INR ${outstanding.toFixed(2)}. - ${env.business.name}`,
        }),
      };
    });

    res.json({
      success: true,
      data: {
        counts: {
          dueToday: dueToday.length,
          upcoming: upcoming.length,
          overdue: overdue.length,
          bounces: bounces.length,
          totalAlerts: dueToday.length + overdue.length + bounces.length,
        },
        dueToday,
        upcoming,
        overdue,
        bounces,
      },
    });
  })
);

module.exports = router;
