const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const { prisma, logAudit, toDateStr } = require('../db/prisma');
const env = require('../config/env');
const {
  authenticate,
  requireTenant,
  authorizeRoles,
  getTenantAccessError,
  signAccessToken,
  signRefreshToken,
} = require('../middleware/auth');
const { AppError, asyncHandler } = require('../utils/errors');

const router = express.Router();

// Business login accepts username OR email (via identifier, username, or email)
const loginSchema = z
  .object({
    identifier: z.string().trim().min(1).max(160).optional(),
    username: z.string().trim().min(1).max(160).optional(),
    email: z.string().trim().min(1).max(160).optional(),
    password: z.string().min(1, 'Password is required'),
  })
  .refine((d) => Boolean(d.identifier || d.username || d.email), {
    message: 'Username or email is required',
  });

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  username: z.string().trim().min(3).max(80).regex(/^[a-zA-Z0-9._-]+$/, 'Username may contain letters, numbers, dot, underscore, or hyphen').optional(),
  email: z.string().trim().email().max(160),
  password: z.string().min(6).max(128),
  role: z.enum(['admin', 'staff']).optional().default('staff'),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10, 'Refresh token is required'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6).max(128),
});

function serializeUser(user) {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email,
    role: user.role,
    tenantId: user.role === 'super_admin' ? null : user.tenantId,
    status: user.status || (user.isActive ? 'Active' : 'Inactive'),
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    tenant:
      user.role !== 'super_admin' && user.tenant
        ? {
            id: user.tenant.id,
            businessCode: user.tenant.businessCode,
            businessName: user.tenant.businessName,
            ownerName: user.tenant.ownerName,
            phone: user.tenant.phone,
            email: user.tenant.email,
            address: user.tenant.address,
            username: user.tenant.username,
            accountStatus: user.tenant.accountStatus,
            startDate: toDateStr(user.tenant.startDate),
            expiryDate: toDateStr(user.tenant.expiryDate),
          }
        : null,
  };
}

// POST /api/auth/login — Business Account login (username or email)
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const data = loginSchema.parse(req.body);
    const identifier = String(data.identifier || data.username || data.email || '').trim().toLowerCase();

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: identifier, mode: 'insensitive' } },
          { email: { equals: identifier, mode: 'insensitive' } },
        ],
      },
      include: { tenant: true },
    });

    if (!user) {
      throw new AppError(401, 'Invalid username/email or password', { code: 'INVALID_CREDENTIALS' });
    }

    // Separate Super Admin portal enforcement
    if (user.role === 'super_admin') {
      throw new AppError(403, 'Please sign in through the Super Admin portal (/super-admin/login).', {
        code: 'USE_SUPER_ADMIN_LOGIN',
      });
    }

    // Check business tenant status & expiry FIRST so owners get specific Inactive/Blocked/Expired messages
    const tenantErr = getTenantAccessError(user.tenant);
    if (tenantErr) throw tenantErr;

    if (!user.isActive || user.status === 'Inactive' || user.status === 'Blocked') {
      throw new AppError(403, 'Account is disabled. Contact your business administrator.', {
        code: 'ACCOUNT_DISABLED',
      });
    }

    const valid = await bcrypt.compare(data.password, user.passwordHash);
    if (!valid) {
      throw new AppError(401, 'Invalid username/email or password', { code: 'INVALID_CREDENTIALS' });
    }

    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await logAudit(prisma, {
      tenantId: user.tenantId,
      userId: user.id,
      action: 'LOGIN',
      entityType: 'user',
      entityId: user.id,
      details: { username: user.username, email: user.email },
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      data: {
        token: signAccessToken(user),
        refreshToken: signRefreshToken(user),
        user: serializeUser(user),
      },
    });
  })
);

// POST /api/auth/refresh — silently rotate access token after validating DB status & tokenVersion
router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const { refreshToken } = refreshSchema.parse(req.body);
    let payload;
    try {
      payload = jwt.verify(refreshToken, env.jwt.refreshSecret);
    } catch {
      throw new AppError(401, 'Refresh token expired or invalid. Please sign in again.', {
        code: 'INVALID_REFRESH_TOKEN',
      });
    }
    if (payload.type !== 'refresh') {
      throw new AppError(401, 'Invalid refresh token', { code: 'INVALID_REFRESH_TOKEN' });
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { tenant: true },
    });
    if (!user || !user.isActive || (user.tokenVersion || 0) !== (payload.tv || 0)) {
      throw new AppError(401, 'Session revoked. Please sign in again.', { code: 'SESSION_REVOKED' });
    }
    if (user.role !== 'super_admin') {
      const tenantErr = getTenantAccessError(user.tenant);
      if (tenantErr) throw tenantErr;
    }

    res.json({
      success: true,
      data: {
        token: signAccessToken(user),
        refreshToken: signRefreshToken(user),
        user: serializeUser(user),
      },
    });
  })
);

// POST /api/auth/register — Business Admin can add staff/admin strictly inside THEIR OWN tenant
router.post(
  '/register',
  authenticate,
  requireTenant,
  authorizeRoles('admin'),
  asyncHandler(async (req, res) => {
    const data = registerSchema.parse(req.body);
    const email = data.email.toLowerCase();
    const derivedUsername =
      data.username?.toLowerCase() ||
      `${email.split('@')[0].replace(/[^a-z0-9._-]/g, '')}_${Math.random().toString(36).slice(2, 6)}`;

    const passwordHash = await bcrypt.hash(data.password, 10);
    // CRITICAL: tenantId ALWAYS comes from verified req.tenantId, NEVER req.body!
    const user = await prisma.user.create({
      data: {
        tenantId: req.tenantId,
        name: data.name,
        username: derivedUsername,
        email,
        passwordHash,
        role: data.role,
        status: 'Active',
        isActive: true,
      },
      select: { id: true, name: true, username: true, email: true, role: true, tenantId: true, status: true },
    });

    await logAudit(prisma, {
      tenantId: req.tenantId,
      userId: req.user.id,
      action: 'CREATE_USER',
      entityType: 'user',
      entityId: user.id,
      details: { username: user.username, email: user.email, role: user.role },
      ipAddress: req.ip,
    });

    res.status(201).json({ success: true, message: 'Team user created successfully', data: user });
  })
);

router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    await logAudit(prisma, {
      tenantId: req.tenantId || null,
      userId: req.user.id,
      action: 'LOGOUT',
      entityType: 'user',
      entityId: req.user.id,
      ipAddress: req.ip,
    });
    res.json({ success: true, message: 'Logged out successfully' });
  })
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: { tenant: true },
    });
    if (!user) throw new AppError(404, 'User not found');
    res.json({ success: true, data: serializeUser(user) });
  })
);

// GET /api/auth/users — strictly scoped to logged-in tenant
router.get(
  '/users',
  authenticate,
  requireTenant,
  authorizeRoles('admin'),
  asyncHandler(async (req, res) => {
    const users = await prisma.user.findMany({
      where: { tenantId: req.tenantId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        role: true,
        status: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
    res.json({ success: true, data: users });
  })
);

router.post(
  '/change-password',
  authenticate,
  asyncHandler(async (req, res) => {
    const data = changePasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) throw new AppError(404, 'User not found');
    const valid = await bcrypt.compare(data.currentPassword, user.passwordHash);
    if (!valid) throw new AppError(400, 'Current password is incorrect');
    const passwordHash = await bcrypt.hash(data.newPassword, 10);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: req.user.id },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      });
      if (user.role === 'admin' && user.tenantId) {
        await tx.tenant.update({
          where: { id: user.tenantId },
          data: { passwordHash },
        });
      }
      await logAudit(tx, {
        tenantId: req.tenantId || null,
        userId: req.user.id,
        action: 'CHANGE_PASSWORD',
        entityType: 'user',
        entityId: req.user.id,
        ipAddress: req.ip,
      });
    });

    // Return refreshed tokens so the user stays signed in cleanly after changing password
    const updatedUser = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: { tenant: true },
    });

    res.json({
      success: true,
      message: 'Password updated successfully',
      data: {
        token: signAccessToken(updatedUser),
        refreshToken: signRefreshToken(updatedUser),
      },
    });
  })
);

module.exports = router;
