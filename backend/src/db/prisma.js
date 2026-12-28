const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

function toNumber(val) {
  if (val === null || val === undefined) return 0;
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

function toDateStr(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

async function logAudit(client, { userId = null, action, entityType, entityId = null, details = null, ipAddress = null }) {
  try {
    await client.auditLog.create({
      data: {
        userId: userId || null,
        action,
        entityType,
        entityId: entityId ? String(entityId) : null,
        details: details || undefined,
        ipAddress: ipAddress || null,
      },
    });
  } catch (err) {
    console.warn('[audit] Failed to write audit log:', err.message);
  }
}

module.exports = {
  prisma,
  toNumber,
  toDateStr,
  logAudit,
};
