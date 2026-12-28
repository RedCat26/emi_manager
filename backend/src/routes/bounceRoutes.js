const express = require('express');
const { z } = require('zod');
const { prisma, toNumber, toDateStr, logAudit } = require('../db/prisma');
const env = require('../config/env');
const { authenticate, requireTenant, authorizeRoles } = require('../middleware/auth');
const { AppError, asyncHandler } = require('../utils/errors');
const { buildWhatsAppUrl, roundCurrency } = require('../utils/emiMath');
const {
  getIncrementalCharge,
  getRowOutstanding,
  createBounceTx,
  updateBounceTx,
  waiveBounceTx,
  reverseBounceTx,
  recordBouncePaymentTx,
} = require('../services/bounceService');
const { processOverdueBounceCharges } = require('../services/autoBounceService');
const { getFixedBounceAmount } = require('../services/settingsService');

const router = express.Router();
router.use(authenticate, requireTenant);

const createBounceSchema = z.object({
  emiAccountId: z.string().uuid(),
  installmentId: z.string().uuid().optional().nullable(),
  emiDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  bounceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  bounceAmount: z.coerce.number().min(0).optional(),
  penaltyAmount: z.coerce.number().min(0).default(0),
  bounceReason: z.string().trim().min(2).max(255),
  status: z.enum(['Pending', 'Waived']).optional().default('Pending'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

const updateBounceSchema = z.object({
  emiDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  bounceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  bounceAmount: z.coerce.number().positive().optional(),
  penaltyAmount: z.coerce.number().min(0).optional(),
  bounceReason: z.string().trim().min(2).max(255).optional(),
  status: z.enum(['Pending', 'Paid', 'Waived']).optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

const bouncePaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  paymentDate: z.string().min(10),
  paymentMethodId: z.string().uuid().optional().nullable(),
  paymentMethod: z.string().trim().max(60).optional(),
  transactionReference: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

const reasonSchema = z.object({
  reason: z.string().trim().max(500).optional().default(''),
});

// GET /api/bounces/settings — Read-only fixed bounce charge configured by Super Admin
router.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    const fixedBounceAmount = await getFixedBounceAmount(prisma);
    res.json({ success: true, data: { fixedBounceAmount } });
  })
);

// POST /api/bounces/run-auto-calculation — admin manual trigger (100% idempotent, fixed ₹600 per overdue EMI)
router.post(
  '/run-auto-calculation',
  authorizeRoles('admin'),
  asyncHandler(async (req, res) => {
    const asOfDate = req.body?.asOfDate ? String(req.body.asOfDate).trim() : null;
    const customerId = req.body?.customerId ? String(req.body.customerId).trim() : null;
    const result = await processOverdueBounceCharges({
      asOfDate,
      customerId,
      tenantId: req.tenantId,
      triggerSource: 'admin-manual',
      triggeredByUserId: req.user.id,
    });
    res.json({
      success: true,
      message: `Auto bounce check complete: ${result.chargesCreated} new charge(s) added, ${result.skippedDuplicates} already processed.`,
      data: result,
    });
  })
);

router.get(
  '/repeat-customers',
  asyncHandler(async (_req, res) => {
    const bounces = await prisma.emiBounce.findMany({
      where: { tenantId: req.tenantId, status: { not: 'Reversed' } },
      include: { customer: { select: { id: true, customerCode: true, fullName: true, phone: true } } },
    });

    const grouped = new Map();
    for (const b of bounces) {
      const key = b.customerId;
      if (!grouped.has(key)) {
        grouped.set(key, {
          customer_id: b.customer.id,
          customer_code: b.customer.customerCode,
          customer_name: b.customer.fullName,
          customer_phone: b.customer.phone,
          bounce_count: 0,
          total_bounce_amount: 0,
          total_bounce_paid: 0,
          total_bounce_pending: 0,
          last_bounce_date: null,
        });
      }
      const g = grouped.get(key);
      g.bounce_count += 1;
      g.total_bounce_amount = roundCurrency(g.total_bounce_amount + getIncrementalCharge(b));
      g.total_bounce_paid = roundCurrency(g.total_bounce_paid + toNumber(b.paidAmount));
      g.total_bounce_pending = roundCurrency(g.total_bounce_pending + getRowOutstanding(b));
      const bd = toDateStr(b.bounceDate);
      if (!g.last_bounce_date || bd > g.last_bounce_date) g.last_bounce_date = bd;
    }

    const items = Array.from(grouped.values())
      .filter((g) => g.bounce_count >= 2)
      .sort((a, b) => b.bounce_count - a.bounce_count || b.total_bounce_pending - a.total_bounce_pending)
      .map((row) => ({
        ...row,
        whatsapp_url: buildWhatsAppUrl({
          phone: row.customer_phone,
          defaultCountryCode: env.business.defaultCountryCode,
          message: `Hello ${row.customer_name}, we recorded ${row.bounce_count} EMI bounces on your account. Pending bounce balance: INR ${row.total_bounce_pending.toFixed(2)}. Please contact ${env.business.name}.`,
        }),
      }));

    res.json({ success: true, data: items });
  })
);

router.get(
  '/payments',
  asyncHandler(async (req, res) => {
    const search = String(req.query.search || '').trim();
    const where = {
      tenantId: req.tenantId,
      ...(search
        ? {
            OR: [
              { transactionReference: { contains: search, mode: 'insensitive' } },
              { customer: { fullName: { contains: search, mode: 'insensitive' } } },
              { bounce: { device: { imei: { contains: search, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };

    const rows = await prisma.bouncePayment.findMany({
      where,
      include: {
        customer: { select: { id: true, customerCode: true, fullName: true, phone: true } },
        bounce: { include: { device: { select: { deviceName: true, imei: true } } } },
        paymentMethod: { select: { name: true } },
        recordedBy: { select: { name: true } },
      },
      orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
    });

    res.json({
      success: true,
      data: rows.map((bp) => ({
        id: bp.id,
        bounce_id: bp.bounceId,
        customer_id: bp.customer.id,
        customer_name: bp.customer.fullName,
        device_name: bp.bounce.device.deviceName,
        imei: bp.bounce.device.imei,
        bounce_reason: bp.bounce.bounceReason,
        amount: toNumber(bp.amount),
        payment_date: bp.paymentDate,
        payment_method: bp.paymentMethod?.name || 'Other',
        transaction_reference: bp.transactionReference,
        recorded_by_name: bp.recordedBy?.name || null,
      })),
    });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim();
    const source = String(req.query.source || '').trim(); // auto | manual
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

    const where = { tenantId: req.tenantId };
    if (['Pending', 'Paid', 'Waived', 'Reversed'].includes(status)) where.status = status;
    if (source === 'auto') where.isAutoGenerated = true;
    if (source === 'manual') where.isAutoGenerated = false;
    if (search) {
      where.OR = [
        { bounceReason: { contains: search, mode: 'insensitive' } },
        { customer: { fullName: { contains: search, mode: 'insensitive' } } },
        { customer: { phone: { contains: search, mode: 'insensitive' } } },
        { device: { deviceName: { contains: search, mode: 'insensitive' } } },
        { device: { imei: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [allRows, countByCustomer] = await Promise.all([
      prisma.emiBounce.findMany({
        where,
        include: {
          customer: { select: { id: true, loanId: true, customerCode: true, fullName: true, phone: true } },
          device: { select: { deviceName: true, imei: true } },
        },
        orderBy: { bounceDate: 'desc' },
      }),
      prisma.emiBounce.groupBy({
        by: ['customerId'],
        where: { tenantId: req.tenantId, status: { not: 'Reversed' } },
        _count: { id: true },
      }),
    ]);

    const countMap = new Map(countByCustomer.map((g) => [g.customerId, g._count.id]));
    const statusRank = { Pending: 1, Paid: 2, Waived: 3, Reversed: 4 };
    allRows.sort((a, b) => {
      const sr = (statusRank[a.status] || 9) - (statusRank[b.status] || 9);
      if (sr !== 0) return sr;
      return new Date(b.bounceDate) - new Date(a.bounceDate);
    });

    const activeRows = allRows.filter((b) => b.status !== 'Reversed');
    const summary = {
      total_bounces: activeRows.length,
      total_auto_bounces: activeRows.filter((b) => b.isAutoGenerated).length,
      total_bounce_base: roundCurrency(activeRows.reduce((s, b) => s + (toNumber(b.newBounceAmount) || toNumber(b.bounceAmount)), 0)),
      total_penalty: roundCurrency(activeRows.reduce((s, b) => s + toNumber(b.penaltyAmount), 0)),
      total_bounce_amount: roundCurrency(activeRows.reduce((s, b) => s + getIncrementalCharge(b), 0)),
      total_bounce_paid: roundCurrency(activeRows.reduce((s, b) => s + toNumber(b.paidAmount), 0)),
      total_bounce_waived: roundCurrency(activeRows.reduce((s, b) => s + toNumber(b.waivedAmount), 0)),
      total_bounce_pending: roundCurrency(activeRows.reduce((s, b) => s + getRowOutstanding(b), 0)),
    };

    const total = allRows.length;
    const paged = allRows.slice((page - 1) * limit, page * limit);

    const items = paged.map((b) => {
      const outstanding = getRowOutstanding(b);
      return {
        id: b.id,
        emi_account_id: b.emiAccountId,
        installment_id: b.installmentId,
        customer_id: b.customer.id,
        loan_id: b.customer.loanId,
        customer_code: b.customer.customerCode,
        customer_name: b.customer.fullName,
        customer_phone: b.customer.phone,
        device_name: b.device.deviceName,
        imei: b.device.imei,
        emi_due_date: toDateStr(b.emiDueDate),
        bounce_date: toDateStr(b.bounceDate),
        overdue_days: b.overdueDays || 0,
        charge_period: b.chargePeriod,
        previous_bounce_amount: toNumber(b.previousBounceAmount),
        new_bounce_amount: toNumber(b.newBounceAmount) || toNumber(b.bounceAmount),
        bounce_amount: toNumber(b.bounceAmount),
        penalty_amount: toNumber(b.penaltyAmount),
        incremental_charge: getIncrementalCharge(b),
        total_bounce_amount: toNumber(b.totalBounceAmount),
        paid_amount: toNumber(b.paidAmount),
        waived_amount: toNumber(b.waivedAmount),
        outstanding_amount: outstanding,
        is_auto_generated: b.isAutoGenerated,
        bounce_reason: b.bounceReason,
        status: b.status,
        reversed_at: b.reversedAt,
        reversed_reason: b.reversedReason,
        notes: b.notes,
        customer_bounce_count: countMap.get(b.customerId) || 0,
        whatsapp_url:
          b.status === 'Pending'
            ? buildWhatsAppUrl({
                phone: b.customer.phone,
                defaultCountryCode: env.business.defaultCountryCode,
                message: `Hello ${b.customer.fullName}, your EMI for ${b.device.deviceName} (IMEI: ${b.device.imei}) due ${toDateStr(b.emiDueDate)} has an overdue bounce charge dated ${toDateStr(b.bounceDate)} (${b.bounceReason}). Pending charge: INR ${outstanding.toFixed(2)}. - ${env.business.name}`,
              })
            : null,
      };
    });

    res.json({
      success: true,
      data: {
        items,
        summary,
        pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
      },
    });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const bounce = await prisma.emiBounce.findFirst({
      where: { id: req.params.id, tenantId: req.tenantId },
      include: {
        customer: true,
        device: true,
        bouncePayments: {
          orderBy: { paymentDate: 'desc' },
          include: { paymentMethod: true, recordedBy: { select: { name: true } } },
        },
      },
    });
    if (!bounce) throw new AppError(404, 'Bounce record not found');

    res.json({
      success: true,
      data: {
        bounce: {
          id: bounce.id,
          emi_account_id: bounce.emiAccountId,
          customer_name: bounce.customer.fullName,
          customer_phone: bounce.customer.phone,
          device_name: bounce.device.deviceName,
          imei: bounce.device.imei,
          emi_due_date: toDateStr(bounce.emiDueDate),
          bounce_date: toDateStr(bounce.bounceDate),
          overdue_days: bounce.overdueDays || 0,
          charge_period: bounce.chargePeriod,
          previous_bounce_amount: toNumber(bounce.previousBounceAmount),
          new_bounce_amount: toNumber(bounce.newBounceAmount) || toNumber(bounce.bounceAmount),
          bounce_amount: toNumber(bounce.bounceAmount),
          penalty_amount: toNumber(bounce.penaltyAmount),
          total_bounce_amount: toNumber(bounce.totalBounceAmount),
          paid_amount: toNumber(bounce.paidAmount),
          waived_amount: toNumber(bounce.waivedAmount),
          outstanding_amount: getRowOutstanding(bounce),
          is_auto_generated: bounce.isAutoGenerated,
          bounce_reason: bounce.bounceReason,
          status: bounce.status,
          notes: bounce.notes,
        },
        payments: bounce.bouncePayments.map((bp) => ({
          id: bp.id,
          amount: toNumber(bp.amount),
          payment_date: bp.paymentDate,
          payment_method: bp.paymentMethod?.name || 'Other',
          transaction_reference: bp.transactionReference,
          recorded_by_name: bp.recordedBy?.name || null,
        })),
      },
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const data = createBounceSchema.parse(req.body);
    const created = await prisma.$transaction(async (tx) => {
      const b = await createBounceTx(tx, { ...data, tenantId: req.tenantId });
      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'CREATE_BOUNCE',
        entityType: 'emi_bounce',
        entityId: b.id,
        details: { bounceAmount: data.bounceAmount, penaltyAmount: data.penaltyAmount, reason: data.bounceReason },
        ipAddress: req.ip,
      });
      return b;
    });
    res.status(201).json({ success: true, message: 'EMI bounce record created', data: created });
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const data = updateBounceSchema.parse(req.body);
    const updated = await prisma.$transaction(async (tx) => {
      const b = await updateBounceTx(tx, req.params.id, data, req.tenantId);
      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'UPDATE_BOUNCE',
        entityType: 'emi_bounce',
        entityId: req.params.id,
        details: b,
        ipAddress: req.ip,
      });
      return b;
    });
    res.json({ success: true, message: 'EMI bounce record updated', data: updated });
  })
);

router.post(
  '/:id/waive',
  authorizeRoles('admin'),
  asyncHandler(async (req, res) => {
    const { reason } = reasonSchema.parse(req.body || {});
    const result = await prisma.$transaction(async (tx) => {
      const w = await waiveBounceTx(tx, req.params.id, reason, req.tenantId);
      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'WAIVE_BOUNCE',
        entityType: 'emi_bounce',
        entityId: req.params.id,
        details: { reason: reason || 'Waived by admin', waivedAmount: w.waivedAmount },
        ipAddress: req.ip,
      });
      return w;
    });
    res.json({ success: true, message: 'Bounce charge waived with audit log', data: result });
  })
);

router.post(
  '/:id/reverse',
  authorizeRoles('admin'),
  asyncHandler(async (req, res) => {
    const { reason } = reasonSchema.parse(req.body || {});
    const result = await prisma.$transaction(async (tx) => {
      const r = await reverseBounceTx(tx, req.params.id, reason, req.tenantId);
      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'REVERSE_BOUNCE',
        entityType: 'emi_bounce',
        entityId: req.params.id,
        details: { reason: reason || 'Reversed by admin', reversedAmount: r.reversedAmount },
        ipAddress: req.ip,
      });
      return r;
    });
    res.json({ success: true, message: 'Bounce charge reversed with audit log', data: result });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.emiBounce.findFirst({ where: { id: req.params.id, tenantId: req.tenantId } });
      if (!existing) throw new AppError(404, 'Bounce record not found');
      await tx.emiBounce.delete({ where: { id: existing.id } });
      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'DELETE_BOUNCE',
        entityType: 'emi_bounce',
        entityId: req.params.id,
        ipAddress: req.ip,
      });
    });
    res.json({ success: true, message: 'Bounce record deleted' });
  })
);

router.post(
  '/:id/payments',
  asyncHandler(async (req, res) => {
    const data = bouncePaymentSchema.parse(req.body);
    const result = await prisma.$transaction(async (tx) => {
      const pay = await recordBouncePaymentTx(tx, req.params.id, data, req.user.id, req.tenantId);
      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'RECORD_BOUNCE_PAYMENT',
        entityType: 'bounce_payment',
        entityId: pay.paymentId,
        details: { bounceId: req.params.id, amount: pay.amount, status: pay.status },
        ipAddress: req.ip,
      });
      return pay;
    });
    res.status(201).json({
      success: true,
      message: 'Bounce payment recorded separately from regular EMI collections',
      data: result,
    });
  })
);

module.exports = router;
