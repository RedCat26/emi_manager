-- Migration 0004_loan_id_guarantor:
-- 1. Add unique auto-generated loan_id to customers (backfilling existing rows cleanly)
-- 2. Add optional separate guarantor_* columns to customers
-- 3. Remove obsolete device company_name column (zero customer/EMI data lost)

ALTER TABLE "customers"
  ADD COLUMN IF NOT EXISTS "loan_id" VARCHAR(32),
  ADD COLUMN IF NOT EXISTS "guarantor_name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "guarantor_imei_number" VARCHAR(32),
  ADD COLUMN IF NOT EXISTS "guarantor_phone_number" VARCHAR(30),
  ADD COLUMN IF NOT EXISTS "guarantor_device_name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "guarantor_relationship" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "guarantor_relationship_other" VARCHAR(100);

-- Backfill unique loan_id for all existing customers without deleting any records
WITH numbered AS (
  SELECT
    "id",
    'EMI-' || EXTRACT(YEAR FROM "created_at")::int::text || '-' ||
      LPAD(ROW_NUMBER() OVER (PARTITION BY EXTRACT(YEAR FROM "created_at")::int ORDER BY "created_at" ASC, "id" ASC)::text, 4, '0') AS generated_loan_id
  FROM "customers"
  WHERE "loan_id" IS NULL
)
UPDATE "customers" c
SET "loan_id" = n.generated_loan_id
FROM numbered n
WHERE c."id" = n."id";

ALTER TABLE "customers"
  ALTER COLUMN "loan_id" SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "customers_loan_id_key" ON "customers"("loan_id");
CREATE INDEX IF NOT EXISTS "customers_guarantor_name_idx" ON "customers"("guarantor_name");
CREATE INDEX IF NOT EXISTS "customers_guarantor_phone_number_idx" ON "customers"("guarantor_phone_number");
CREATE INDEX IF NOT EXISTS "customers_guarantor_imei_number_idx" ON "customers"("guarantor_imei_number");

-- Remove Device Company Name completely
DROP INDEX IF EXISTS "devices_company_name_idx";
ALTER TABLE "devices" DROP COLUMN IF EXISTS "company_name";
