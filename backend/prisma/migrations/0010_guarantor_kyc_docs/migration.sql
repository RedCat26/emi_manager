-- Migration 0010: Add GUARANTOR_PAN and GUARANTOR_AADHAAR to DocumentType enum
-- Preserves all existing customer_documents records untouched.

DO $$ BEGIN
  ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'GUARANTOR_PAN';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'GUARANTOR_AADHAAR';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
