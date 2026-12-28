const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

const DEFAULT_TENANT_ID = '00000000-0000-4000-8000-000000000001';

function toNumber(val) {
  if (val === null || val === undefined) return 0;
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

function toDateStr(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

/**
 * Runs a Prisma transaction with PostgreSQL RLS tenant context set via SET LOCAL.
 * Adds defense-in-depth alongside explicit Prisma WHERE tenantId filtering.
 */
async function withTenantContext(tenantId, fn) {
  if (!tenantId) throw new Error('tenantId is required for withTenantContext');
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${String(tenantId)}, true)`;
    return fn(tx);
  });
}

async function logAudit(
  client,
  { tenantId = null, userId = null, action, entityType, entityId = null, details = null, ipAddress = null }
) {
  try {
    await client.auditLog.create({
      data: {
        tenantId: tenantId || null,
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
  DEFAULT_TENANT_ID,
  toNumber,
  toDateStr,
  withTenantContext,
  logAudit,
};
