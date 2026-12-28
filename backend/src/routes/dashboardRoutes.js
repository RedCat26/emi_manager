const express = require('express');
const { prisma, toNumber, toDateStr } = require('../db/prisma');
const { authenticate, requireTenant } = require('../middleware/auth');
const { asyncHandler } = require('../utils/errors');
const { roundCurrency, getTodayDateString, calculateOverdueDays } = require('../utils/emiMath');
const { syncOverdueInstallments } = require('../services/emiService');
const { getIncrementalCharge, getRowOutstanding } = require('../services/bounceService');

const router = express.Router();
router.use(authenticate, requireTenant);

function getLastNMonths(count = 6) {
  const result = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i -= 1) {
    const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = dt.toLocaleString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
    result.push({ key, label });
  }
  return result;
}

// GET /api/dashboard/statistics (8 summary cards + additional metrics)
router.get(
  '/statistics',
  asyncHandler(async (req, res) => {
    const tenantId = req.tenantId;
    await syncOverdueInstallments(prisma, tenantId);

    const [
      totalCustomers,
      totalDevices,
      totalEmiAccounts,
      installments,
      emiPayments,
      bounces,
      bouncePayments,
    ] = await Promise.all([
      prisma.customer.count({ where: { tenantId } }),
      prisma.device.count({ where: { tenantId } }),
      prisma.emiAccount.count({ where: { tenantId } }),
      prisma.emiInstallment.findMany({
        where: { tenantId },
        select: { customerId: true, emiAmount: true, paidAmount: true, dueDate: true, paymentStatus: true },
      }),
      prisma.emiPayment.findMany({ where: { tenantId }, select: { amount: true, paymentDate: true } }),
      prisma.emiBounce.findMany({
        where: { tenantId, status: { not: 'Reversed' } },
        select: {
          customerId: true,
          bounceAmount: true,
          newBounceAmount: true,
          penaltyAmount: true,
          totalBounceAmount: true,
          paidAmount: true,
          waivedAmount: true,
          status: true,
          bouncePayments: { select: { amount: true } },
        },
      }),
      prisma.bouncePayment.aggregate({ where: { tenantId }, _sum: { amount: true } }),
    ]);

    const today = getTodayDateString();
    const currentMonth = today.slice(0, 7);
    const weekAheadDt = new Date();
    weekAheadDt.setUTCDate(weekAheadDt.getUTCDate() + 7);
    const weekAhead = weekAheadDt.toISOString().slice(0, 10);

    const totalEmiAmount = roundCurrency(installments.reduce((s, i) => s + toNumber(i.emiAmount), 0));
    const totalPendingEmi = roundCurrency(
      installments.reduce((s, i) => s + Math.max(0, toNumber(i.emiAmount) - toNumber(i.paidAmount)), 0)
    );
    const totalOverdueEmi = roundCurrency(
      installments
        .filter((i) => i.paymentStatus === 'Overdue')
        .reduce((s, i) => s + Math.max(0, toNumber(i.emiAmount) - toNumber(i.paidAmount)), 0)
    );

    const paidInstallmentsCount = installments.filter((i) => i.paymentStatus === 'Paid').length;
    const overdueInstallmentsCount = installments.filter((i) => i.paymentStatus === 'Overdue').length;
    const pendingInstallmentsCount = installments.filter((i) => ['Pending', 'Partial'].includes(i.paymentStatus)).length;
    const upcomingDue7dCount = installments.filter((i) => {
      const d = toDateStr(i.dueDate);
      return ['Pending', 'Partial'].includes(i.paymentStatus) && d >= today && d <= weekAhead;
    }).length;

    // Strictly regular EMI payments
    const totalEmiCollected = roundCurrency(emiPayments.reduce((s, p) => s + toNumber(p.amount), 0));
    const currentMonthCollected = roundCurrency(
      emiPayments
        .filter((p) => p.paymentDate.toISOString().slice(0, 7) === currentMonth)
        .reduce((s, p) => s + toNumber(p.amount), 0)
    );

    // Overdue customers by aging bucket (15+, 30+, 45+, 60+ days)
    const maxOverdueByCustomer = new Map();
    for (const i of installments) {
      if (i.paymentStatus === 'Overdue') {
        const days = calculateOverdueDays(toDateStr(i.dueDate), today);
        const prev = maxOverdueByCustomer.get(i.customerId) || 0;
        if (days > prev) maxOverdueByCustomer.set(i.customerId, days);
      }
    }
    const overdueDaysList = Array.from(maxOverdueByCustomer.values());
    const totalOverdueCustomers = overdueDaysList.length;
    const customersOverdue15Plus = overdueDaysList.filter((d) => d >= 15).length;
    const customersOverdue30Plus = overdueDaysList.filter((d) => d >= 30).length;
    const customersOverdue45Plus = overdueDaysList.filter((d) => d >= 45).length;
    const customersOverdue60Plus = overdueDaysList.filter((d) => d >= 60).length;

    // Strictly bounce metrics (using incremental charges so cumulative auto-bounces are never double-counted)
    const totalBounceAmount = roundCurrency(bounces.reduce((s, b) => s + getIncrementalCharge(b), 0));
    const totalPendingBounceAmount = roundCurrency(bounces.reduce((s, b) => s + getRowOutstanding(b), 0));
    const pendingBounceCount = bounces.filter((b) => b.status === 'Pending').length;
    const bounceCountByCustomer = new Map();
    for (const b of bounces) {
      bounceCountByCustomer.set(b.customerId, (bounceCountByCustomer.get(b.customerId) || 0) + 1);
    }
    const repeatBounceCustomers = Array.from(bounceCountByCustomer.values()).filter((c) => c >= 2).length;

    res.json({
      success: true,
      data: {
        totalCustomers,
        totalDevices,
        totalEmiAccounts,
        totalEmiCollected,
        totalPendingEmi,
        totalOverdueEmi,
        totalBounceAmount,
        totalPendingBounceAmount,
        totalOverdueCustomers,
        customersOverdue15Plus,
        customersOverdue30Plus,
        customersOverdue45Plus,
        customersOverdue60Plus,
        // Extra helpful metrics
        totalEmiAmount,
        totalBounceCollected: toNumber(bouncePayments._sum.amount || 0),
        currentMonthCollected,
        paidInstallmentsCount,
        pendingInstallmentsCount,
        overdueInstallmentsCount,
        upcomingDue7dCount,
        totalBounceCount: bounces.length,
        pendingBounceCount,
        repeatBounceCustomers,
      },
    });
  })
);

// GET /api/dashboard/overdue-customers?minDays=15|30|45|60
router.get(
  '/overdue-customers',
  asyncHandler(async (req, res) => {
    await syncOverdueInstallments(prisma, req.tenantId);
    const minDays = Math.max(0, Number(req.query.minDays || 15));
    const today = getTodayDateString();

    const overdueInsts = await prisma.emiInstallment.findMany({
      where: { tenantId: req.tenantId, paymentStatus: 'Overdue' },
      include: {
        customer: { select: { id: true, customerCode: true, fullName: true, phone: true } },
        emiAccount: { include: { device: { select: { deviceName: true, imei: true } } } },
        bounces: { where: { status: { not: 'Reversed' } } },
      },
      orderBy: { dueDate: 'asc' },
    });

    const map = new Map();
    for (const i of overdueInsts) {
      const days = calculateOverdueDays(toDateStr(i.dueDate), today);
      if (days < minDays) continue;

      const cid = i.customer.id;
      if (!map.has(cid)) {
        map.set(cid, {
          customer_id: cid,
          customer_code: i.customer.customerCode,
          customer_name: i.customer.fullName,
          phone: i.customer.phone,
          device_name: i.emiAccount.device.deviceName,
          imei: i.emiAccount.device.imei,
          max_overdue_days: days,
          overdue_installments: 0,
          pending_emi: 0,
          pending_bounce: 0,
          oldest_due_date: toDateStr(i.dueDate),
        });
      }
      const entry = map.get(cid);
      entry.overdue_installments += 1;
      entry.max_overdue_days = Math.max(entry.max_overdue_days, days);
      entry.pending_emi = roundCurrency(
        entry.pending_emi + Math.max(0, toNumber(i.emiAmount) - toNumber(i.paidAmount))
      );
      entry.pending_bounce = roundCurrency(
        entry.pending_bounce + i.bounces.reduce((s, b) => s + getRowOutstanding(b), 0)
      );
    }

    const items = Array.from(map.values()).sort((a, b) => b.max_overdue_days - a.max_overdue_days);
    res.json({ success: true, data: items });
  })
);

// GET /api/dashboard/monthly-collections — charts payload
router.get(
  '/monthly-collections',
  asyncHandler(async (req, res) => {
    const tenantId = req.tenantId;
    await syncOverdueInstallments(prisma, tenantId);
    const months = Math.min(12, Math.max(3, Number(req.query.months || 6)));
    const buckets = getLastNMonths(months);
    const startKey = `${buckets[0].key}-01`;
    const startDate = new Date(`${startKey}T00:00:00.000Z`);

    const [emiPayments, installments, bounces, accounts, paymentMethods] = await Promise.all([
      prisma.emiPayment.findMany({
        where: { tenantId, paymentDate: { gte: startDate } },
        select: { amount: true, paymentDate: true, paymentMethod: { select: { name: true } } },
      }),
      prisma.emiInstallment.findMany({
        where: { tenantId },
        select: { emiAmount: true, paidAmount: true, dueDate: true, paymentStatus: true },
      }),
      prisma.emiBounce.findMany({
        where: { tenantId, bounceDate: { gte: startDate }, status: { not: 'Reversed' } },
        select: {
          bounceDate: true,
          bounceAmount: true,
          newBounceAmount: true,
          penaltyAmount: true,
          totalBounceAmount: true,
          paidAmount: true,
          waivedAmount: true,
          status: true,
          bouncePayments: { select: { amount: true } },
        },
      }),
      prisma.emiAccount.findMany({
        where: { tenantId, startDate: { gte: startDate } },
        select: { startDate: true, downPayment: true, devicePrice: true },
      }),
      prisma.emiPayment.findMany({
        where: { tenantId },
        select: { amount: true, paymentMethod: { select: { name: true } } },
      }),
    ]);

    const collectedMap = new Map();
    for (const p of emiPayments) {
      const m = p.paymentDate.toISOString().slice(0, 7);
      collectedMap.set(m, roundCurrency((collectedMap.get(m) || 0) + toNumber(p.amount)));
    }

    const expectedMap = new Map();
    let totalPaidAll = 0;
    let totalPendingAll = 0;
    let totalOverdueAll = 0;

    for (const i of installments) {
      const m = toDateStr(i.dueDate).slice(0, 7);
      expectedMap.set(m, roundCurrency((expectedMap.get(m) || 0) + toNumber(i.emiAmount)));
      totalPaidAll += toNumber(i.paidAmount);
      const rem = Math.max(0, toNumber(i.emiAmount) - toNumber(i.paidAmount));
      if (i.paymentStatus === 'Overdue') totalOverdueAll += rem;
      else if (['Pending', 'Partial'].includes(i.paymentStatus)) totalPendingAll += rem;
    }

    const bounceTotalMap = new Map();
    const bouncePendingMap = new Map();
    for (const b of bounces) {
      const m = toDateStr(b.bounceDate).slice(0, 7);
      bounceTotalMap.set(m, roundCurrency((bounceTotalMap.get(m) || 0) + getIncrementalCharge(b)));
      const pend = getRowOutstanding(b);
      if (pend > 0) {
        bouncePendingMap.set(m, roundCurrency((bouncePendingMap.get(m) || 0) + pend));
      }
    }

    const deviceSalesMap = new Map();
    const downPaymentMap = new Map();
    for (const a of accounts) {
      const m = toDateStr(a.startDate).slice(0, 7);
      deviceSalesMap.set(m, roundCurrency((deviceSalesMap.get(m) || 0) + toNumber(a.devicePrice)));
      downPaymentMap.set(m, roundCurrency((downPaymentMap.get(m) || 0) + toNumber(a.downPayment)));
    }

    const methodMap = new Map();
    for (const p of paymentMethods) {
      const name = p.paymentMethod?.name || 'Other';
      const entry = methodMap.get(name) || { method: name, total: 0, count: 0 };
      entry.total = roundCurrency(entry.total + toNumber(p.amount));
      entry.count += 1;
      methodMap.set(name, entry);
    }

    res.json({
      success: true,
      data: {
        monthlyEmiCollection: buckets.map((b) => ({
          month: b.label,
          monthKey: b.key,
          expected: expectedMap.get(b.key) || 0,
          collected: collectedMap.get(b.key) || 0,
        })),
        monthlyBounceReport: buckets.map((b) => ({
          month: b.label,
          monthKey: b.key,
          totalAmount: bounceTotalMap.get(b.key) || 0,
          pendingAmount: bouncePendingMap.get(b.key) || 0,
        })),
        paidVsPending: [
          { name: 'Paid EMI', value: roundCurrency(totalPaidAll), color: '#10b981' },
          { name: 'Pending EMI', value: roundCurrency(totalPendingAll), color: '#3b82f6' },
          { name: 'Overdue EMI', value: roundCurrency(totalOverdueAll), color: '#ef4444' },
        ],
        monthlyRevenueStatistics: buckets.map((b) => ({
          month: b.label,
          monthKey: b.key,
          deviceSales: deviceSalesMap.get(b.key) || 0,
          cashInflow: roundCurrency((downPaymentMap.get(b.key) || 0) + (collectedMap.get(b.key) || 0)),
        })),
        paymentMethodBreakdown: Array.from(methodMap.values()).sort((a, b) => b.total - a.total),
      },
    });
  })
);

module.exports = router;
