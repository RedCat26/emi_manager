const { prisma, toNumber } = require('../db/prisma');
const { roundCurrency } = require('../utils/emiMath');

const DEFAULT_FIXED_BOUNCE_AMOUNT = 600;
const SETTINGS_ID = 'default';

const DEFAULT_SUPPORT = {
  supportPhone: '+91-7003482511',
  supportEmail: 'sales@rtppl.in',
  supportWhatsapp: '+91-7003482511',
  supportHours: '24/7 Direct Hotline',
  supportAddress: '3rd Floor, Musafir Cafe Building, Ramkrishna Pally, Mondal Ganthi VIP Road, Kaikhali, Kolkata - 700052.',
  supportNote: 'For login issues, password resets, or subscription renewals, please contact our support team.',
};

function formatSettings(row) {
  if (!row) {
    return {
      fixedBounceAmount: DEFAULT_FIXED_BOUNCE_AMOUNT,
      ...DEFAULT_SUPPORT,
      updatedAt: null,
    };
  }
  return {
    fixedBounceAmount: roundCurrency(toNumber(row.fixedBounceAmount)),
    supportPhone: row.supportPhone ?? DEFAULT_SUPPORT.supportPhone,
    supportEmail: row.supportEmail ?? DEFAULT_SUPPORT.supportEmail,
    supportWhatsapp: row.supportWhatsapp ?? DEFAULT_SUPPORT.supportWhatsapp,
    supportHours: row.supportHours ?? DEFAULT_SUPPORT.supportHours,
    supportAddress: row.supportAddress ?? DEFAULT_SUPPORT.supportAddress,
    supportNote: row.supportNote ?? DEFAULT_SUPPORT.supportNote,
    updatedAt: row.updatedAt,
  };
}

async function getFixedBounceAmount(client = prisma) {
  try {
    const row = await client.systemSetting.findUnique({ where: { id: SETTINGS_ID } });
    if (!row) return DEFAULT_FIXED_BOUNCE_AMOUNT;
    return Math.max(0, roundCurrency(toNumber(row.fixedBounceAmount)));
  } catch {
    return DEFAULT_FIXED_BOUNCE_AMOUNT;
  }
}

async function getSystemSettings(client = prisma) {
  const row = await client.systemSetting.upsert({
    where: { id: SETTINGS_ID },
    update: {},
    create: {
      id: SETTINGS_ID,
      fixedBounceAmount: DEFAULT_FIXED_BOUNCE_AMOUNT,
      ...DEFAULT_SUPPORT,
    },
  });
  return formatSettings(row);
}

async function updateSystemSettings(tx, payload) {
  const data = { updatedById: payload.updatedById || null };
  if (payload.fixedBounceAmount !== undefined) {
    data.fixedBounceAmount = roundCurrency(payload.fixedBounceAmount);
  }
  for (const key of [
    'supportPhone',
    'supportEmail',
    'supportWhatsapp',
    'supportHours',
    'supportAddress',
    'supportNote',
  ]) {
    if (payload[key] !== undefined) {
      data[key] = payload[key] === '' ? null : String(payload[key]).trim();
    }
  }

  const row = await tx.systemSetting.upsert({
    where: { id: SETTINGS_ID },
    update: data,
    create: {
      id: SETTINGS_ID,
      fixedBounceAmount: data.fixedBounceAmount ?? DEFAULT_FIXED_BOUNCE_AMOUNT,
      ...DEFAULT_SUPPORT,
      ...data,
    },
  });
  return formatSettings(row);
}

module.exports = {
  DEFAULT_FIXED_BOUNCE_AMOUNT,
  DEFAULT_SUPPORT,
  getFixedBounceAmount,
  getSystemSettings,
  updateSystemSettings,
};
