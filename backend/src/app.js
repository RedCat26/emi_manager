const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const env = require('./config/env');
const { prisma } = require('./db/prisma');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const superAdminRoutes = require('./routes/superAdminRoutes');
const helpRoutes = require('./routes/helpRoutes');
const authRoutes = require('./routes/authRoutes');
const customerRoutes = require('./routes/customerRoutes');
const deviceRoutes = require('./routes/deviceRoutes');
const emiRoutes = require('./routes/emiRoutes');
const bounceRoutes = require('./routes/bounceRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const reportRoutes = require('./routes/reportRoutes');
const paymentMethodRoutes = require('./routes/paymentMethodRoutes');
const auditLogRoutes = require('./routes/auditLogRoutes');

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.clientUrl.split(',').map((s) => s.trim()),
    credentials: true,
    exposedHeaders: ['Content-Disposition'],
  })
);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
if (env.nodeEnv !== 'test') {
  app.use(morgan('dev'));
}

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ success: true, status: 'ok', database: 'postgresql-connected', multiTenant: true, timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({
      success: false,
      status: 'degraded',
      database: 'disconnected',
      message: err.message,
    });
  }
});

// Public Help, User Manual PDF & Support Contact Details
app.use('/api/help', helpRoutes);

// Dedicated Super Admin routes (isolated from business tenant routes)
app.use('/api/super-admin', superAdminRoutes);

// Auth routes (Business login, refresh, logout, me, tenant team users)
app.use('/api/auth', authRoutes);

// Business tenant-scoped routes (every route enforces authenticate + requireTenant)
app.use('/api/customers', customerRoutes);
app.use('/api/devices', deviceRoutes);
app.use('/api/emi', emiRoutes);
app.use('/api/bounces', bounceRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/payment-methods', paymentMethodRoutes);
app.use('/api/audit-logs', auditLogRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
