const express = require('express');
const { z } = require('zod');
const { prisma, toNumber, toDateStr, logAudit } = require('../db/prisma');
const env = require('../config/env');
const { authenticate, requireTenant } = require('../middleware/auth');
const { AppError, asyncHandler } = require('../utils/errors');
const { buildWhatsAppUrl, roundCurrency, parseDateUTC, computeInstallmentStatus } = require('../utils/emiMath');
const {
  syncOverdueInstallments,
  checkDuplicateImei,
  createEmiAccountWithInstallmentsTx,
  recordEmiPaymentTx,
  deleteEmiPaymentTx,
  syncAccountStatusTx,
} = require('../services/emiService');

const router = express.Router();
router.use(authenticate, requireTenant);

const createEmiAccountSchema = z.object({
  customerId: z.string().uuid(),
  deviceName: z.string().trim().min(1).max(150),
  imei: z.string().trim().regex(/^[A-Za-z0-9-]{6,32}$/),
  devicePrice: z.coerce.number().positive(),
  downPayment: z.coerce.number().min(0).default(0),
  monthlyEmiAmount: z.coerce.number().positive().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  durationMonths: z.coerce.number().int().min(1).max(120),
  dueDay: z.coerce.number().int().min(1).max(31),
  initialBounceAmount: z.coerce.number().min(0).optional(),
  additionalBounceAmount: z.coerce.number().min(0).optional().default(0),
  bounceIntervalDays: z.coerce.number().int().min(0).max(365).optional().default(0),
  maximumBounceAmount: z.preprocess((v) => (v === '' || v === undefined ? null : v), z.coerce.number().min(0).nullable().optional()),
  partialPaymentPolicy: z.enum(['CHARGE_IF_UNPAID', 'SKIP_IF_PARTIAL', 'PROPORTIONAL']).optional().default('CHARGE_IF_UNPAID'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

const bounceConfigSchema = z.object({
  initialBounceAmount: z.coerce.number().min(0),
  additionalBounceAmount: z.coerce.number().min(0).optional().default(0),
  bounceIntervalDays: z.coerce.number().int().min(0).max(365).optional().default(0),
  maximumBounceAmount: z.preprocess((v) => (v === '' || v === undefined ? null : v), z.coerce.number().min(0).nullable().optional()),
  partialPaymentPolicy: z.enum(['CHARGE_IF_UNPAID', 'SKIP_IF_PARTIAL', 'PROPORTIONAL']).optional().default('CHARGE_IF_UNPAID'),
});

const manualInstallmentSchema = z.object({
  installmentNumber: z.coerce.number().int().positive().optional(),
  emiAmount: z.coerce.number().positive(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const recordPaymentSchema = z.object({
  installmentId: z.string().uuid().optional().nullable(),
  amount: z.coerce.number().positive(),
  paymentDate: z.string().min(10, 'Payment date is required'),
  paymentMethodId: z.string().uuid().optional().nullable(),
  paymentMethod: z.string().trim().max(60).optional(),
  transactionReference: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

async function queryInstallments(req) {
  await syncOverdueInstallments(prisma, req.tenantId);

  const search = String(req.query.search || '').trim();
  const status = String(req.query.status || '').trim();
  const month = String(req.query.month || '').trim();
  const customerId = req.query.customerId ? String(req.query.customerId) : null;
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

  const where = { tenantId: req.tenantId };
  if (['Paid', 'Partial', 'Pending', 'Overdue'].includes(status)) {
    where.paymentStatus = status;
  }
  if (customerId) where.customerId = customerId;
  if (/^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split('-').map(Number);
    const start = new Date(Date.UTC(y, m - 1, 1));
    const end = new Date(Date.UTC(y, m, 0));
    where.dueDate = { gte: start, lte: end };
  }
  if (search) {
    where.OR = [
      { customer: { fullName: { contains: search, mode: 'insensitive' } } },
      { customer: { customerCode: { contains: search, mode: 'insensitive' } } },
      { customer: { phone: { contains: search, mode: 'insensitive' } } },
      { emiAccount: { device: { imei: { contains: search, mode: 'insensitive' } } } },
      { emiAccount: { device: { deviceName: { contains: search, mode: 'insensitive' } } } },
    ];
  }

  const allMatching = await prisma.emiInstallment.findMany({
    where,
    include: {
      customer: { select: { id: true, loanId: true, customerCode: true, fullName: true, phone: true } },
      emiAccount: {
        include: { device: { select: { deviceName: true, imei: true } } },
      },
      payments: {
        orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
        take: 1,
        include: { paymentMethod: { select: { name: true } } },
      },
    },
  });

  const statusRank = { Overdue: 1, Partial: 2, Pending: 3, Paid: 4 };
  allMatching.sort((a, b) => {
    const sr = (statusRank[a.paymentStatus] || 9) - (statusRank[b.paymentStatus] || 9);
    if (sr !== 0) return sr;
    return new Date(a.dueDate) - new Date(b.dueDate);
  });

  const totalScheduled = roundCurrency(allMatching.reduce((s, i) => s + toNumber(i.emiAmount), 0));
  const totalPaid = roundCurrency(allMatching.reduce((s, i) => s + toNumber(i.paidAmount), 0));
  const totalPending = Math.max(0, roundCurrency(totalScheduled - totalPaid));
  const totalOverdue = roundCurrency(
    allMatching
      .filter((i) => i.paymentStatus === 'Overdue')
      .reduce((s, i) => s + Math.max(0, toNumber(i.emiAmount) - toNumber(i.paidAmount)), 0)
  );
  const remainingCount = allMatching.filter((i) => toNumber(i.paidAmount) + 0.009 < toNumber(i.emiAmount)).length;

  const total = allMatching.length;
  const paged = allMatching.slice((page - 1) * limit, page * limit);

  const items = paged.map((i) => {
    const remaining = Math.max(0, roundCurrency(toNumber(i.emiAmount) - toNumber(i.paidAmount)));
    const lastPay = i.payments[0] || null;
    return {
      id: i.id,
      emi_account_id: i.emiAccountId,
      account_code: i.emiAccount.accountCode,
      customer_id: i.customer.id,
      loan_id: i.customer.loanId,
      customer_code: i.customer.customerCode,
      customer_name: i.customer.fullName,
      customer_phone: i.customer.phone,
      device_name: i.emiAccount.device.deviceName,
      imei: i.emiAccount.device.imei,
      duration_months: i.emiAccount.durationMonths,
      installment_number: i.installmentNumber,
      emi_amount: toNumber(i.emiAmount),
      due_date: toDateStr(i.dueDate),
      paid_amount: toNumber(i.paidAmount),
      remaining_amount: remaining,
      payment_status: i.paymentStatus,
      payment_date: i.paymentDate,
      last_payment_method: lastPay?.paymentMethod?.name || null,
      last_transaction_reference: lastPay?.transactionReference || null,
      whatsapp_url:
        i.paymentStatus !== 'Paid'
          ? buildWhatsAppUrl({
              phone: i.customer.phone,
              defaultCountryCode: env.business.defaultCountryCode,
              message: `Hello ${i.customer.fullName}, EMI #${i.installmentNumber} for ${i.emiAccount.device.deviceName} (IMEI: ${i.emiAccount.device.imei}) of INR ${remaining.toFixed(2)} ${i.paymentStatus === 'Overdue' ? 'was due' : 'is due'} on ${toDateStr(i.dueDate)}. - ${env.business.name}`,
            })
          : null,
    };
  });

  return {
    items,
    summary: {
      total_scheduled: totalScheduled,
      total_paid: totalPaid,
      total_pending: totalPending,
      total_overdue: totalOverdue,
      remaining_count: remainingCount,
    },
    pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

// GET /api/emi (and alias /api/emi/installments)
router.get('/', asyncHandler(async (req, res) => {
  const data = await queryInstallments(req);
  res.json({ success: true, data });
}));

router.get('/installments', asyncHandler(async (req, res) => {
  const data = await queryInstallments(req);
  res.json({ success: true, data });
}));

// GET /api/emi/accounts
router.get(
  '/accounts',
  asyncHandler(async (req, res) => {
    await syncOverdueInstallments(prisma, req.tenantId);
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim();

    const where = { tenantId: req.tenantId };
    if (['Active', 'Completed', 'Closed'].includes(status)) where.status = status;
    if (search) {
      where.OR = [
        { accountCode: { contains: search, mode: 'insensitive' } },
        { customer: { fullName: { contains: search, mode: 'insensitive' } } },
        { customer: { phone: { contains: search, mode: 'insensitive' } } },
        { device: { deviceName: { contains: search, mode: 'insensitive' } } },
        { device: { imei: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const accounts = await prisma.emiAccount.findMany({
      where,
      include: {
        customer: { select: { id: true, loanId: true, customerCode: true, fullName: true, phone: true } },
        device: { select: { deviceName: true, imei: true } },
        installments: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const data = accounts.map((a) => {
      const totalPaid = roundCurrency(a.installments.reduce((s, i) => s + toNumber(i.paidAmount), 0));
      const scheduled = roundCurrency(a.installments.reduce((s, i) => s + toNumber(i.emiAmount), 0));
      const open = a.installments
        .filter((i) => toNumber(i.paidAmount) + 0.009 < toNumber(i.emiAmount))
        .sort((x, y) => new Date(x.dueDate) - new Date(y.dueDate));
      return {
        id: a.id,
        account_code: a.accountCode,
        customer_id: a.customer.id,
        loan_id: a.customer.loanId,
        customer_code: a.customer.customerCode,
        customer_name: a.customer.fullName,
        customer_phone: a.customer.phone,
        device_name: a.device.deviceName,
        imei: a.device.imei,
        device_price: toNumber(a.devicePrice),
        down_payment: toNumber(a.downPayment),
        remaining_amount: toNumber(a.remainingAmount),
        monthly_emi_amount: toNumber(a.monthlyEmiAmount),
        duration_months: a.durationMonths,
        due_day: a.dueDay,
        status: a.status,
        total_paid: totalPaid,
        outstanding_balance: Math.max(0, roundCurrency(scheduled - totalPaid)),
        remaining_installments: open.length,
        overdue_installments: a.installments.filter((i) => i.paymentStatus === 'Overdue').length,
        next_due_date: open[0] ? toDateStr(open[0].dueDate) : null,
      };
    });

    res.json({ success: true, data });
  })
);

// GET /api/emi/payments
router.get(
  '/payments',
  asyncHandler(async (req, res) => {
    const search = String(req.query.search || '').trim();
    const method = String(req.query.method || '').trim();
    const month = String(req.query.month || '').trim();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
    const skip = (page - 1) * limit;

    const where = { tenantId: req.tenantId };
    if (method) where.paymentMethod = { name: method };
    if (/^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split('-').map(Number);
      where.paymentDate = {
        gte: new Date(Date.UTC(y, m - 1, 1)),
        lte: new Date(Date.UTC(y, m, 0, 23, 59, 59, 999)),
      };
    }
    if (search) {
      where.OR = [
        { transactionReference: { contains: search, mode: 'insensitive' } },
        { customer: { fullName: { contains: search, mode: 'insensitive' } } },
        { customer: { phone: { contains: search, mode: 'insensitive' } } },
        { emiAccount: { device: { imei: { contains: search, mode: 'insensitive' } } } },
      ];
    }

    const [total, rows] = await Promise.all([
      prisma.emiPayment.count({ where }),
      prisma.emiPayment.findMany({
        where,
        include: {
          customer: { select: { id: true, customerCode: true, fullName: true, phone: true } },
          installment: { select: { installmentNumber: true, dueDate: true, paymentStatus: true } },
          emiAccount: { include: { device: { select: { deviceName: true, imei: true } } } },
          paymentMethod: { select: { name: true } },
          recordedBy: { select: { name: true } },
        },
        orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
    ]);

    res.json({
      success: true,
      data: {
        items: rows.map((p) => ({
          id: p.id,
          emi_account_id: p.emiAccountId,
          installment_id: p.installmentId,
          installment_number: p.installment.installmentNumber,
          customer_id: p.customer.id,
          customer_code: p.customer.customerCode,
          customer_name: p.customer.fullName,
          device_name: p.emiAccount.device.deviceName,
          imei: p.emiAccount.device.imei,
          amount: toNumber(p.amount),
          payment_date: p.paymentDate,
          payment_method: p.paymentMethod?.name || 'Other',
          transaction_reference: p.transactionReference,
          notes: p.notes,
          recorded_by_name: p.recordedBy?.name || null,
        })),
        pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
      },
    });
  })
);

// POST /api/emi — create new device + EMI account with auto-generated installments
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const data = createEmiAccountSchema.parse(req.body);
    const created = await prisma.$transaction(async (tx) => {
      const cust = await tx.customer.findFirst({ where: { id: data.customerId, tenantId: req.tenantId } });
      if (!cust) throw new AppError(404, 'Customer not found');

      const dup = await checkDuplicateImei(tx, req.tenantId, data.imei);
      if (dup) {
        throw new AppError(409, `Duplicate IMEI ${data.imei} is already registered to ${dup.customer_name}.`, {
          code: 'DUPLICATE_IMEI',
          details: dup,
        });
      }

      const device = await tx.device.create({
        data: {
          tenantId: req.tenantId,
          customerId: data.customerId,
          deviceName: data.deviceName,
          imei: data.imei.trim(),
          devicePrice: data.devicePrice,
        },
      });

      const account = await createEmiAccountWithInstallmentsTx(tx, {
        tenantId: req.tenantId,
        customerId: data.customerId,
        deviceId: device.id,
        devicePrice: data.devicePrice,
        downPayment: data.downPayment,
        monthlyEmiAmount: data.monthlyEmiAmount,
        durationMonths: data.durationMonths,
        startDate: data.startDate,
        dueDay: data.dueDay,
        initialBounceAmount: data.initialBounceAmount,
        additionalBounceAmount: data.additionalBounceAmount,
        bounceIntervalDays: data.bounceIntervalDays,
        maximumBounceAmount: data.maximumBounceAmount,
        partialPaymentPolicy: data.partialPaymentPolicy,
        notes: data.notes,
      });

      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'CREATE_EMI_ACCOUNT',
        entityType: 'emi_account',
        entityId: account.id,
        details: { accountCode: account.accountCode, imei: device.imei },
        ipAddress: req.ip,
      });

      return account;
    });

    res.status(201).json({ success: true, message: 'EMI account created with schedule', data: created });
  })
);

// DELETE /api/emi/payments/:paymentId — reverse a payment inside a transaction
router.delete(
  '/payments/:paymentId',
  asyncHandler(async (req, res) => {
    const result = await prisma.$transaction(async (tx) => {
      const reversed = await deleteEmiPaymentTx(tx, req.params.paymentId, req.tenantId);
      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'REVERSE_EMI_PAYMENT',
        entityType: 'emi_payment',
        entityId: req.params.paymentId,
        details: reversed,
        ipAddress: req.ip,
      });
      return reversed;
    });
    res.json({ success: true, message: 'EMI payment reversed and balances recalculated', data: result });
  })
);

// GET /api/emi/:id — single EMI account details
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    await syncOverdueInstallments(prisma, req.tenantId);
    const account = await prisma.emiAccount.findFirst({
      where: { id: req.params.id, tenantId: req.tenantId },
      include: {
        customer: true,
        device: true,
        installments: { orderBy: { installmentNumber: 'asc' } },
        emiPayments: {
          orderBy: { paymentDate: 'desc' },
          include: { paymentMethod: true, installment: true, recordedBy: { select: { name: true } } },
        },
      },
    });
    if (!account) throw new AppError(404, 'EMI account not found');

    res.json({
      success: true,
      data: {
        account: {
          id: account.id,
          account_code: account.accountCode,
          customer_id: account.customerId,
          customer_name: account.customer.fullName,
          loan_id: account.customer.loanId,
          customer_code: account.customer.customerCode,
          device_name: account.device.deviceName,
          imei: account.device.imei,
          device_price: toNumber(account.devicePrice),
          down_payment: toNumber(account.downPayment),
          remaining_amount: toNumber(account.remainingAmount),
          monthly_emi_amount: toNumber(account.monthlyEmiAmount),
          duration_months: account.durationMonths,
          due_day: account.dueDay,
          status: account.status,
        },
        installments: account.installments.map((i) => ({
          id: i.id,
          installment_number: i.installmentNumber,
          emi_amount: toNumber(i.emiAmount),
          paid_amount: toNumber(i.paidAmount),
          remaining_amount: Math.max(0, roundCurrency(toNumber(i.emiAmount) - toNumber(i.paidAmount))),
          due_date: toDateStr(i.dueDate),
          payment_status: i.paymentStatus,
          payment_date: i.paymentDate,
        })),
        payments: account.emiPayments.map((p) => ({
          id: p.id,
          installment_number: p.installment.installmentNumber,
          amount: toNumber(p.amount),
          payment_date: p.paymentDate,
          payment_method: p.paymentMethod?.name || 'Other',
          transaction_reference: p.transactionReference,
          recorded_by_name: p.recordedBy?.name || null,
        })),
      },
    });
  })
);

// POST /api/emi/:id/installments — add a manual installment entry
router.post(
  '/:id/installments',
  asyncHandler(async (req, res) => {
    const emiAccountId = req.params.id;
    const data = manualInstallmentSchema.parse(req.body);

    const created = await prisma.$transaction(async (tx) => {
      const account = await tx.emiAccount.findFirst({
        where: { id: emiAccountId, tenantId: req.tenantId },
        include: { installments: { orderBy: { installmentNumber: 'desc' }, take: 1 } },
      });
      if (!account) throw new AppError(404, 'EMI account not found');

      const nextNum = data.installmentNumber || ((account.installments[0]?.installmentNumber || 0) + 1);
      const status = computeInstallmentStatus(data.emiAmount, 0, data.dueDate);

      const inst = await tx.emiInstallment.create({
        data: {
          tenantId: req.tenantId,
          emiAccountId,
          customerId: account.customerId,
          installmentNumber: nextNum,
          emiAmount: roundCurrency(data.emiAmount),
          dueDate: parseDateUTC(data.dueDate),
          paidAmount: 0,
          paymentStatus: status,
        },
      });

      const agg = await tx.emiInstallment.aggregate({
        where: { emiAccountId, tenantId: req.tenantId },
        _sum: { emiAmount: true },
      });
      await tx.emiAccount.update({
        where: { id: emiAccountId },
        data: { totalEmiPayable: toNumber(agg._sum.emiAmount || 0) },
      });
      await syncAccountStatusTx(tx, emiAccountId);
      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'ADD_INSTALLMENT',
        entityType: 'emi_installment',
        entityId: inst.id,
        details: { emiAccountId, installmentNumber: nextNum, emiAmount: data.emiAmount, dueDate: data.dueDate },
        ipAddress: req.ip,
      });
      return inst;
    });

    res.status(201).json({ success: true, message: 'Installment added', data: created });
  })
);

// PUT /api/emi/:id/bounce-config — update future bounce rules without altering historical charges
router.put(
  '/:id/bounce-config',
  asyncHandler(async (req, res) => {
    const emiAccountId = req.params.id;
    const data = bounceConfigSchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const account = await tx.emiAccount.findFirst({ where: { id: emiAccountId, tenantId: req.tenantId } });
      if (!account) throw new AppError(404, 'EMI account not found');

      const next = await tx.emiAccount.update({
        where: { id: emiAccountId },
        data: {
          initialBounceAmount: roundCurrency(data.initialBounceAmount),
          additionalBounceAmount: roundCurrency(data.additionalBounceAmount),
          bounceIntervalDays: data.bounceIntervalDays,
          maximumBounceAmount:
            data.maximumBounceAmount !== null && data.maximumBounceAmount !== undefined
              ? roundCurrency(data.maximumBounceAmount)
              : null,
          partialPaymentPolicy: data.partialPaymentPolicy,
        },
      });

      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'UPDATE_BOUNCE_CONFIG',
        entityType: 'emi_account',
        entityId: emiAccountId,
        details: {
          previous: {
            initialBounceAmount: toNumber(account.initialBounceAmount),
            additionalBounceAmount: toNumber(account.additionalBounceAmount),
            bounceIntervalDays: account.bounceIntervalDays,
            maximumBounceAmount: account.maximumBounceAmount !== null ? toNumber(account.maximumBounceAmount) : null,
            partialPaymentPolicy: account.partialPaymentPolicy,
          },
          next: data,
        },
        ipAddress: req.ip,
      });

      return next;
    });

    res.json({
      success: true,
      message: 'Bounce rules updated for future charges (historical charges unchanged)',
      data: {
        id: updated.id,
        initial_bounce_amount: toNumber(updated.initialBounceAmount),
        additional_bounce_amount: toNumber(updated.additionalBounceAmount),
        bounce_interval_days: updated.bounceIntervalDays,
        maximum_bounce_amount: updated.maximumBounceAmount !== null ? toNumber(updated.maximumBounceAmount) : null,
        partial_payment_policy: updated.partialPaymentPolicy,
      },
    });
  })
);

// POST /api/emi/:id/payments — record full/partial/FIFO payment for EMI account :id
router.post(
  '/:id/payments',
  asyncHandler(async (req, res) => {
    const emiAccountId = req.params.id;
    const data = recordPaymentSchema.parse(req.body);

    const result = await prisma.$transaction(async (tx) => {
      const recorded = await recordEmiPaymentTx(tx, { ...data, emiAccountId, tenantId: req.tenantId }, req.user.id);
      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'RECORD_EMI_PAYMENT',
        entityType: 'emi_payment',
        entityId: recorded.allocations[0]?.id || emiAccountId,
        details: {
          emiAccountId,
          totalRecorded: recorded.totalRecorded,
          allocations: recorded.allocations.length,
          transactionReference: data.transactionReference || null,
        },
        ipAddress: req.ip,
      });
      return recorded;
    });

    res.status(201).json({
      success: true,
      message: 'EMI payment recorded successfully',
      data: result,
    });
  })
);

module.exports = router;
