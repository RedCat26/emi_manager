const express = require('express');
const { z } = require('zod');
const { prisma, toNumber, logAudit } = require('../db/prisma');
const { authenticate, requireTenant } = require('../middleware/auth');
const { AppError, asyncHandler } = require('../utils/errors');
const { checkDuplicateImei } = require('../services/emiService');

const router = express.Router();
router.use(authenticate, requireTenant);

const deviceSchema = z.object({
  customerId: z.string().uuid(),
  deviceName: z.string().trim().min(1).max(150),
  imei: z.string().trim().regex(/^[A-Za-z0-9-]{6,32}$/),
  devicePrice: z.coerce.number().positive(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

router.get(
  '/check-imei',
  asyncHandler(async (req, res) => {
    const imei = String(req.query.imei || '').trim();
    const excludeDeviceId = req.query.excludeDeviceId ? String(req.query.excludeDeviceId) : null;
    if (!imei) return res.json({ success: true, data: { exists: false, existing: null } });
    const existing = await checkDuplicateImei(prisma, req.tenantId, imei, excludeDeviceId);
    res.json({ success: true, data: { exists: Boolean(existing), existing } });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const search = String(req.query.search || '').trim();
    const where = {
      tenantId: req.tenantId,
      ...(search
        ? {
            OR: [
              { deviceName: { contains: search, mode: 'insensitive' } },
              { imei: { contains: search, mode: 'insensitive' } },
              { customer: { fullName: { contains: search, mode: 'insensitive' } } },
              { customer: { loanId: { contains: search, mode: 'insensitive' } } },
              { customer: { phone: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const devices = await prisma.device.findMany({
      where,
      include: {
        customer: { select: { loanId: true, customerCode: true, fullName: true, phone: true } },
        emiAccounts: { select: { id: true, accountCode: true, monthlyEmiAmount: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      success: true,
      data: devices.map((d) => ({
        id: d.id,
        customer_id: d.customerId,
        loan_id: d.customer.loanId,
        customer_code: d.customer.customerCode,
        customer_name: d.customer.fullName,
        customer_phone: d.customer.phone,
        device_name: d.deviceName,
        imei: d.imei,
        device_price: toNumber(d.devicePrice),
        notes: d.notes,
        emi_account_id: d.emiAccounts[0]?.id || null,
        account_code: d.emiAccounts[0]?.accountCode || null,
        emi_status: d.emiAccounts[0]?.status || null,
      })),
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const data = deviceSchema.parse(req.body);
    const created = await prisma.$transaction(async (tx) => {
      const cust = await tx.customer.findFirst({
        where: { id: data.customerId, tenantId: req.tenantId },
        select: { id: true },
      });
      if (!cust) throw new AppError(404, 'Customer not found');
      const dup = await checkDuplicateImei(tx, req.tenantId, data.imei);
      if (dup) {
        throw new AppError(409, `Duplicate IMEI ${data.imei} is already registered to ${dup.customer_name}.`, {
          code: 'DUPLICATE_IMEI',
          details: dup,
        });
      }
      const device = await tx.device.create({ data: { ...data, tenantId: req.tenantId } });
      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'CREATE_DEVICE',
        entityType: 'device',
        entityId: device.id,
        details: { imei: device.imei, deviceName: device.deviceName },
        ipAddress: req.ip,
      });
      return device;
    });
    res.status(201).json({ success: true, message: 'Device added', data: { id: created.id } });
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const data = deviceSchema.partial().parse(req.body);
    await prisma.$transaction(async (tx) => {
      const existing = await tx.device.findFirst({ where: { id, tenantId: req.tenantId } });
      if (!existing) throw new AppError(404, 'Device not found');
      const nextImei = data.imei ? data.imei.trim() : existing.imei;
      if (nextImei !== existing.imei) {
        const dup = await checkDuplicateImei(tx, req.tenantId, nextImei, id);
        if (dup) throw new AppError(409, `Duplicate IMEI ${nextImei} already exists.`, { code: 'DUPLICATE_IMEI' });
      }
      await tx.device.update({
        where: { id },
        data: {
          deviceName: data.deviceName || existing.deviceName,
          imei: nextImei,
          ...(data.devicePrice ? { devicePrice: data.devicePrice } : {}),
          notes: data.notes !== undefined ? data.notes : existing.notes,
        },
      });
    });
    res.json({ success: true, message: 'Device updated' });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.device.findFirst({ where: { id: req.params.id, tenantId: req.tenantId } });
    if (!existing) throw new AppError(404, 'Device not found');
    await prisma.device.delete({ where: { id: existing.id } });
    res.json({ success: true, message: 'Device deleted' });
  })
);

module.exports = router;
