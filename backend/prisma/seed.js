require('dotenv').config();
const bcrypt = require('bcryptjs');
const { prisma, DEFAULT_TENANT_ID, logAudit } = require('../src/db/prisma');
const {
  createEmiAccountWithInstallmentsTx,
  recordEmiPaymentTx,
  syncOverdueInstallments,
  nextCustomerCode,
  nextLoanId,
} = require('../src/services/emiService');
const { createBounceTx, recordBouncePaymentTx } = require('../src/services/bounceService');

function monthsAgoDate(monthsAgo, dayOfMonth) {
  const now = new Date();
  const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = Math.min(dayOfMonth, lastDay);
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), clamped)).toISOString().slice(0, 10);
}

function addDaysFromToday(daysOffset) {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + daysOffset);
  return dt.toISOString().slice(0, 10);
}

async function main() {
  // 1. Seed payment_methods
  const defaultMethods = [
    { name: 'Cash', code: 'CASH' },
    { name: 'UPI', code: 'UPI' },
    { name: 'Bank Transfer', code: 'BANK_TRANSFER' },
    { name: 'Card', code: 'CARD' },
    { name: 'Cheque', code: 'CHEQUE' },
    { name: 'Other', code: 'OTHER' },
  ];

  const methodMap = new Map();
  for (const pm of defaultMethods) {
    const row = await prisma.paymentMethod.upsert({
      where: { code: pm.code },
      update: { name: pm.name, isActive: true },
      create: { name: pm.name, code: pm.code, isActive: true },
    });
    methodMap.set(pm.name, row.id);
  }
  console.log(`[seed] Ensured ${methodMap.size} payment methods.`);

  // 2. Ensure Super Admin account (tenant_id = NULL)
  const superAdminUsername = (process.env.SEED_SUPER_ADMIN_USERNAME || 'superadmin').toLowerCase();
  const superAdminEmail = (process.env.SEED_SUPER_ADMIN_EMAIL || 'superadmin@fintrack.local').toLowerCase();
  const superAdminPassword = process.env.SEED_SUPER_ADMIN_PASSWORD || 'SuperAdmin@123456';

  let superAdmin = await prisma.user.findFirst({
    where: { OR: [{ role: 'super_admin' }, { email: superAdminEmail }, { username: superAdminUsername }] },
  });
  if (!superAdmin) {
    const passwordHash = await bcrypt.hash(superAdminPassword, 10);
    superAdmin = await prisma.user.create({
      data: {
        tenantId: null,
        name: 'Platform Super Admin',
        username: superAdminUsername,
        email: superAdminEmail,
        passwordHash,
        role: 'super_admin',
        status: 'Active',
        isActive: true,
      },
    });
    console.log(`[seed] Created Super Admin: ${superAdminUsername} (${superAdminEmail}) / ${superAdminPassword}`);
  } else {
    console.log(`[seed] Super Admin already exists: ${superAdmin.username || superAdmin.email}`);
  }

  // 3. Ensure Default Business Tenant & its admin user
  const adminEmail = (process.env.SEED_ADMIN_EMAIL || 'admin@emimanager.local').toLowerCase();
  const adminName = process.env.SEED_ADMIN_NAME || 'System Admin';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin@123456';
  const adminHash = await bcrypt.hash(adminPassword, 10);

  let defaultTenant = await prisma.tenant.findFirst({
    where: { OR: [{ id: DEFAULT_TENANT_ID }, { username: 'business001' }] },
  });
  if (!defaultTenant) {
    defaultTenant = await prisma.tenant.create({
      data: {
        id: DEFAULT_TENANT_ID,
        businessCode: 'BIZ-0001',
        businessName: 'FinTrack Default Business',
        ownerName: adminName,
        phone: '+91 98765 43210',
        email: adminEmail,
        address: '123 Finance Tower, MG Road, Bengaluru',
        username: 'business001',
        passwordHash: adminHash,
        accountStatus: 'Active',
        startDate: new Date(),
        expiryDate: new Date('2030-12-31T00:00:00.000Z'),
      },
    });
    console.log(`[seed] Created Default Business Tenant: BIZ-0001 (business001)`);
  }

  let admin = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!admin) {
    admin = await prisma.user.create({
      data: {
        tenantId: defaultTenant.id,
        name: adminName,
        username: 'business001',
        email: adminEmail,
        passwordHash: adminHash,
        role: 'admin',
        status: 'Active',
        isActive: true,
      },
    });
    console.log(`[seed] Created default business admin: business001 (${adminEmail}) / ${adminPassword}`);
  } else {
    console.log(`[seed] Default business admin already exists: ${admin.username || admin.email}`);
  }

  // 4. Seed realistic customers/devices/EMIs/bounces if Default Tenant is empty
  const existingCount = await prisma.customer.count({ where: { tenantId: defaultTenant.id } });
  if (existingCount > 0) {
    console.log(`[seed] Default tenant already has ${existingCount} customer(s) — skipping demo customer seed.`);
    await syncOverdueInstallments(prisma, defaultTenant.id);
    return;
  }

  const demoCustomers = [
    {
      fullName: 'Aarav Sharma',
      phone: '9876543210',
      alternatePhone: '9876500001',
      address: '42 Indiranagar 100ft Rd, Bengaluru',
      notes: 'Prompt payer, prefers UPI',
      device: { name: 'iPhone 15 Pro', company: 'Apple', imei: '353912104567891', price: 120000 },
      emi: { downPayment: 24000, monthlyEmi: 8000, durationMonths: 12, startDate: monthsAgoDate(5, 5), dueDay: 5 },
      payments: [
        { amount: 8000, date: monthsAgoDate(5, 5), method: 'UPI', ref: 'UPI-AS-001' },
        { amount: 8000, date: monthsAgoDate(4, 5), method: 'UPI', ref: 'UPI-AS-002' },
        { amount: 8000, date: monthsAgoDate(3, 6), method: 'UPI', ref: 'UPI-AS-003' },
        { amount: 8000, date: monthsAgoDate(2, 5), method: 'Bank Transfer', ref: 'NEFT-AS-004' },
        { amount: 8000, date: monthsAgoDate(1, 5), method: 'UPI', ref: 'UPI-AS-005' },
      ],
      bounces: [],
    },
    {
      fullName: 'Priya Nair',
      phone: '9845123456',
      alternatePhone: '9845100002',
      address: '18 MG Road, Kochi',
      notes: 'Auto-debit bounced due to salary delay',
      device: { name: 'Galaxy S24 Ultra', company: 'Samsung', imei: '358421098765432', price: 110000 },
      emi: { downPayment: 20000, monthlyEmi: 9000, durationMonths: 10, startDate: monthsAgoDate(4, 10), dueDay: 10 },
      payments: [
        { amount: 9000, date: monthsAgoDate(4, 10), method: 'Bank Transfer', ref: 'IMPS-PN-001' },
        { amount: 9000, date: monthsAgoDate(3, 14), method: 'Cash', ref: 'CASH-PN-002' },
        { amount: 4500, date: monthsAgoDate(1, 20), method: 'UPI', ref: 'UPI-PN-003-PART' },
      ],
      bounces: [
        { dueDate: monthsAgoDate(3, 10), bounceDate: monthsAgoDate(3, 11), bounceAmount: 500, penaltyAmount: 250, reason: 'Insufficient Funds', status: 'Pending', payAmount: 750, payDate: monthsAgoDate(3, 14), payMethod: 'Cash', payRef: 'BP-PN-001' },
        { dueDate: monthsAgoDate(2, 10), bounceDate: monthsAgoDate(2, 11), bounceAmount: 500, penaltyAmount: 350, reason: 'Insufficient Funds', status: 'Pending', payAmount: 0 },
        { dueDate: monthsAgoDate(1, 10), bounceDate: monthsAgoDate(1, 12), bounceAmount: 500, penaltyAmount: 400, reason: 'NACH Mandate Rejected', status: 'Pending', payAmount: 200, payDate: monthsAgoDate(1, 21), payMethod: 'UPI', payRef: 'BP-PN-002' },
      ],
    },
    {
      fullName: 'Rohan Verma',
      phone: '9820112233',
      alternatePhone: null,
      address: '7B Bandra West, Mumbai',
      notes: 'Business owner, prefers cheque / card',
      device: { name: 'OnePlus 12', company: 'OnePlus', imei: '864209051234567', price: 64000 },
      emi: { downPayment: 16000, monthlyEmi: 6000, durationMonths: 8, startDate: monthsAgoDate(3, 15), dueDay: 15 },
      payments: [
        { amount: 6000, date: monthsAgoDate(3, 15), method: 'Card', ref: 'CARD-RV-001' },
        { amount: 6000, date: monthsAgoDate(2, 15), method: 'Card', ref: 'CARD-RV-002' },
        { amount: 6000, date: monthsAgoDate(1, 16), method: 'Cheque', ref: 'CHQ-RV-003' },
      ],
      bounces: [
        { dueDate: monthsAgoDate(1, 15), bounceDate: monthsAgoDate(1, 17), bounceAmount: 400, penaltyAmount: 100, reason: 'Signature Mismatch', status: 'Waived', payAmount: 0 },
      ],
    },
    {
      fullName: 'Sneha Reddy',
      phone: '9700987654',
      alternatePhone: '9700900004',
      address: '205 Jubilee Hills, Hyderabad',
      notes: 'Upcoming due reminder needed',
      device: { name: 'Pixel 9 Pro', company: 'Google', imei: '356789012345601', price: 95000 },
      emi: { downPayment: 23000, monthlyEmi: 6000, durationMonths: 12, startDate: monthsAgoDate(2, Number(addDaysFromToday(3).slice(8, 10))), dueDay: Number(addDaysFromToday(3).slice(8, 10)) },
      payments: [
        { amount: 6000, date: monthsAgoDate(2, Number(addDaysFromToday(3).slice(8, 10))), method: 'UPI', ref: 'UPI-SR-001' },
        { amount: 6000, date: monthsAgoDate(1, Number(addDaysFromToday(3).slice(8, 10))), method: 'UPI', ref: 'UPI-SR-002' },
      ],
      bounces: [],
    },
    {
      fullName: 'Vikram Patel',
      phone: '9898114477',
      alternatePhone: '9898100005',
      address: '89 CG Road, Ahmedabad',
      notes: 'Repeat bounce alert — weekly follow up',
      device: { name: 'Xiaomi 14 Ultra', company: 'Xiaomi', imei: '869112233445566', price: 80000 },
      emi: { downPayment: 20000, monthlyEmi: 5000, durationMonths: 12, startDate: monthsAgoDate(4, 1), dueDay: 1 },
      payments: [{ amount: 5000, date: monthsAgoDate(4, 3), method: 'Cash', ref: 'CASH-VP-001' }],
      bounces: [
        { dueDate: monthsAgoDate(3, 1), bounceDate: monthsAgoDate(3, 3), bounceAmount: 450, penaltyAmount: 200, reason: 'Insufficient Funds', status: 'Pending', payAmount: 0 },
        { dueDate: monthsAgoDate(2, 1), bounceDate: monthsAgoDate(2, 2), bounceAmount: 450, penaltyAmount: 300, reason: 'Account Frozen', status: 'Pending', payAmount: 0 },
      ],
    },
    {
      fullName: 'Ananya Chatterjee',
      phone: '9830129876',
      alternatePhone: null,
      address: '15 Park Street, Kolkata',
      notes: 'Short-tenure plan fully paid on time',
      device: { name: 'Galaxy Z Flip 6', company: 'Samsung', imei: '351234567890012', price: 90000 },
      emi: { downPayment: 30000, monthlyEmi: 20000, durationMonths: 3, startDate: monthsAgoDate(3, 7), dueDay: 7 },
      payments: [
        { amount: 20000, date: monthsAgoDate(3, 7), method: 'Bank Transfer', ref: 'NEFT-AC-001' },
        { amount: 20000, date: monthsAgoDate(2, 7), method: 'UPI', ref: 'UPI-AC-002' },
        { amount: 20000, date: monthsAgoDate(1, 7), method: 'UPI', ref: 'UPI-AC-003' },
      ],
      bounces: [],
    },
    {
      fullName: 'Karthik Iyer',
      phone: '9444012345',
      alternatePhone: '9444000007',
      address: '12 Anna Nagar, Chennai',
      notes: 'Reminder due today',
      device: { name: 'MacBook Air M3', company: 'Apple', imei: '012345678901234', price: 114000 },
      emi: { downPayment: 24000, monthlyEmi: 7500, durationMonths: 12, startDate: monthsAgoDate(2, Number(addDaysFromToday(0).slice(8, 10))), dueDay: Number(addDaysFromToday(0).slice(8, 10)) },
      payments: [
        { amount: 7500, date: monthsAgoDate(2, Number(addDaysFromToday(0).slice(8, 10))), method: 'Bank Transfer', ref: 'IMPS-KI-001' },
        { amount: 7500, date: monthsAgoDate(1, Number(addDaysFromToday(0).slice(8, 10))), method: 'UPI', ref: 'UPI-KI-002' },
      ],
      bounces: [],
    },
    {
      fullName: 'Meera Kulkarni',
      phone: '9822334455',
      alternatePhone: null,
      address: '61 Baner Road, Pune',
      notes: 'One resolved bounce charge',
      device: { name: 'Vivo X100 Pro', company: 'Vivo', imei: '865432109876541', price: 78000 },
      emi: { downPayment: 18000, monthlyEmi: 6000, durationMonths: 10, startDate: monthsAgoDate(4, 18), dueDay: 18 },
      payments: [
        { amount: 6000, date: monthsAgoDate(4, 18), method: 'UPI', ref: 'UPI-MK-001' },
        { amount: 6000, date: monthsAgoDate(3, 18), method: 'UPI', ref: 'UPI-MK-002' },
        { amount: 6000, date: monthsAgoDate(2, 22), method: 'UPI', ref: 'UPI-MK-003' },
        { amount: 6000, date: monthsAgoDate(1, 18), method: 'Cash', ref: 'CASH-MK-004' },
      ],
      bounces: [
        { dueDate: monthsAgoDate(2, 18), bounceDate: monthsAgoDate(2, 19), bounceAmount: 350, penaltyAmount: 150, reason: 'Technical Clearing Delay', status: 'Pending', payAmount: 500, payDate: monthsAgoDate(2, 22), payMethod: 'UPI', payRef: 'BP-MK-001' },
      ],
    },
  ];

  await prisma.$transaction(async (tx) => {
    for (const item of demoCustomers) {
      const [code, loanId] = [await nextCustomerCode(tx), await nextLoanId(tx)];
      const customer = await tx.customer.create({
        data: {
          customerCode: code,
          loanId,
          fullName: item.fullName,
          phone: item.phone,
          alternatePhone: item.alternatePhone,
          address: item.address,
          notes: item.notes,
        },
      });

      const device = await tx.device.create({
        data: {
          customerId: customer.id,
          deviceName: item.device.name,
          imei: item.device.imei,
          devicePrice: item.device.price,
        },
      });

      const account = await createEmiAccountWithInstallmentsTx(tx, {
        customerId: customer.id,
        deviceId: device.id,
        devicePrice: item.device.price,
        downPayment: item.emi.downPayment,
        monthlyEmiAmount: item.emi.monthlyEmi,
        durationMonths: item.emi.durationMonths,
        startDate: item.emi.startDate,
        dueDay: item.emi.dueDay,
        notes: item.notes,
      });

      for (const p of item.payments) {
        await recordEmiPaymentTx(
          tx,
          {
            emiAccountId: account.id,
            amount: p.amount,
            paymentDate: p.date,
            paymentMethodId: methodMap.get(p.method) || null,
            transactionReference: p.ref,
            notes: 'Seed demo payment',
          },
          admin.id
        );
      }

      for (const b of item.bounces) {
        const bounce = await createBounceTx(tx, {
          emiAccountId: account.id,
          emiDueDate: b.dueDate,
          bounceDate: b.bounceDate,
          bounceAmount: b.bounceAmount,
          penaltyAmount: b.penaltyAmount,
          bounceReason: b.reason,
          status: b.status,
          notes: 'Seed demo bounce',
        });

        if (b.payAmount && b.payAmount > 0) {
          await recordBouncePaymentTx(
            tx,
            bounce.id,
            {
              amount: b.payAmount,
              paymentDate: b.payDate,
              paymentMethodId: methodMap.get(b.payMethod) || null,
              transactionReference: b.payRef,
              notes: 'Seed demo bounce recovery',
            },
            admin.id
          );
        }
      }
    }

    await logAudit(tx, {
      userId: admin.id,
      action: 'SEED_DATABASE',
      entityType: 'system',
      details: { customersSeeded: demoCustomers.length },
    });
  });

  await syncOverdueInstallments(prisma);
  console.log('[seed] Seeded all 10 PostgreSQL tables successfully.');
}

main()
  .catch((err) => {
    console.error('[seed] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
