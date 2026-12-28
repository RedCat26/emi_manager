const express = require('express');
const { z } = require('zod');
const { prisma, toNumber, toDateStr, logAudit } = require('../db/prisma');
const env = require('../config/env');
const { authenticate, requireTenant } = require('../middleware/auth');
const documentRoutes = require('./documentRoutes');
const { removeEncryptedFile } = require('../services/documentStorageService');
const { AppError, asyncHandler } = require('../utils/errors');
const { roundCurrency, buildWhatsAppUrl, parseDateUTC, calculateOverdueDays } = require('../utils/emiMath');
const { getIncrementalCharge, getBouncePaidAmount, getRowOutstanding } = require('../services/bounceService');
const {
  nextCustomerCode,
  syncOverdueInstallments,
  checkDuplicateImei,
  createEmiAccountWithInstallmentsTx,
} = require('../services/emiService');

const router = express.Router();
router.use(authenticate, requireTenant);

// Nested secure document routes: /api/customers/:customerId/documents
router.use('/:customerId/documents', documentRoutes);

const RELATIONSHIPS = [
  'Father',
  'Mother',
  'Brother',
  'Sister',
  'Husband',
  'Wife',
  'Son',
  'Daughter',
  'Friend',
  'Relative',
  'Other',
];

const emptyToNull = (v) => (v === '' || v === undefined ? null : v);

const guarantorFieldsSchema = {
  guarantorName: z.preprocess(emptyToNull, z.string().trim().max(150).nullable().optional()),
  guarantorImeiNumber: z.preprocess(emptyToNull, z.string().trim().max(32).nullable().optional()),
  guarantorPhoneNumber: z.preprocess(emptyToNull, z.string().trim().max(30).nullable().optional()),
  guarantorDeviceName: z.preprocess(emptyToNull, z.string().trim().max(150).nullable().optional()),
  guarantorRelationship: z.preprocess(emptyToNull, z.enum(RELATIONSHIPS).nullable().optional()),
  guarantorRelationshipOther: z.preprocess(emptyToNull, z.string().trim().max(100).nullable().optional()),
};

const createCustomerSchema = z.object({
  loanId: z
    .string()
    .trim()
    .min(2, 'Loan ID is required')
    .max(32, 'Loan ID must be at most 32 characters'),
  fullName: z.string().trim().min(2, 'Customer name is required').max(150),
  phone: z.string().trim().min(7, 'Valid phone number is required').max(30),
  alternatePhone: z.preprocess(emptyToNull, z.string().trim().max(30).nullable().optional()),
  address: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().trim().max(2000).nullable().optional()),
  deviceName: z.string().trim().min(1, 'Device name is required').max(150),
  imei: z.string().trim().regex(/^[A-Za-z0-9-]{6,32}$/, 'Customer IMEI must be 6-32 alphanumeric characters'),
  devicePrice: z.coerce.number().positive('Device price must be greater than 0'),
  downPayment: z.coerce.number().min(0, 'Down payment cannot be negative').default(0),
  monthlyEmiAmount: z.coerce.number().positive('Monthly EMI amount must be greater than 0').optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'EMI start date must be YYYY-MM-DD'),
  durationMonths: z.coerce.number().int().min(1).max(120),
  dueDay: z.coerce.number().int().min(1).max(31),
  initialBounceAmount: z.coerce.number().min(0).optional(),
  additionalBounceAmount: z.coerce.number().min(0).optional().default(0),
  bounceIntervalDays: z.coerce.number().int().min(0).max(365).optional().default(0),
  maximumBounceAmount: z.preprocess((v) => (v === '' || v === undefined ? null : v), z.coerce.number().min(0).nullable().optional()),
  partialPaymentPolicy: z.enum(['CHARGE_IF_UNPAID', 'SKIP_IF_PARTIAL', 'PROPORTIONAL']).optional().default('CHARGE_IF_UNPAID'),
  ...guarantorFieldsSchema,
});

const updateCustomerSchema = z.object({
  loanId: z.string().trim().min(2, 'Loan ID is required').max(32, 'Loan ID must be at most 32 characters').optional(),
  fullName: z.string().trim().min(2).max(150),
  phone: z.string().trim().min(7).max(30),
  alternatePhone: z.preprocess(emptyToNull, z.string().trim().max(30).nullable().optional()),
  address: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().trim().max(2000).nullable().optional()),
  deviceId: z.string().uuid().optional(),
  deviceName: z.string().trim().min(1).max(150).optional(),
  imei: z.string().trim().regex(/^[A-Za-z0-9-]{6,32}$/).optional(),
  devicePrice: z.coerce.number().positive().optional(),
  ...guarantorFieldsSchema,
});

const updateGuarantorSchema = z.object(guarantorFieldsSchema);

function normalizeGuarantorInput(data) {
  const rel = data.guarantorRelationship || null;
  const relOther = rel === 'Other' ? data.guarantorRelationshipOther || null : null;
  return {
    guarantorName: data.guarantorName || null,
    guarantorImeiNumber: data.guarantorImeiNumber || null,
    guarantorPhoneNumber: data.guarantorPhoneNumber || null,
    guarantorDeviceName: data.guarantorDeviceName || null,
    guarantorRelationship: rel,
    guarantorRelationshipOther: relOther,
  };
}

function formatRelationship(rel, relOther) {
  if (!rel) return null;
  if (rel === 'Other' && relOther) return relOther;
  return rel;
}

function summarizeCustomerRow(c) {
  const device = c.devices[0] || null;
  const account = c.emiAccounts[0] || null;
  const installments = c.installments || [];
  const bounces = c.emiBounces || [];

  const totalEmiPayable = roundCurrency(installments.reduce((s, i) => s + toNumber(i.emiAmount), 0));
  const totalEmiPaid = roundCurrency(installments.reduce((s, i) => s + toNumber(i.paidAmount), 0));
  // Sum remaining unpaid balance of every installment individually (unpaid + partial)
  const totalEmiDueAmount = roundCurrency(
    installments.reduce((s, i) => s + Math.max(0, roundCurrency(toNumber(i.emiAmount) - toNumber(i.paidAmount))), 0)
  );
  const totalEmiPending = totalEmiDueAmount;
  const overdueCount = installments.filter((i) => i.paymentStatus === 'Overdue').length;
  const partialCount = installments.filter((i) => i.paymentStatus === 'Partial').length;
  const openInstallments = installments
    .filter((i) => toNumber(i.paidAmount) + 0.009 < toNumber(i.emiAmount))
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
  const nextDueDate = openInstallments[0] ? toDateStr(openInstallments[0].dueDate) : null;

  let paymentStatus = 'Pending';
  if (overdueCount > 0) paymentStatus = 'Overdue';
  else if (installments.length > 0 && openInstallments.length === 0) paymentStatus = 'Paid';
  else if (partialCount > 0) paymentStatus = 'Partial';

  // Strictly exclude Reversed rows; Paid/Waived rows yield 0 outstanding in getRowOutstanding()
  const activeBounces = bounces.filter((b) => b.status !== 'Reversed');
  const sortedBounces = [...activeBounces].sort((a, b) => new Date(b.bounceDate) - new Date(a.bounceDate));
  const lastBounceDate = sortedBounces[0] ? toDateStr(sortedBounces[0].bounceDate) : null;
  const totalBounceAmount = roundCurrency(activeBounces.reduce((s, b) => s + getIncrementalCharge(b), 0));
  const pendingBounceAmount = roundCurrency(activeBounces.reduce((s, b) => s + getRowOutstanding(b), 0));
  const totalOutstandingAmount = roundCurrency(totalEmiDueAmount + pendingBounceAmount);
  const maxOverdueDays = installments.reduce(
    (max, i) => (i.paymentStatus === 'Overdue' ? Math.max(max, calculateOverdueDays(toDateStr(i.dueDate))) : max),
    0
  );

  return {
    id: c.id,
    customer_code: c.customerCode,
    loan_id: c.loanId,
    full_name: c.fullName,
    phone: c.phone,
    alternate_phone: c.alternatePhone,
    address: c.address,
    notes: c.notes,
    guarantor_name: c.guarantorName,
    guarantor_imei_number: c.guarantorImeiNumber,
    guarantor_phone_number: c.guarantorPhoneNumber,
    guarantor_device_name: c.guarantorDeviceName,
    guarantor_relationship: c.guarantorRelationship,
    guarantor_relationship_other: c.guarantorRelationshipOther,
    guarantor_relationship_display: formatRelationship(c.guarantorRelationship, c.guarantorRelationshipOther),
    created_at: c.createdAt,
    device_id: device?.id || null,
    device_name: device?.deviceName || null,
    imei: device?.imei || null,
    device_price: device ? toNumber(device.devicePrice) : 0,
    emi_account_id: account?.id || null,
    account_code: account?.accountCode || null,
    down_payment: account ? toNumber(account.downPayment) : 0,
    remaining_amount: account ? toNumber(account.remainingAmount) : 0,
    monthly_emi_amount: account ? toNumber(account.monthlyEmiAmount) : 0,
    start_date: account ? toDateStr(account.startDate) : null,
    duration_months: account?.durationMonths || 0,
    due_day: account?.dueDay || null,
    next_due_date: nextDueDate,
    total_emi_payable: totalEmiPayable,
    total_emi_paid: totalEmiPaid,
    total_emi_pending: totalEmiPending,
    total_emi_due_amount: totalEmiDueAmount,
    remaining_installments: openInstallments.length,
    total_installments: installments.length,
    overdue_count: overdueCount,
    max_overdue_days: maxOverdueDays,
    bounce_count: activeBounces.length,
    last_bounce_date: lastBounceDate,
    total_bounce_amount: totalBounceAmount,
    total_emi_bounce_amount: pendingBounceAmount,
    total_unpaid_bounce_amount: pendingBounceAmount,
    pending_bounce_amount: pendingBounceAmount,
    total_outstanding_amount: totalOutstandingAmount,
    payment_status: paymentStatus,
    whatsapp_url: buildWhatsAppUrl({
      phone: c.phone,
      defaultCountryCode: env.business.defaultCountryCode,
      message: `Hello ${c.fullName} (Loan ID: ${c.loanId}), reminder from ${env.business.name} regarding your EMI for ${device?.deviceName || 'your device'} (IMEI: ${device?.imei || 'N/A'}). EMI Due: INR ${totalEmiDueAmount.toFixed(2)}${pendingBounceAmount > 0 ? `, Bounce Due: INR ${pendingBounceAmount.toFixed(2)}, Total Outstanding: INR ${totalOutstandingAmount.toFixed(2)}` : ''}${nextDueDate ? `, next due ${nextDueDate}` : ''}.`,
    }),
  };
}

router.get(
  '/check-loan-id',
  asyncHandler(async (req, res) => {
    const loanId = String(req.query.loanId || '').trim();
    const excludeCustomerId = req.query.excludeCustomerId ? String(req.query.excludeCustomerId) : null;
    if (!loanId) return res.json({ success: true, data: { exists: false, existing: null } });

    const existing = await prisma.customer.findFirst({
      where: {
        tenantId: req.tenantId,
        loanId: { equals: loanId, mode: 'insensitive' },
        ...(excludeCustomerId ? { id: { not: excludeCustomerId } } : {}),
      },
      select: { id: true, loanId: true, fullName: true, phone: true },
    });

    res.json({
      success: true,
      data: {
        exists: Boolean(existing),
        existing: existing ? { id: existing.id, loan_id: existing.loanId, full_name: existing.fullName, phone: existing.phone } : null,
      },
    });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    await syncOverdueInstallments(prisma, req.tenantId);

    const search = String(req.query.search || '').trim();
    const statusFilter = String(req.query.status || '').trim();
    const hasBounce = String(req.query.hasBounce || '').trim();
    const fromDate = String(req.query.fromDate || '').trim();
    const toDate = String(req.query.toDate || '').trim();
    const sortBy = String(req.query.sortBy || 'createdAt');
    const sortDir = String(req.query.sortDir || 'desc').toLowerCase() === 'asc' ? 1 : -1;
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 10)));

    const where = { tenantId: req.tenantId };
    if (search) {
      where.OR = [
        { loanId: { contains: search, mode: 'insensitive' } },
        { customerCode: { contains: search, mode: 'insensitive' } },
        { fullName: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { alternatePhone: { contains: search, mode: 'insensitive' } },
        { guarantorName: { contains: search, mode: 'insensitive' } },
        { guarantorPhoneNumber: { contains: search, mode: 'insensitive' } },
        { guarantorImeiNumber: { contains: search, mode: 'insensitive' } },
        { devices: { some: { imei: { contains: search, mode: 'insensitive' } } } },
        { devices: { some: { deviceName: { contains: search, mode: 'insensitive' } } } },
      ];
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      where.createdAt = {};
      if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) where.createdAt.gte = parseDateUTC(fromDate);
      if (/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
        const end = parseDateUTC(toDate);
        end.setUTCHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }

    const customers = await prisma.customer.findMany({
      where,
      include: {
        devices: { orderBy: { createdAt: 'desc' } },
        emiAccounts: { orderBy: { createdAt: 'desc' } },
        installments: true,
        emiBounces: {
          include: {
            bouncePayments: { select: { amount: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    let items = customers.map(summarizeCustomerRow);

    if (statusFilter && ['Paid', 'Partial', 'Pending', 'Overdue'].includes(statusFilter)) {
      items = items.filter((r) => r.payment_status === statusFilter);
    }
    if (hasBounce === 'true') items = items.filter((r) => r.bounce_count > 0);
    else if (hasBounce === 'pending') items = items.filter((r) => r.pending_bounce_amount > 0);

    const keyMap = {
      loanId: (r) => r.loan_id || '',
      name: (r) => r.full_name || '',
      phone: (r) => r.phone || '',
      imei: (r) => r.imei || '',
      device: (r) => r.device_name || '',
      downPayment: (r) => r.down_payment || 0,
      remainingAmount: (r) => r.remaining_amount || 0,
      emiAmount: (r) => r.monthly_emi_amount || 0,
      startDate: (r) => r.start_date || '',
      durationMonths: (r) => r.duration_months || 0,
      nextDueDate: (r) => r.next_due_date || '9999-12-31',
      totalEmiDue: (r) => r.total_emi_due_amount || 0,
      totalBounce: (r) => r.total_emi_bounce_amount || 0,
      totalOutstanding: (r) => r.total_outstanding_amount || 0,
      status: (r) => r.payment_status || '',
      createdAt: (r) => new Date(r.created_at).getTime(),
    };
    const getter = keyMap[sortBy] || keyMap.createdAt;
    items.sort((a, b) => {
      const av = getter(a);
      const bv = getter(b);
      if (av < bv) return -1 * sortDir;
      if (av > bv) return 1 * sortDir;
      return 0;
    });

    const total = items.length;
    const paged = items.slice((page - 1) * limit, page * limit);

    res.json({
      success: true,
      data: {
        items: paged,
        pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
      },
    });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    await syncOverdueInstallments(prisma, req.tenantId);
    const id = req.params.id;

    const customer = await prisma.customer.findFirst({
      where: { id, tenantId: req.tenantId },
      include: {
        devices: { orderBy: { createdAt: 'desc' } },
        emiAccounts: { orderBy: { createdAt: 'desc' }, include: { device: true } },
        installments: {
          orderBy: [{ emiAccountId: 'desc' }, { installmentNumber: 'asc' }],
          include: { emiAccount: { include: { device: true } } },
        },
        emiPayments: {
          orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
          include: {
            installment: true,
            paymentMethod: true,
            recordedBy: { select: { name: true } },
            emiAccount: { include: { device: true } },
          },
        },
        emiBounces: {
          orderBy: [{ bounceDate: 'desc' }, { createdAt: 'desc' }],
          include: {
            device: true,
            bouncePayments: { select: { amount: true } },
          },
        },
        bouncePayments: {
          orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
          include: { bounce: true, paymentMethod: true, recordedBy: { select: { name: true } } },
        },
      },
    });

    if (!customer) throw new AppError(404, 'Customer not found');

    const totalEmiPayable = roundCurrency(customer.installments.reduce((s, i) => s + toNumber(i.emiAmount), 0));
    const totalEmiPaid = roundCurrency(customer.emiPayments.reduce((s, p) => s + toNumber(p.amount), 0));
    // Calculate unpaid EMI from installment payment balances (sum of unpaid & partially paid balances)
    const totalEmiPending = roundCurrency(
      customer.installments.reduce(
        (s, i) => s + Math.max(0, roundCurrency(toNumber(i.emiAmount) - toNumber(i.paidAmount))),
        0
      )
    );
    const remainingInstallments = customer.installments.filter(
      (i) => toNumber(i.paidAmount) + 0.009 < toNumber(i.emiAmount)
    ).length;
    const overdueCount = customer.installments.filter((i) => i.paymentStatus === 'Overdue').length;

    const bounces = customer.emiBounces.map((b) => {
      const paidAmt = getBouncePaidAmount(b);
      const outstandingAmt = getRowOutstanding(b);
      return {
        id: b.id,
        emi_account_id: b.emiAccountId,
        installment_id: b.installmentId,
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
        paid_amount: paidAmt,
        waived_amount: toNumber(b.waivedAmount),
        outstanding_amount: outstandingAmt,
        is_auto_generated: b.isAutoGenerated,
        bounce_reason: b.bounceReason,
        status: b.status,
        reversed_at: b.reversedAt,
        reversed_reason: b.reversedReason,
        notes: b.notes,
        device_name: b.device.deviceName,
        imei: b.device.imei,
      };
    });

    const activeBounces = bounces.filter((b) => b.status !== 'Reversed');
    const totalBounceAmount = roundCurrency(activeBounces.reduce((s, b) => s + b.incremental_charge, 0));
    const totalBouncePaid = roundCurrency(customer.bouncePayments.reduce((s, bp) => s + toNumber(bp.amount), 0));
    const totalBounceWaived = roundCurrency(activeBounces.reduce((s, b) => s + b.waived_amount, 0));
    const totalBouncePending = roundCurrency(
      activeBounces.filter((b) => b.status === 'Pending').reduce((s, b) => s + b.outstanding_amount, 0)
    );
    const totalOutstandingAmount = roundCurrency(totalEmiPending + totalBouncePending);

    // Map installment-wise bounce charges and unpaid bounce balance for the installment schedule view
    const bounceByInstallment = new Map();
    for (const b of activeBounces) {
      if (!b.installment_id) continue;
      const prev = bounceByInstallment.get(b.installment_id) || { total: 0, pending: 0, count: 0 };
      prev.total = roundCurrency(prev.total + b.incremental_charge);
      prev.pending = roundCurrency(prev.pending + b.outstanding_amount);
      prev.count += 1;
      bounceByInstallment.set(b.installment_id, prev);
    }
    const maxOverdueDays = customer.installments.reduce(
      (max, i) => (i.paymentStatus === 'Overdue' ? Math.max(max, calculateOverdueDays(toDateStr(i.dueDate))) : max),
      0
    );

    const primaryDevice = customer.devices[0] || null;

    res.json({
      success: true,
      data: {
        customer: {
          id: customer.id,
          customer_code: customer.customerCode,
          loan_id: customer.loanId,
          full_name: customer.fullName,
          phone: customer.phone,
          alternate_phone: customer.alternatePhone,
          address: customer.address,
          notes: customer.notes,
          guarantor_name: customer.guarantorName,
          guarantor_imei_number: customer.guarantorImeiNumber,
          guarantor_phone_number: customer.guarantorPhoneNumber,
          guarantor_device_name: customer.guarantorDeviceName,
          guarantor_relationship: customer.guarantorRelationship,
          guarantor_relationship_other: customer.guarantorRelationshipOther,
          guarantor_relationship_display: formatRelationship(customer.guarantorRelationship, customer.guarantorRelationshipOther),
          created_at: customer.createdAt,
          whatsapp_url: buildWhatsAppUrl({
            phone: customer.phone,
            defaultCountryCode: env.business.defaultCountryCode,
            message: `Hello ${customer.fullName} (Loan ID: ${customer.loanId}), reminder from ${env.business.name} regarding ${primaryDevice?.deviceName || 'your device'} (IMEI: ${primaryDevice?.imei || 'N/A'}). Pending EMI: INR ${totalEmiPending.toFixed(2)}${totalBouncePending > 0 ? `, Pending Bounce: INR ${totalBouncePending.toFixed(2)}` : ''}.`,
          }),
        },
        summary: {
          totalEmiPayable,
          totalEmiPaid,
          totalEmiPending,
          totalEmiDueAmount: totalEmiPending,
          totalInstallments: customer.installments.length,
          paidInstallments: customer.installments.length - remainingInstallments,
          remainingInstallments,
          overdueCount,
          maxOverdueDays,
          bounceCount: activeBounces.length,
          totalBounceAmount,
          totalBouncePaid,
          totalBounceWaived,
          totalBouncePending,
          totalUnpaidBounceAmount: totalBouncePending,
          combinedOutstanding: totalOutstandingAmount,
          totalOutstandingAmount,
        },
        devices: customer.devices.map((d) => ({
          id: d.id,
          device_name: d.deviceName,
          imei: d.imei,
          device_price: toNumber(d.devicePrice),
          notes: d.notes,
        })),
        emiAccounts: customer.emiAccounts.map((a) => ({
          id: a.id,
          account_code: a.accountCode,
          device_id: a.deviceId,
          device_name: a.device.deviceName,
          imei: a.device.imei,
          device_price: toNumber(a.devicePrice),
          down_payment: toNumber(a.downPayment),
          remaining_amount: toNumber(a.remainingAmount),
          monthly_emi_amount: toNumber(a.monthlyEmiAmount),
          total_emi_payable: toNumber(a.totalEmiPayable),
          start_date: toDateStr(a.startDate),
          duration_months: a.durationMonths,
          due_day: a.dueDay,
          initial_bounce_amount: toNumber(a.initialBounceAmount),
          additional_bounce_amount: toNumber(a.additionalBounceAmount),
          bounce_interval_days: a.bounceIntervalDays,
          maximum_bounce_amount: a.maximumBounceAmount !== null ? toNumber(a.maximumBounceAmount) : null,
          partial_payment_policy: a.partialPaymentPolicy,
          status: a.status,
        })),
        installments: customer.installments.map((i) => {
          const emiAmt = toNumber(i.emiAmount);
          const paidAmt = toNumber(i.paidAmount);
          const remainingAmt = Math.max(0, roundCurrency(emiAmt - paidAmt));
          const bInfo = bounceByInstallment.get(i.id) || { total: 0, pending: 0, count: 0 };
          return {
            id: i.id,
            emi_account_id: i.emiAccountId,
            installment_number: i.installmentNumber,
            device_name: i.emiAccount.device.deviceName,
            imei: i.emiAccount.device.imei,
            due_date: toDateStr(i.dueDate),
            overdue_days: i.paymentStatus === 'Overdue' ? calculateOverdueDays(toDateStr(i.dueDate)) : 0,
            emi_amount: emiAmt,
            paid_amount: paidAmt,
            remaining_amount: remainingAmt,
            bounce_count: bInfo.count,
            bounce_total_amount: bInfo.total,
            bounce_pending_amount: bInfo.pending,
            total_due_amount: roundCurrency(remainingAmt + bInfo.pending),
            payment_status: i.paymentStatus,
            payment_date: i.paymentDate,
          };
        }),
        emiPayments: customer.emiPayments.map((p) => ({
          id: p.id,
          emi_account_id: p.emiAccountId,
          installment_id: p.installmentId,
          installment_number: p.installment.installmentNumber,
          device_name: p.emiAccount.device.deviceName,
          imei: p.emiAccount.device.imei,
          amount: toNumber(p.amount),
          payment_date: p.paymentDate,
          payment_method: p.paymentMethod?.name || 'Other',
          transaction_reference: p.transactionReference,
          notes: p.notes,
          recorded_by_name: p.recordedBy?.name || null,
        })),
        bounces,
        bouncePayments: customer.bouncePayments.map((bp) => ({
          id: bp.id,
          bounce_id: bp.bounceId,
          bounce_date: toDateStr(bp.bounce.bounceDate),
          bounce_reason: bp.bounce.bounceReason,
          amount: toNumber(bp.amount),
          payment_date: bp.paymentDate,
          payment_method: bp.paymentMethod?.name || 'Other',
          transaction_reference: bp.transactionReference,
        })),
      },
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const data = createCustomerSchema.parse(req.body);
    if (data.downPayment > data.devicePrice) {
      throw new AppError(400, 'Down payment cannot exceed device price');
    }

    const result = await prisma.$transaction(async (tx) => {
      const dup = await checkDuplicateImei(tx, req.tenantId, data.imei);
      if (dup) {
        throw new AppError(
          409,
          `Duplicate IMEI registration blocked: IMEI ${data.imei} is already assigned to ${dup.customer_name} (${dup.device_name}).`,
          { code: 'DUPLICATE_IMEI', details: dup }
        );
      }

      const manualLoanId = data.loanId.trim();
      const dupLoan = await tx.customer.findFirst({
        where: { tenantId: req.tenantId, loanId: { equals: manualLoanId, mode: 'insensitive' } },
        select: { id: true, loanId: true, fullName: true },
      });
      if (dupLoan) {
        throw new AppError(
          409,
          `Loan ID "${manualLoanId}" already exists (assigned to ${dupLoan.fullName}). Please enter a unique Loan ID.`,
          { code: 'DUPLICATE_LOAN_ID', details: dupLoan }
        );
      }

      const customerCode = await nextCustomerCode(tx, req.tenantId);
      const loanId = manualLoanId;
      const guarantorData = normalizeGuarantorInput(data);

      const customer = await tx.customer.create({
        data: {
          tenantId: req.tenantId,
          customerCode,
          loanId,
          fullName: data.fullName,
          phone: data.phone,
          alternatePhone: data.alternatePhone || null,
          address: data.address || null,
          notes: data.notes || null,
          ...guarantorData,
        },
      });

      const device = await tx.device.create({
        data: {
          tenantId: req.tenantId,
          customerId: customer.id,
          deviceName: data.deviceName,
          imei: String(data.imei).trim(),
          devicePrice: data.devicePrice,
        },
      });

      const emiAccount = await createEmiAccountWithInstallmentsTx(tx, {
        tenantId: req.tenantId,
        customerId: customer.id,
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
        notes: data.notes || null,
      });

      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'CREATE_CUSTOMER',
        entityType: 'customer',
        entityId: customer.id,
        details: { customerCode, loanId, imei: device.imei, hasGuarantor: Boolean(guarantorData.guarantorName) },
        ipAddress: req.ip,
      });

      return { customerId: customer.id, customerCode, loanId, deviceId: device.id, emiAccount };
    });

    res.status(201).json({
      success: true,
      message: `Customer created with Loan ID ${result.loanId}`,
      data: result,
    });
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const data = updateCustomerSchema.parse(req.body);

    await prisma.$transaction(async (tx) => {
      const existing = await tx.customer.findFirst({ where: { id, tenantId: req.tenantId } });
      if (!existing) throw new AppError(404, 'Customer not found');

      let nextLoanIdValue = existing.loanId;
      if (data.loanId !== undefined) {
        const candidateLoanId = data.loanId.trim();
        if (candidateLoanId.toLowerCase() !== existing.loanId.toLowerCase()) {
          const dupLoan = await tx.customer.findFirst({
            where: {
              tenantId: req.tenantId,
              loanId: { equals: candidateLoanId, mode: 'insensitive' },
              id: { not: id },
            },
            select: { id: true, loanId: true, fullName: true },
          });
          if (dupLoan) {
            throw new AppError(
              409,
              `Loan ID "${candidateLoanId}" already exists (assigned to ${dupLoan.fullName}). Please enter a unique Loan ID.`,
              { code: 'DUPLICATE_LOAN_ID', details: dupLoan }
            );
          }
        }
        nextLoanIdValue = candidateLoanId;
      }

      const hasGuarantorPayload = [
        'guarantorName',
        'guarantorImeiNumber',
        'guarantorPhoneNumber',
        'guarantorDeviceName',
        'guarantorRelationship',
        'guarantorRelationshipOther',
      ].some((k) => Object.prototype.hasOwnProperty.call(req.body, k));

      await tx.customer.update({
        where: { id },
        data: {
          loanId: nextLoanIdValue,
          fullName: data.fullName,
          phone: data.phone,
          alternatePhone: data.alternatePhone || null,
          address: data.address || null,
          notes: data.notes || null,
          ...(hasGuarantorPayload ? normalizeGuarantorInput(data) : {}),
        },
      });

      if (data.deviceId && (data.deviceName || data.imei || data.devicePrice)) {
        const dev = await tx.device.findFirst({ where: { id: data.deviceId, customerId: id, tenantId: req.tenantId } });
        if (!dev) throw new AppError(404, 'Device not found for this customer');

        const nextImei = data.imei ? String(data.imei).trim() : dev.imei;
        if (nextImei !== dev.imei) {
          const dup = await checkDuplicateImei(tx, req.tenantId, nextImei, dev.id);
          if (dup) {
            throw new AppError(409, `Duplicate IMEI registration blocked: IMEI ${nextImei} is already assigned to ${dup.customer_name}.`, {
              code: 'DUPLICATE_IMEI',
              details: dup,
            });
          }
        }

        await tx.device.update({
          where: { id: dev.id },
          data: {
            deviceName: data.deviceName || dev.deviceName,
            imei: nextImei,
            ...(data.devicePrice ? { devicePrice: data.devicePrice } : {}),
          },
        });
      }

      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'UPDATE_CUSTOMER',
        entityType: 'customer',
        entityId: id,
        details: { loanId: existing.loanId, fullName: data.fullName },
        ipAddress: req.ip,
      });
    });

    res.json({ success: true, message: 'Customer updated successfully' });
  })
);

// PUT /api/customers/:id/guarantor — dedicated endpoint to edit guarantor information
router.put(
  '/:id/guarantor',
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const data = updateGuarantorSchema.parse(req.body);
    const guarantorData = normalizeGuarantorInput(data);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.customer.findFirst({ where: { id, tenantId: req.tenantId } });
      if (!existing) throw new AppError(404, 'Customer not found');

      const cust = await tx.customer.update({
        where: { id },
        data: guarantorData,
      });

      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'UPDATE_GUARANTOR',
        entityType: 'customer',
        entityId: id,
        details: { loanId: existing.loanId, ...guarantorData },
        ipAddress: req.ip,
      });

      return cust;
    });

    res.json({
      success: true,
      message: 'Guarantor information updated successfully',
      data: {
        guarantor_name: updated.guarantorName,
        guarantor_imei_number: updated.guarantorImeiNumber,
        guarantor_phone_number: updated.guarantorPhoneNumber,
        guarantor_device_name: updated.guarantorDeviceName,
        guarantor_relationship: updated.guarantorRelationship,
        guarantor_relationship_other: updated.guarantorRelationshipOther,
        guarantor_relationship_display: formatRelationship(updated.guarantorRelationship, updated.guarantorRelationshipOther),
      },
    });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const storageKeysToRemove = await prisma.$transaction(async (tx) => {
      const existing = await tx.customer.findFirst({
        where: { id, tenantId: req.tenantId },
        include: { documents: { select: { storageKey: true } } },
      });
      if (!existing) throw new AppError(404, 'Customer not found');
      const keys = existing.documents.map((d) => d.storageKey);
      await tx.customer.delete({ where: { id } });
      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'DELETE_CUSTOMER',
        entityType: 'customer',
        entityId: id,
        details: { loanId: existing.loanId, fullName: existing.fullName, deletedDocuments: keys.length },
        ipAddress: req.ip,
      });
      return keys;
    });
    for (const key of storageKeysToRemove) removeEncryptedFile(key, req.tenantId);
    res.json({ success: true, message: 'Customer deleted successfully' });
  })
);

module.exports = router;
