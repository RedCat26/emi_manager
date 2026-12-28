const app = require('./app');
const env = require('./config/env');
const { prisma } = require('./db/prisma');
const { syncOverdueInstallments } = require('./services/emiService');
const { startBounceCron } = require('./jobs/bounceCron');

async function start() {
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
    console.log('[db] Connected to PostgreSQL via Prisma ORM');
    await syncOverdueInstallments(prisma);
    console.log('[emi] Overdue installment statuses synchronized');
    startBounceCron();
  } catch (err) {
    console.warn(`[db] Warning: PostgreSQL connection failed on startup: ${err.message}`);
    console.warn('[db] Configure DATABASE_URL in backend/.env and run `npm run db:migrate`.');
  }

  setInterval(() => {
    syncOverdueInstallments(prisma).catch(() => {});
  }, 60 * 60 * 1000).unref();

  app.listen(env.port, () => {
    console.log(`[server] EMI Management API listening on http://localhost:${env.port}`);
  });
}

start();
