const express = require('express');
const { prisma } = require('../db/prisma');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../utils/errors');

const router = express.Router();
router.use(authenticate);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const methods = await prisma.paymentMethod.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
    res.json({ success: true, data: methods });
  })
);

module.exports = router;
