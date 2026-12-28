const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { prisma, toDateStr } = require('../db/prisma');
const { AppError } = require('../utils/errors');
const { getTodayDateString } = require('../utils/emiMath');

function getTenantAccessError(tenant) {
  if (!tenant) {
    return new AppError(403, 'No business account is linked to this user.', { code: 'TENANT_MISSING' });
  }
  if (tenant.accountStatus === 'Archived') {
    return new AppError(403, 'This business account has been archived. Contact the Super Admin.', {
      code: 'TENANT_ARCHIVED',
    });
  }
  if (tenant.accountStatus === 'Blocked') {
    return new AppError(403, 'This business account has been blocked. Contact the Super Admin.', {
      code: 'TENANT_BLOCKED',
    });
  }
  if (tenant.accountStatus === 'Inactive') {
    return new AppError(403, 'This business account is currently inactive. Contact the Super Admin.', {
      code: 'TENANT_INACTIVE',
    });
  }
  const today = getTodayDateString();
  const expiryStr = toDateStr(tenant.expiryDate);
  if (expiryStr && expiryStr < today) {
    return new AppError(
      403,
      `Your business subscription expired on ${expiryStr}. Please contact the Super Admin to renew.`,
      { code: 'TENANT_EXPIRED', details: { expiryDate: expiryStr } }
    );
  }
  return null;
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      type: 'access',
      tv: user.tokenVersion || 0,
      role: user.role,
      tenantId: user.tenantId || null,
      email: user.email,
      username: user.username || null,
      name: user.name,
    },
    env.jwt.secret,
    { expiresIn: env.jwt.expiresIn }
  );
}

function signRefreshToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      type: 'refresh',
      tv: user.tokenVersion || 0,
      role: user.role,
    },
    env.jwt.refreshSecret,
    { expiresIn: env.jwt.refreshExpiresIn }
  );
}

async function authenticate(req, _res, next) {
  const authHeader = req.headers.authorization || '';
  let token = null;

  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (req.query && typeof req.query.token === 'string' && req.query.token.trim()) {
    token = req.query.token.trim();
  }

  if (!token) {
    return next(new AppError(401, 'Authentication required', { code: 'UNAUTHORIZED' }));
  }

  let payload;
  try {
    payload = jwt.verify(token, env.jwt.secret);
  } catch {
    return next(new AppError(401, 'Invalid or expired token', { code: 'INVALID_TOKEN' }));
  }

  if (payload.type && payload.type !== 'access') {
    return next(new AppError(401, 'Invalid token type', { code: 'INVALID_TOKEN' }));
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { tenant: true },
    });

    if (!user) {
      return next(new AppError(401, 'User account no longer exists', { code: 'INVALID_TOKEN' }));
    }
    if ((user.tokenVersion || 0) !== (payload.tv || 0)) {
      return next(new AppError(401, 'Session expired. Please sign in again.', { code: 'SESSION_REVOKED' }));
    }
    // Strict tenant enforcement FIRST so users get specific Inactive/Blocked/Archived/Expired codes
    if (user.role !== 'super_admin') {
      const tenantErr = getTenantAccessError(user.tenant);
      if (tenantErr) return next(tenantErr);
    }

    if (!user.isActive || user.status === 'Inactive' || user.status === 'Blocked') {
      return next(new AppError(403, 'Account is disabled. Contact an administrator.', { code: 'ACCOUNT_DISABLED' }));
    }

    req.user = {
      id: user.id,
      email: user.email,
      username: user.username,
      name: user.name,
      role: user.role,
      tenantId: user.role === 'super_admin' ? null : user.tenantId,
    };
    req.tenantId = req.user.tenantId;
    req.tenant =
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
        : null;

    return next();
  } catch (err) {
    return next(err);
  }
}

function requireTenant(req, _res, next) {
  if (!req.user) {
    return next(new AppError(401, 'Authentication required', { code: 'UNAUTHORIZED' }));
  }
  if (req.user.role === 'super_admin' || !req.tenantId) {
    return next(
      new AppError(403, 'This endpoint requires an authenticated business account.', {
        code: 'TENANT_CONTEXT_REQUIRED',
      })
    );
  }
  return next();
}

function requireSuperAdmin(req, _res, next) {
  if (!req.user) {
    return next(new AppError(401, 'Authentication required', { code: 'UNAUTHORIZED' }));
  }
  if (req.user.role !== 'super_admin') {
    return next(
      new AppError(403, 'Super Admin access required.', { code: 'SUPER_ADMIN_ONLY' })
    );
  }
  return next();
}

function authorizeRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return next(new AppError(403, 'Insufficient permissions for this action', { code: 'FORBIDDEN' }));
    }
    return next();
  };
}

module.exports = {
  authenticate,
  requireTenant,
  requireSuperAdmin,
  authorizeRoles,
  getTenantAccessError,
  signAccessToken,
  signRefreshToken,
};
