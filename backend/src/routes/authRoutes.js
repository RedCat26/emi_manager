const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const { prisma, logAudit } = require('../db/prisma');
const env = require('../config/env');
const { authenticate, authorizeRoles } = require('../middleware/auth');
const { AppError, asyncHandler } = require('../utils/errors');

const router = express.Router();

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  password: z.string().min(6).max(128),
  role: z.enum(['admin', 'staff']).optional().default('staff'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6).max(128),
});

function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, name: user.name, role: user.role },
    env.jwt.secret,
    { expiresIn: env.jwt.expiresIn }
  );
}

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const data = loginSchema.parse(req.body);
    const email = data.email.toLowerCase();

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw new AppError(401, 'Invalid email or password', { code: 'INVALID_CREDENTIALS' });
    if (!user.isActive) {
      throw new AppError(403, 'Account is disabled. Contact an administrator.', { code: 'ACCOUNT_DISABLED' });
    }

    const valid = await bcrypt.compare(data.password, user.passwordHash);
    if (!valid) throw new AppError(401, 'Invalid email or password', { code: 'INVALID_CREDENTIALS' });

    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await logAudit(prisma, {
      userId: user.id,
      action: 'LOGIN',
      entityType: 'user',
      entityId: user.id,
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      data: {
        token: signToken(user),
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
      },
    });
  })
);

router.post(
  '/register',
  asyncHandler(async (req, res, next) => {
    const userCount = await prisma.user.count();

    if (userCount > 0) {
      return authenticate(req, res, (authErr) => {
        if (authErr) return next(authErr);
        return authorizeRoles('admin')(req, res, async (roleErr) => {
          if (roleErr) return next(roleErr);
          try {
            const data = registerSchema.parse(req.body);
            const email = data.email.toLowerCase();
            const passwordHash = await bcrypt.hash(data.password, 10);
            const user = await prisma.user.create({
              data: { name: data.name, email, passwordHash, role: data.role, isActive: true },
              select: { id: true, name: true, email: true, role: true },
            });
            await logAudit(prisma, {
              userId: req.user.id,
              action: 'CREATE_USER',
              entityType: 'user',
              entityId: user.id,
              details: { email: user.email, role: user.role },
              ipAddress: req.ip,
            });
            return res.status(201).json({ success: true, message: 'User created successfully', data: user });
          } catch (err) {
            return next(err);
          }
        });
      });
    }

    const data = registerSchema.parse(req.body);
    const email = data.email.toLowerCase();
    const passwordHash = await bcrypt.hash(data.password, 10);
    const user = await prisma.user.create({
      data: { name: data.name, email, passwordHash, role: 'admin', isActive: true },
      select: { id: true, name: true, email: true, role: true },
    });
    return res.status(201).json({
      success: true,
      message: 'Initial admin account created successfully',
      data: { token: signToken(user), user },
    });
  })
);

router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    await logAudit(prisma, {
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
      select: { id: true, name: true, email: true, role: true, isActive: true, lastLoginAt: true, createdAt: true },
    });
    if (!user) throw new AppError(404, 'User not found');
    res.json({ success: true, data: user });
  })
);

router.get(
  '/users',
  authenticate,
  authorizeRoles('admin'),
  asyncHandler(async (_req, res) => {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, email: true, role: true, isActive: true, lastLoginAt: true, createdAt: true },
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
    await prisma.user.update({ where: { id: req.user.id }, data: { passwordHash } });
    await logAudit(prisma, {
      userId: req.user.id,
      action: 'CHANGE_PASSWORD',
      entityType: 'user',
      entityId: req.user.id,
      ipAddress: req.ip,
    });
    res.json({ success: true, message: 'Password updated successfully' });
  })
);

module.exports = router;
