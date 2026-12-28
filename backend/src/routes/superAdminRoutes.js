const express = require('express');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');
const { z } = require('zod');
const { prisma, toNumber, toDateStr, logAudit } = require('../db/prisma');
const {
  authenticate,
  requireSuperAdmin,
  signAccessToken,
  signRefreshToken,
} = require('../middleware/auth');
const { AppError, asyncHandler } = require('../utils/errors');
const { roundCurrency, getTodayDateString, parseDateUTC } = require('../utils/emiMath');
const { getIncrementalCharge, getRowOutstanding } = require('../services/bounceService');
const { STORAGE_ROOT, removeEncryptedFile } = require('../services/documentStorageService');
const { getSystemSettings, updateSystemSettings } = require('../services/settingsService');

const router = express.Router();

const superAdminLoginSchema = z.object({
  identifier: z.string().trim().min(1).max(160).optional(),
  username: z.string().trim().min(1).max(160).optional(),
  email: z.string().trim().min(1).max(160).optional(),
  password: z.string().min(1, 'Password is required'),
}).refine((d) => Boolean(d.identifier || d.username || d.email), {
  message: 'Username or email is required',
});

const createTenantSchema = z
  .object({
    businessName: z.string().trim().min(2, 'Business name is required').max(180),
    ownerName: z.string().trim().min(2, 'Owner name is required').max(150),
    phone: z.string().trim().min(7, 'Valid phone number is required').max(30),
    email: z.preprocess((v) => (v === '' ? null : v), z.string().trim().email('Valid email required').max(160).nullable().optional()),
    address: z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(1000).nullable().optional()),
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters')
      .max(80)
      .regex(/^[a-zA-Z0-9._-]+$/, 'Username may contain letters, numbers, dot, underscore, or hyphen'),
    password: z.string().min(6, 'Password must be at least 6 characters').max(128),
    confirmPassword: z.string().min(1, 'Please confirm password').optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date must be YYYY-MM-DD'),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expiry date must be YYYY-MM-DD'),
    accountStatus: z.enum(['Active', 'Inactive', 'Blocked']).optional().default('Active'),
    notes: z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(1000).nullable().optional()),
  })
  .refine((d) => !d.confirmPassword || d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })
  .refine((d) => d.expiryDate >= d.startDate, {
    message: 'Expiry date must be on or after start date',
    path: ['expiryDate'],
  });

const updateTenantSchema = z
  .object({
    businessName: z.string().trim().min(2).max(180),
    ownerName: z.string().trim().min(2).max(150),
    phone: z.string().trim().min(7).max(30),
    email: z.preprocess((v) => (v === '' ? null : v), z.string().trim().email().max(160).nullable().optional()),
    address: z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(1000).nullable().optional()),
    username: z
      .string()
      .trim()
      .min(3)
      .max(80)
      .regex(/^[a-zA-Z0-9._-]+$/),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    accountStatus: z.enum(['Active', 'Inactive', 'Blocked', 'Archived']).optional(),
    notes: z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(1000).nullable().optional()),
  })
  .refine((d) => d.expiryDate >= d.startDate, {
    message: 'Expiry date must be on or after start date',
    path: ['expiryDate'],
  });

const statusUpdateSchema = z.object({
  status: z.enum(['Active', 'Inactive', 'Blocked', 'Archived']),
  reason: z.string().trim().max(500).optional(),
});

const resetPasswordSchema = z
  .object({
    newPassword: z.string().min(6, 'Password must be at least 6 characters').max(128),
    confirmPassword: z.string().optional(),
  })
  .refine((d) => !d.confirmPassword || d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

async function nextBusinessCode(tx) {
  const existing = await tx.tenant.findMany({ select: { businessCode: true } });
  let maxNum = 0;
  for (const row of existing) {
    const m = /^BIZ-(\d+)$/i.exec(row.businessCode);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  let seq = maxNum + 1;
  while (true) {
    const code = `BIZ-${String(seq).padStart(4, '0')}`;
    const dup = await tx.tenant.findUnique({ where: { businessCode: code }, select: { id: true } });
    if (!dup) return code;
    seq += 1;
  }
}

function getEffectiveStatus(tenant, today = getTodayDateString()) {
  if (tenant.accountStatus === 'Archived') return 'Archived';
  if (tenant.accountStatus === 'Blocked') return 'Blocked';
  if (tenant.accountStatus === 'Inactive') return 'Inactive';
  const expiry = toDateStr(tenant.expiryDate);
  if (expiry && expiry < today) return 'Expired';
  return 'Active';
}

function computeTenantMetrics(tenant, today) {
  const installments = tenant.installments || [];
  const emiPayments = tenant.emiPayments || [];
  const bounces = (tenant.emiBounces || []).filter((b) => b.status !== 'Reversed');

  const emiCollected = roundCurrency(emiPayments.reduce((s, p) => s + toNumber(p.amount), 0));
  const emiDue = roundCurrency(
    installments.reduce((s, i) => s + Math.max(0, roundCurrency(toNumber(i.emiAmount) - toNumber(i.paidAmount))), 0)
  );
  const bounceTotal = roundCurrency(bounces.reduce((s, b) => s + getIncrementalCharge(b), 0));
  const bouncePending = roundCurrency(bounces.reduce((s, b) => s + getRowOutstanding(b), 0));
  const bounceCollected = roundCurrency((tenant.bouncePayments || []).reduce((s, bp) => s + toNumber(bp.amount), 0));
  const totalOutstanding = roundCurrency(emiDue + bouncePending);

  return {
    id: tenant.id,
    business_code: tenant.businessCode,
    business_name: tenant.businessName,
    owner_name: tenant.ownerName,
    phone: tenant.phone,
    email: tenant.email,
    address: tenant.address,
    username: tenant.username,
    account_status: tenant.accountStatus,
    effective_status: getEffectiveStatus(tenant, today),
    start_date: toDateStr(tenant.startDate),
    expiry_date: toDateStr(tenant.expiryDate),
    notes: tenant.notes,
    archived_at: tenant.archivedAt,
    created_at: tenant.createdAt,
    updated_at: tenant.updatedAt,
    stats: {
      customers_count: tenant._count?.customers ?? 0,
      devices_count: tenant._count?.devices ?? 0,
      emi_accounts_count: tenant._count?.emiAccounts ?? 0,
      users_count: tenant._count?.users ?? 0,
      emi_collected: emiCollected,
      emi_due: emiDue,
      bounce_total: bounceTotal,
      bounce_collected: bounceCollected,
      bounce_pending: bouncePending,
      total_outstanding: totalOutstanding,
    },
  };
}

// POST /api/super-admin/login — Dedicated Super Admin login portal
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const data = superAdminLoginSchema.parse(req.body);
    const identifier = String(data.identifier || data.username || data.email || '').trim().toLowerCase();

    const user = await prisma.user.findFirst({
      where: {
        role: 'super_admin',
        OR: [
          { username: { equals: identifier, mode: 'insensitive' } },
          { email: { equals: identifier, mode: 'insensitive' } },
        ],
      },
    });

    if (!user) {
      throw new AppError(401, 'Invalid Super Admin credentials', { code: 'INVALID_CREDENTIALS' });
    }
    if (!user.isActive) {
      throw new AppError(403, 'Super Admin account is disabled.', { code: 'ACCOUNT_DISABLED' });
    }

    const valid = await bcrypt.compare(data.password, user.passwordHash);
    if (!valid) {
      throw new AppError(401, 'Invalid Super Admin credentials', { code: 'INVALID_CREDENTIALS' });
    }

    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await logAudit(prisma, {
      tenantId: null,
      userId: user.id,
      action: 'SUPER_ADMIN_LOGIN',
      entityType: 'super_admin',
      entityId: user.id,
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      data: {
        token: signAccessToken(user),
        refreshToken: signRefreshToken(user),
        user: {
          id: user.id,
          name: user.name,
          username: user.username,
          email: user.email,
          role: user.role,
          tenantId: null,
          tenant: null,
        },
      },
    });
  })
);

// All routes below require verified Super Admin JWT
router.use(authenticate, requireSuperAdmin);

// GET /api/super-admin/dashboard — Platform-wide KPIs & account breakdown
router.get(
  '/dashboard',
  asyncHandler(async (_req, res) => {
    const today = getTodayDateString();
    const tenants = await prisma.tenant.findMany({
      include: {
        _count: { select: { customers: true, devices: true, emiAccounts: true, users: true } },
        installments: { select: { emiAmount: true, paidAmount: true } },
        emiPayments: { select: { amount: true } },
        emiBounces: {
          include: { bouncePayments: { select: { amount: true } } },
        },
        bouncePayments: { select: { amount: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const accounts = tenants.map((t) => computeTenantMetrics(t, today));

    const summary = {
      totalAccounts: accounts.length,
      activeAccounts: accounts.filter((a) => a.effective_status === 'Active').length,
      inactiveAccounts: accounts.filter((a) => a.effective_status === 'Inactive').length,
      blockedAccounts: accounts.filter((a) => a.effective_status === 'Blocked').length,
      archivedAccounts: accounts.filter((a) => a.effective_status === 'Archived').length,
      expiredAccounts: accounts.filter((a) => a.effective_status === 'Expired').length,
      totalCustomers: accounts.reduce((s, a) => s + a.stats.customers_count, 0),
      totalDevices: accounts.reduce((s, a) => s + a.stats.devices_count, 0),
      totalEmiCollected: roundCurrency(accounts.reduce((s, a) => s + a.stats.emi_collected, 0)),
      totalEmiDue: roundCurrency(accounts.reduce((s, a) => s + a.stats.emi_due, 0)),
      totalBounceAmount: roundCurrency(accounts.reduce((s, a) => s + a.stats.bounce_total, 0)),
      totalBouncePending: roundCurrency(accounts.reduce((s, a) => s + a.stats.bounce_pending, 0)),
      totalOutstandingAmount: roundCurrency(accounts.reduce((s, a) => s + a.stats.total_outstanding, 0)),
    };

    const expiringSoon = accounts.filter((a) => {
      if (a.effective_status !== 'Active') return false;
      const diff = Math.round((parseDateUTC(a.expiry_date) - parseDateUTC(today)) / 86400000);
      return diff >= 0 && diff <= 30;
    });

    res.json({
      success: true,
      data: {
        summary,
        expiringSoon,
        recentAccounts: accounts.slice(0, 8),
      },
    });
  })
);

// GET /api/super-admin/tenants — Search/filter/paginate business accounts
router.get(
  '/tenants',
  asyncHandler(async (req, res) => {
    const today = getTodayDateString();
    const search = String(req.query.search || '').trim();
    const statusFilter = String(req.query.status || '').trim();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

    const where = {};
    if (search) {
      where.OR = [
        { businessCode: { contains: search, mode: 'insensitive' } },
        { businessName: { contains: search, mode: 'insensitive' } },
        { ownerName: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { username: { contains: search, mode: 'insensitive' } },
      ];
    }

    const tenants = await prisma.tenant.findMany({
      where,
      include: {
        _count: { select: { customers: true, devices: true, emiAccounts: true, users: true } },
        installments: { select: { emiAmount: true, paidAmount: true } },
        emiPayments: { select: { amount: true } },
        emiBounces: {
          include: { bouncePayments: { select: { amount: true } } },
        },
        bouncePayments: { select: { amount: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    let items = tenants.map((t) => computeTenantMetrics(t, today));
    if (statusFilter && ['Active', 'Inactive', 'Blocked', 'Archived', 'Expired'].includes(statusFilter)) {
      items = items.filter((item) => item.effective_status === statusFilter);
    }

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

// GET /api/super-admin/tenants/:id — Single business account details + stats
router.get(
  '/tenants/:id',
  asyncHandler(async (req, res) => {
    const today = getTodayDateString();
    const tenant = await prisma.tenant.findUnique({
      where: { id: req.params.id },
      include: {
        _count: { select: { customers: true, devices: true, emiAccounts: true, users: true } },
        users: {
          select: { id: true, name: true, username: true, email: true, role: true, isActive: true, lastLoginAt: true },
          orderBy: { createdAt: 'asc' },
        },
        installments: { select: { emiAmount: true, paidAmount: true } },
        emiPayments: { select: { amount: true } },
        emiBounces: {
          include: { bouncePayments: { select: { amount: true } } },
        },
        bouncePayments: { select: { amount: true } },
      },
    });
    if (!tenant) throw new AppError(404, 'Business account not found');

    res.json({
      success: true,
      data: {
        ...computeTenantMetrics(tenant, today),
        users: tenant.users,
      },
    });
  })
);

// POST /api/super-admin/tenants — Create new business account + admin user atomically
router.post(
  '/tenants',
  asyncHandler(async (req, res) => {
    const data = createTenantSchema.parse(req.body);
    const username = data.username.toLowerCase();
    const email = data.email ? data.email.toLowerCase() : `${username}@tenant.local`;

    const existingUsername = await prisma.tenant.findFirst({
      where: { username: { equals: username, mode: 'insensitive' } },
      select: { id: true },
    });
    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: username, mode: 'insensitive' } },
          { email: { equals: email, mode: 'insensitive' } },
        ],
      },
      select: { id: true, username: true, email: true },
    });
    if (existingUsername || (existingUser && existingUser.username?.toLowerCase() === username)) {
      throw new AppError(409, `Username "${username}" is already taken. Choose a different Login ID.`);
    }
    if (existingUser && existingUser.email?.toLowerCase() === email) {
      throw new AppError(409, `Email "${email}" is already in use by another account.`);
    }

    const passwordHash = await bcrypt.hash(data.password, 10);

    const created = await prisma.$transaction(async (tx) => {
      const businessCode = await nextBusinessCode(tx);

      const tenant = await tx.tenant.create({
        data: {
          businessCode,
          businessName: data.businessName,
          ownerName: data.ownerName,
          phone: data.phone,
          email: data.email ? data.email.toLowerCase() : null,
          address: data.address || null,
          username,
          passwordHash,
          accountStatus: data.accountStatus || 'Active',
          startDate: parseDateUTC(data.startDate),
          expiryDate: parseDateUTC(data.expiryDate),
          notes: data.notes || null,
        },
      });

      const adminUser = await tx.user.create({
        data: {
          tenantId: tenant.id,
          name: data.ownerName,
          username,
          email,
          passwordHash,
          role: 'admin',
          status: data.accountStatus === 'Active' ? 'Active' : 'Inactive',
          isActive: data.accountStatus === 'Active',
        },
        select: { id: true, username: true, email: true, role: true },
      });

      await logAudit(tx, {
        tenantId: null,
        userId: req.user.id,
        action: 'CREATE_TENANT',
        entityType: 'tenant',
        entityId: tenant.id,
        details: {
          businessCode,
          businessName: tenant.businessName,
          username,
          startDate: data.startDate,
          expiryDate: data.expiryDate,
          status: data.accountStatus,
        },
        ipAddress: req.ip,
      });

      return { tenant, adminUser };
    });

    res.status(201).json({
      success: true,
      message: `Business account "${created.tenant.businessName}" (${created.tenant.businessCode}) created successfully.`,
      data: {
        id: created.tenant.id,
        business_code: created.tenant.businessCode,
        business_name: created.tenant.businessName,
        owner_name: created.tenant.ownerName,
        username: created.tenant.username,
        email: created.adminUser.email,
        account_status: created.tenant.accountStatus,
        start_date: toDateStr(created.tenant.startDate),
        expiry_date: toDateStr(created.tenant.expiryDate),
      },
    });
  })
);

// PUT /api/super-admin/tenants/:id — Edit business account details
router.put(
  '/tenants/:id',
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const data = updateTenantSchema.parse(req.body);
    const username = data.username.toLowerCase();

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.tenant.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, 'Business account not found');

      if (username !== existing.username.toLowerCase()) {
        const dupTenant = await tx.tenant.findFirst({
          where: { username: { equals: username, mode: 'insensitive' }, id: { not: id } },
          select: { id: true },
        });
        const dupUser = await tx.user.findFirst({
          where: { username: { equals: username, mode: 'insensitive' }, tenantId: { not: id } },
          select: { id: true },
        });
        if (dupTenant || dupUser) {
          throw new AppError(409, `Username "${username}" is already in use.`);
        }
      }

      const nextStatus = data.accountStatus || existing.accountStatus;
      const tenant = await tx.tenant.update({
        where: { id },
        data: {
          businessName: data.businessName,
          ownerName: data.ownerName,
          phone: data.phone,
          email: data.email ? data.email.toLowerCase() : null,
          address: data.address || null,
          username,
          startDate: parseDateUTC(data.startDate),
          expiryDate: parseDateUTC(data.expiryDate),
          accountStatus: nextStatus,
          archivedAt: nextStatus === 'Archived' ? existing.archivedAt || new Date() : null,
          notes: data.notes !== undefined ? data.notes : existing.notes,
        },
      });

      const primaryAdmin = await tx.user.findFirst({
        where: { tenantId: id, role: 'admin' },
        orderBy: { createdAt: 'asc' },
      });
      if (primaryAdmin) {
        const userPatch = {
          name: data.ownerName,
          username,
        };
        if (data.email && data.email.toLowerCase() !== primaryAdmin.email.toLowerCase()) {
          const emailTaken = await tx.user.findFirst({
            where: { email: { equals: data.email.toLowerCase(), mode: 'insensitive' }, id: { not: primaryAdmin.id } },
          });
          if (!emailTaken) userPatch.email = data.email.toLowerCase();
        }
        if (nextStatus !== 'Active') {
          userPatch.isActive = false;
          userPatch.status = nextStatus;
          userPatch.tokenVersion = { increment: 1 };
        } else if (existing.accountStatus !== 'Active' && nextStatus === 'Active') {
          userPatch.isActive = true;
          userPatch.status = 'Active';
        }
        await tx.user.update({ where: { id: primaryAdmin.id }, data: userPatch });
      }

      await logAudit(tx, {
        tenantId: null,
        userId: req.user.id,
        action: 'UPDATE_TENANT',
        entityType: 'tenant',
        entityId: id,
        details: { businessCode: tenant.businessCode, businessName: tenant.businessName, username, status: nextStatus },
        ipAddress: req.ip,
      });

      return tenant;
    });

    res.json({
      success: true,
      message: 'Business account updated successfully',
      data: {
        id: updated.id,
        business_code: updated.businessCode,
        account_status: updated.accountStatus,
      },
    });
  })
);

// POST /api/super-admin/tenants/:id/status — Activate / Deactivate / Block / Unblock / Archive
router.post(
  '/tenants/:id/status',
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const { status, reason } = statusUpdateSchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.tenant.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, 'Business account not found');

      const tenant = await tx.tenant.update({
        where: { id },
        data: {
          accountStatus: status,
          archivedAt: status === 'Archived' ? new Date() : null,
        },
      });

      // Immediately revoke active sessions when deactivated / blocked / archived
      await tx.user.updateMany({
        where: { tenantId: id },
        data:
          status === 'Active'
            ? { isActive: true, status: 'Active' }
            : { isActive: false, status, tokenVersion: { increment: 1 } },
      });

      await logAudit(tx, {
        tenantId: null,
        userId: req.user.id,
        action: `TENANT_STATUS_${status.toUpperCase()}`,
        entityType: 'tenant',
        entityId: id,
        details: { businessCode: tenant.businessCode, businessName: tenant.businessName, previousStatus: existing.accountStatus, newStatus: status, reason: reason || null },
        ipAddress: req.ip,
      });

      return tenant;
    });

    res.json({
      success: true,
      message: `Business account "${updated.businessName}" is now ${updated.accountStatus}.`,
      data: { id: updated.id, account_status: updated.accountStatus },
    });
  })
);

// POST /api/super-admin/tenants/:id/reset-password — Reset password & revoke old sessions
router.post(
  '/tenants/:id/reset-password',
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const data = resetPasswordSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(data.newPassword, 10);

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.tenant.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, 'Business account not found');

      await tx.tenant.update({ where: { id }, data: { passwordHash } });

      const adminUser = await tx.user.findFirst({
        where: { tenantId: id, role: 'admin' },
        orderBy: { createdAt: 'asc' },
      });
      if (adminUser) {
        await tx.user.update({
          where: { id: adminUser.id },
          data: { passwordHash, tokenVersion: { increment: 1 } },
        });
      }

      await logAudit(tx, {
        tenantId: null,
        userId: req.user.id,
        action: 'RESET_TENANT_PASSWORD',
        entityType: 'tenant',
        entityId: id,
        details: { businessCode: existing.businessCode, username: existing.username },
        ipAddress: req.ip,
      });

      return { businessCode: existing.businessCode, username: existing.username };
    });

    res.json({
      success: true,
      message: `Password reset for "${result.username}". All existing sessions for this account were revoked.`,
      data: result,
    });
  })
);

// DELETE /api/super-admin/tenants/:id — Archive by default, permanent delete only with ?permanent=true
router.delete(
  '/tenants/:id',
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const permanent = String(req.query.permanent || '').toLowerCase() === 'true';

    if (!permanent) {
      const archived = await prisma.$transaction(async (tx) => {
        const existing = await tx.tenant.findUnique({ where: { id } });
        if (!existing) throw new AppError(404, 'Business account not found');
        const t = await tx.tenant.update({
          where: { id },
          data: { accountStatus: 'Archived', archivedAt: new Date() },
        });
        await tx.user.updateMany({
          where: { tenantId: id },
          data: { isActive: false, status: 'Archived', tokenVersion: { increment: 1 } },
        });
        await logAudit(tx, {
          tenantId: null,
          userId: req.user.id,
          action: 'ARCHIVE_TENANT',
          entityType: 'tenant',
          entityId: id,
          details: { businessCode: existing.businessCode, businessName: existing.businessName },
          ipAddress: req.ip,
        });
        return t;
      });
      return res.json({
        success: true,
        message: `Business account "${archived.businessName}" archived. Data is preserved and can be reactivated anytime.`,
      });
    }

    const storageKeys = await prisma.$transaction(async (tx) => {
      const existing = await tx.tenant.findUnique({
        where: { id },
        include: { documents: { select: { storageKey: true } } },
      });
      if (!existing) throw new AppError(404, 'Business account not found');
      const keys = existing.documents.map((d) => d.storageKey);
      await tx.tenant.delete({ where: { id } });
      await logAudit(tx, {
        tenantId: null,
        userId: req.user.id,
        action: 'DELETE_TENANT_PERMANENT',
        entityType: 'tenant',
        entityId: id,
        details: { businessCode: existing.businessCode, businessName: existing.businessName, deletedDocs: keys.length },
        ipAddress: req.ip,
      });
      return keys;
    });

    for (const key of storageKeys) {
      removeEncryptedFile(key, id);
    }
    const tenantDir = path.join(STORAGE_ROOT, id);
    try {
      if (fs.existsSync(tenantDir)) fs.rmSync(tenantDir, { recursive: true, force: true });
    } catch {
      // ignore folder cleanup warning
    }

    res.json({ success: true, message: 'Business account and its data permanently deleted.' });
  })
);

// GET /api/super-admin/settings — Platform-wide configuration (fixed EMI bounce charge)
router.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    const settings = await getSystemSettings(prisma);
    res.json({ success: true, data: settings });
  })
);

// PUT /api/super-admin/settings — Update fixed EMI bounce charge (default ₹600)
const updateSettingsSchema = z.object({
  fixedBounceAmount: z.coerce.number().min(0, 'Fixed bounce amount cannot be negative').max(100000).optional(),
  supportPhone: z.string().trim().max(40).nullable().optional(),
  supportEmail: z.preprocess((v) => (v === '' ? null : v), z.string().trim().email('Invalid support email').max(160).nullable().optional()),
  supportWhatsapp: z.string().trim().max(40).nullable().optional(),
  supportHours: z.string().trim().max(120).nullable().optional(),
  supportAddress: z.string().trim().max(500).nullable().optional(),
  supportNote: z.string().trim().max(1000).nullable().optional(),
});

router.put(
  '/settings',
  asyncHandler(async (req, res) => {
    const data = updateSettingsSchema.parse(req.body);
    const updated = await prisma.$transaction(async (tx) => {
      const next = await updateSystemSettings(tx, {
        ...data,
        updatedById: req.user.id,
      });
      await logAudit(tx, {
        tenantId: null,
        userId: req.user.id,
        action: 'UPDATE_PLATFORM_SETTINGS',
        entityType: 'system_settings',
        entityId: 'default',
        details: data,
        ipAddress: req.ip,
      });
      return next;
    });
    res.json({
      success: true,
      message: 'Platform settings & Help/Support contact details saved successfully.',
      data: updated,
    });
  })
);

// GET /api/super-admin/audit-logs — Super Admin platform activity log
router.get(
  '/audit-logs',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
    const skip = (page - 1) * limit;

    const where = { tenantId: null };
    const [total, items] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: { user: { select: { name: true, username: true, email: true } } },
      }),
    ]);

    res.json({
      success: true,
      data: {
        items,
        pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
      },
    });
  })
);

module.exports = router;
