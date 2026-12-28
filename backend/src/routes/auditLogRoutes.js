const express = require('express');
const { prisma } = require('../db/prisma');
const { authenticate, requireTenant, authorizeRoles } = require('../middleware/auth');
const { asyncHandler } = require('../utils/errors');

const router = express.Router();
router.use(authenticate, requireTenant, authorizeRoles('admin'));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
    const skip = (page - 1) * limit;
    const entityType = String(req.query.entityType || '').trim();

    const where = {
      tenantId: req.tenantId,
      ...(entityType ? { entityType } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: { user: { select: { name: true, email: true } } },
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
