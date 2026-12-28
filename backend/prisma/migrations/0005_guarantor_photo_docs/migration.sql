-- Migration 0005_guarantor_photo_docs: Add GUARANTOR_PHOTO to DocumentType enum
-- Preserves all existing customers, loans, EMI histories, bounces, and documents.

ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'GUARANTOR_PHOTO';
