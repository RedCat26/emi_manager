require('dotenv').config();

module.exports = {
  port: Number(process.env.PORT || 5000),
  nodeEnv: process.env.NODE_ENV || 'development',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  databaseUrl: process.env.DATABASE_URL || '',
  jwt: {
    secret: process.env.JWT_SECRET || 'dev_insecure_change_me_in_production_min_32_chars',
    refreshSecret:
      process.env.JWT_REFRESH_SECRET ||
      `${process.env.JWT_SECRET || 'dev_insecure_change_me_in_production_min_32_chars'}_refresh_key`,
    expiresIn: process.env.JWT_EXPIRES_IN || '2h',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },
  documents: {
    storageDir: process.env.DOCUMENTS_STORAGE_DIR || null,
    encryptionKey: process.env.DOCUMENT_ENCRYPTION_KEY || null,
    maxFileSizeBytes: Number(process.env.DOCUMENT_MAX_FILE_SIZE_BYTES || 10 * 1024 * 1024),
  },
  business: {
    name: process.env.BUSINESS_NAME || 'FinTrack EMI Management',
    phone: process.env.BUSINESS_PHONE || '+91-7003482511',
    address: process.env.BUSINESS_ADDRESS || '3rd Floor, Musafir Cafe Building, Ramkrishna Pally, Mondal Ganthi VIP Road, Kaikhali, Kolkata - 700052.',
    currencySymbol: process.env.CURRENCY_SYMBOL || 'INR',
    defaultCountryCode: process.env.DEFAULT_COUNTRY_CODE || '91',
  },
};
