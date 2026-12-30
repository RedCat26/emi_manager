const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const { prisma, logAudit } = require('../db/prisma');
const env = require('../config/env');
const { authenticate, requireTenant } = require('../middleware/auth');
const { AppError, asyncHandler } = require('../utils/errors');
const {
  validateUploadedFile,
  saveEncryptedBuffer,
  readDecryptedBuffer,
  removeEncryptedFile,
} = require('../services/documentStorageService');

const router = express.Router({ mergeParams: true });
router.use(authenticate, requireTenant);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.documents.maxFileSizeBytes,
    files: 1,
  },
});

const DOC_TYPES = [
  'PAN',
  'AADHAAR',
  'CUSTOMER_PHOTO',
  'GUARANTOR_PHOTO',
  'GUARANTOR_PAN',
  'GUARANTOR_AADHAAR',
  'CHEQUE',
  'AGREEMENT',
];

const uploadBodySchema = z.object({
  documentType: z.enum(DOC_TYPES),
  documentLabel: z.string().trim().max(60).optional().nullable(),
});

const replaceBodySchema = z.object({
  documentType: z.enum(DOC_TYPES).optional(),
  documentLabel: z.string().trim().max(60).optional().nullable(),
});

function serializeDoc(doc) {
  return {
    id: doc.id,
    customer_id: doc.customerId,
    document_type: doc.documentType,
    document_label: doc.documentLabel,
    file_name: doc.fileName,
    mime_type: doc.mimeType,
    file_size: doc.fileSize,
    encryption_alg: doc.encryptionAlg,
    uploaded_by_name: doc.uploadedBy?.name || null,
    uploaded_at: doc.uploadedAt,
    updated_at: doc.updatedAt,
  };
}

// GET /api/customers/:customerId/documents
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { customerId } = req.params;
    const customer = await prisma.customer.findFirst({
      where: { id: customerId, tenantId: req.tenantId },
      select: { id: true },
    });
    if (!customer) throw new AppError(404, 'Customer not found');

    const docs = await prisma.customerDocument.findMany({
      where: { customerId, tenantId: req.tenantId },
      include: { uploadedBy: { select: { name: true } } },
      orderBy: [{ documentType: 'asc' }, { uploadedAt: 'desc' }],
    });

    res.json({
      success: true,
      data: docs.map(serializeDoc),
    });
  })
);

// POST /api/customers/:customerId/documents
router.post(
  '/',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const { customerId } = req.params;
    const customer = await prisma.customer.findFirst({
      where: { id: customerId, tenantId: req.tenantId },
      select: { id: true, customerCode: true },
    });
    if (!customer) throw new AppError(404, 'Customer not found');

    const parsed = uploadBodySchema.parse({
      documentType: req.body.documentType || req.body.document_type,
      documentLabel: req.body.documentLabel || req.body.document_label || null,
    });

    const validated = validateUploadedFile({ file: req.file, documentType: parsed.documentType });
    const { storageKey, encryptionAlg } = saveEncryptedBuffer(req.file.buffer, req.tenantId);

    let created;
    try {
      created = await prisma.$transaction(async (tx) => {
        const doc = await tx.customerDocument.create({
          data: {
            tenantId: req.tenantId,
            customerId,
            documentType: parsed.documentType,
            documentLabel: parsed.documentLabel || null,
            fileName: validated.fileName,
            storageKey,
            mimeType: validated.mimeType,
            fileSize: validated.fileSize,
            encryptionAlg,
            uploadedById: req.user.id,
          },
          include: { uploadedBy: { select: { name: true } } },
        });

        await logAudit(tx, {
          tenantId: req.tenantId,
          userId: req.user.id,
          action: 'UPLOAD_DOCUMENT',
          entityType: 'customer_document',
          entityId: doc.id,
          details: {
            customerId,
            customerCode: customer.customerCode,
            documentType: parsed.documentType,
            documentLabel: parsed.documentLabel || null,
            fileName: validated.fileName,
            fileSize: validated.fileSize,
          },
          ipAddress: req.ip,
        });

        return doc;
      });
    } catch (err) {
      removeEncryptedFile(storageKey, req.tenantId);
      throw err;
    }

    res.status(201).json({
      success: true,
      message: 'Document encrypted and uploaded successfully',
      data: serializeDoc(created),
    });
  })
);

// GET /api/customers/:customerId/documents/:documentId/file (authenticated decrypted stream)
router.get(
  '/:documentId/file',
  asyncHandler(async (req, res) => {
    const { customerId, documentId } = req.params;
    const download = String(req.query.download || '') === '1' || String(req.query.download || '').toLowerCase() === 'true';

    const doc = await prisma.customerDocument.findFirst({
      where: { id: documentId, customerId, tenantId: req.tenantId },
    });
    if (!doc) throw new AppError(404, 'Document not found for this customer');

    const decrypted = readDecryptedBuffer(doc.storageKey, req.tenantId);

    if (download) {
      await logAudit(prisma, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'DOWNLOAD_DOCUMENT',
        entityType: 'customer_document',
        entityId: doc.id,
        details: { customerId, documentType: doc.documentType, fileName: doc.fileName },
        ipAddress: req.ip,
      });
    }

    const safeFileName = doc.fileName.replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Length', decrypted.length);
    res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${safeFileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.send(decrypted);
  })
);

// PUT /api/customers/:customerId/documents/:documentId (replace file and/or label)
router.put(
  '/:documentId',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const { customerId, documentId } = req.params;
    const existing = await prisma.customerDocument.findFirst({
      where: { id: documentId, customerId, tenantId: req.tenantId },
    });
    if (!existing) throw new AppError(404, 'Document not found for this customer');

    const parsed = replaceBodySchema.parse({
      documentType: req.body.documentType || req.body.document_type || undefined,
      documentLabel:
        req.body.documentLabel !== undefined
          ? req.body.documentLabel || null
          : req.body.document_label !== undefined
            ? req.body.document_label || null
            : undefined,
    });

    const nextDocType = parsed.documentType || existing.documentType;
    let newStorage = null;
    let validated = null;

    if (req.file) {
      validated = validateUploadedFile({ file: req.file, documentType: nextDocType });
      newStorage = saveEncryptedBuffer(req.file.buffer, req.tenantId);
    }

    let updated;
    try {
      updated = await prisma.$transaction(async (tx) => {
        const doc = await tx.customerDocument.update({
          where: { id: existing.id },
          data: {
            documentType: nextDocType,
            ...(parsed.documentLabel !== undefined ? { documentLabel: parsed.documentLabel } : {}),
            ...(newStorage && validated
              ? {
                  storageKey: newStorage.storageKey,
                  encryptionAlg: newStorage.encryptionAlg,
                  fileName: validated.fileName,
                  mimeType: validated.mimeType,
                  fileSize: validated.fileSize,
                  uploadedById: req.user.id,
                }
              : {}),
          },
          include: { uploadedBy: { select: { name: true } } },
        });

        await logAudit(tx, {
          tenantId: req.tenantId,
          userId: req.user.id,
          action: 'REPLACE_DOCUMENT',
          entityType: 'customer_document',
          entityId: doc.id,
          details: {
            customerId,
            documentType: nextDocType,
            replacedFile: Boolean(newStorage),
            fileName: doc.fileName,
          },
          ipAddress: req.ip,
        });

        return doc;
      });
    } catch (err) {
      if (newStorage) removeEncryptedFile(newStorage.storageKey, req.tenantId);
      throw err;
    }

    if (newStorage) {
      removeEncryptedFile(existing.storageKey, req.tenantId);
    }

    res.json({
      success: true,
      message: 'Document updated successfully',
      data: serializeDoc(updated),
    });
  })
);

// DELETE /api/customers/:customerId/documents/:documentId
router.delete(
  '/:documentId',
  asyncHandler(async (req, res) => {
    const { customerId, documentId } = req.params;
    const existing = await prisma.customerDocument.findFirst({
      where: { id: documentId, customerId, tenantId: req.tenantId },
    });
    if (!existing) throw new AppError(404, 'Document not found for this customer');

    await prisma.$transaction(async (tx) => {
      await tx.customerDocument.delete({ where: { id: existing.id } });
      await logAudit(tx, {
        tenantId: req.tenantId,
        userId: req.user.id,
        action: 'DELETE_DOCUMENT',
        entityType: 'customer_document',
        entityId: existing.id,
        details: { customerId, documentType: existing.documentType, fileName: existing.fileName },
        ipAddress: req.ip,
      });
    });

    removeEncryptedFile(existing.storageKey, req.tenantId);

    res.json({
      success: true,
      message: 'Document deleted securely',
    });
  })
);

module.exports = router;
