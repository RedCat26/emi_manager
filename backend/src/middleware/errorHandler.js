const { ZodError } = require('zod');

function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

function errorHandler(err, _req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: err.errors.map((e) => ({
        field: e.path.join('.'),
        message: e.message,
      })),
    });
  }

  // Prisma known request errors
  if (err && err.code === 'P2002') {
    const target = Array.isArray(err.meta?.target) ? err.meta.target.join(',') : String(err.meta?.target || '');
    const isImei = target.toLowerCase().includes('imei');
    const isLoanId = target.toLowerCase().includes('loan_id') || target.toLowerCase().includes('loanid');
    const isEmail = target.toLowerCase().includes('email');
    return res.status(409).json({
      success: false,
      message: isImei
        ? 'Duplicate IMEI registration is not allowed. A device with this IMEI is already registered.'
        : isLoanId
          ? 'Duplicate Loan ID is not allowed.'
          : isEmail
            ? 'An account with this email already exists.'
            : 'A record with this unique value already exists.',
      code: isImei ? 'DUPLICATE_IMEI' : isLoanId ? 'DUPLICATE_LOAN_ID' : 'DUPLICATE_ENTRY',
    });
  }

  if (err && err.code === 'P2003') {
    return res.status(400).json({
      success: false,
      message: 'Referenced record does not exist.',
      code: 'FOREIGN_KEY_ERROR',
    });
  }

  if (err && err.code === 'P2025') {
    return res.status(404).json({
      success: false,
      message: 'Requested record was not found.',
      code: 'NOT_FOUND',
    });
  }

  // Invalid UUID format passed to PostgreSQL
  if (err && (err.code === 'P2023' || String(err.message || '').includes('invalid input syntax for type uuid'))) {
    return res.status(400).json({
      success: false,
      message: 'Invalid ID format.',
      code: 'INVALID_ID',
    });
  }

  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({
      success: false,
      message: 'File exceeds the maximum allowed size of 10 MB.',
      code: 'FILE_TOO_LARGE',
    });
  }

  if (err && err.name === 'MulterError') {
    return res.status(400).json({
      success: false,
      message: err.message || 'Invalid file upload request.',
      code: 'UPLOAD_ERROR',
    });
  }

  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) {
    console.error('[server error]', err);
  }

  return res.status(statusCode).json({
    success: false,
    message: err.isOperational ? err.message : 'Internal server error',
    code: err.code || (statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'),
    ...(err.details ? { details: err.details } : {}),
  });
}

module.exports = { notFoundHandler, errorHandler };
