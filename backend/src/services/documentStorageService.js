const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const env = require('../config/env');
const { AppError } = require('../utils/errors');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

const STORAGE_ROOT = env.documents.storageDir
  ? path.resolve(env.documents.storageDir)
  : path.resolve(__dirname, '..', '..', 'private_uploads', 'customer_documents');

const ALLOWED_TYPES_BY_DOC = {
  PAN: new Set(['image/jpeg', 'image/png', 'application/pdf']),
  AADHAAR: new Set(['image/jpeg', 'image/png', 'application/pdf']),
  CUSTOMER_PHOTO: new Set(['image/jpeg', 'image/png', 'application/pdf']),
  GUARANTOR_PHOTO: new Set(['image/jpeg', 'image/png', 'application/pdf']),
  CHEQUE: new Set(['image/jpeg', 'image/png', 'application/pdf']),
  AGREEMENT: new Set(['application/pdf', 'image/jpeg', 'image/png']),
};

function getEncryptionKey() {
  const raw = env.documents.encryptionKey;
  if (raw && /^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  // Derive deterministic 256-bit key from configured secret / fallback dev secret
  return crypto.createHash('sha256').update(raw || env.jwt.secret).digest();
}

function ensureStorageDir() {
  if (!fs.existsSync(STORAGE_ROOT)) {
    fs.mkdirSync(STORAGE_ROOT, { recursive: true, mode: 0o700 });
  }
}

function sanitizeDisplayFileName(originalName) {
  const base = path.basename(String(originalName || 'document')).replace(/[^\w.\-() ]+/g, '_').trim();
  return base.slice(0, 200) || 'document';
}

function detectMimeFromMagicBytes(buffer) {
  if (!buffer || buffer.length < 4) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  // PDF: %PDF-
  if (buffer.slice(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  return null;
}

function validateUploadedFile({ file, documentType }) {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new AppError(400, 'Please select or capture a valid file to upload.', { code: 'FILE_REQUIRED' });
  }
  if (!ALLOWED_TYPES_BY_DOC[documentType]) {
    throw new AppError(400, `Unsupported document type: ${documentType}`, { code: 'INVALID_DOCUMENT_TYPE' });
  }
  if (file.size > env.documents.maxFileSizeBytes) {
    const maxMb = Math.round(env.documents.maxFileSizeBytes / (1024 * 1024));
    throw new AppError(400, `File exceeds maximum allowed size of ${maxMb} MB.`, { code: 'FILE_TOO_LARGE' });
  }

  const normalizedMime = file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype;
  const detectedMime = detectMimeFromMagicBytes(file.buffer);
  if (!detectedMime) {
    throw new AppError(400, 'Unsupported or corrupted file. Only valid JPG, JPEG, PNG, and PDF files are accepted.', {
      code: 'INVALID_FILE_SIGNATURE',
    });
  }

  const allowedSet = ALLOWED_TYPES_BY_DOC[documentType];
  if (!allowedSet.has(detectedMime) || !allowedSet.has(normalizedMime)) {
    throw new AppError(400, `${documentType} requires a valid JPG, JPEG, PNG, or PDF file.`, {
      code: 'INVALID_FILE_TYPE',
    });
  }

  return {
    mimeType: detectedMime,
    fileName: sanitizeDisplayFileName(file.originalname),
    fileSize: file.buffer.length,
  };
}

function resolveSafePath(storageKey) {
  const safeBase = path.basename(String(storageKey || ''));
  if (!safeBase || safeBase !== storageKey || !/^[a-f0-9-]+\.enc$/i.test(safeBase)) {
    throw new AppError(400, 'Invalid document storage key', { code: 'INVALID_STORAGE_KEY' });
  }
  const fullPath = path.resolve(STORAGE_ROOT, safeBase);
  if (!fullPath.startsWith(STORAGE_ROOT + path.sep)) {
    throw new AppError(400, 'Forbidden storage path', { code: 'INVALID_STORAGE_KEY' });
  }
  return fullPath;
}

/**
 * Encrypts buffer with AES-256-GCM and writes [IV (12B) | AuthTag (16B) | Ciphertext] to private disk.
 */
function saveEncryptedBuffer(buffer) {
  ensureStorageDir();
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, authTag, encrypted]);

  const storageKey = `${crypto.randomUUID()}.enc`;
  const targetPath = resolveSafePath(storageKey);
  fs.writeFileSync(targetPath, payload, { mode: 0o600 });

  return { storageKey, encryptionAlg: ALGORITHM };
}

/**
 * Reads and decrypts a stored AES-256-GCM document from private disk.
 */
function readDecryptedBuffer(storageKey) {
  const targetPath = resolveSafePath(storageKey);
  if (!fs.existsSync(targetPath)) {
    throw new AppError(404, 'Encrypted document file was not found in private storage.', {
      code: 'STORAGE_FILE_MISSING',
    });
  }
  const payload = fs.readFileSync(targetPath);
  if (payload.length <= IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new AppError(500, 'Stored document payload is corrupted.', { code: 'STORAGE_FILE_CORRUPTED' });
  }

  const iv = payload.subarray(0, IV_LENGTH);
  const authTag = payload.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const ciphertext = payload.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function removeEncryptedFile(storageKey) {
  try {
    const targetPath = resolveSafePath(storageKey);
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  } catch (err) {
    console.warn(`[documents] Failed to delete file ${storageKey}:`, err.message);
  }
}

module.exports = {
  STORAGE_ROOT,
  ALLOWED_TYPES_BY_DOC,
  validateUploadedFile,
  saveEncryptedBuffer,
  readDecryptedBuffer,
  removeEncryptedFile,
  detectMimeFromMagicBytes,
  sanitizeDisplayFileName,
};
