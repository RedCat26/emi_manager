-- ============================================================================
-- Migration 0006: Multi-Tenant SaaS Architecture
-- Preserves 100% of existing business data inside Default Tenant BIZ-0001
-- ============================================================================

-- 1. Extend UserRole with super_admin & create TenantAccountStatus enum
DO $$ BEGIN
  ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'super_admin';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "TenantAccountStatus" AS ENUM ('Active', 'Inactive', 'Blocked', 'Archived');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 2. Create tenants table
CREATE TABLE IF NOT EXISTS "tenants" (
  "id" UUID NOT NULL,
  "business_code" VARCHAR(32) NOT NULL,
  "business_name" VARCHAR(180) NOT NULL,
  "owner_name" VARCHAR(150) NOT NULL,
  "phone" VARCHAR(30) NOT NULL,
  "email" VARCHAR(160),
  "address" TEXT,
  "username" VARCHAR(80) NOT NULL,
  "password_hash" VARCHAR(255) NOT NULL,
  "account_status" "TenantAccountStatus" NOT NULL DEFAULT 'Active',
  "start_date" DATE NOT NULL,
  "expiry_date" DATE NOT NULL,
  "notes" TEXT,
  "archived_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "tenants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tenants_expiry_after_start_chk" CHECK ("expiry_date" >= "start_date")
);

CREATE UNIQUE INDEX IF NOT EXISTS "tenants_business_code_key" ON "tenants"("business_code");
CREATE UNIQUE INDEX IF NOT EXISTS "tenants_username_key" ON "tenants"("username");
CREATE INDEX IF NOT EXISTS "tenants_account_status_idx" ON "tenants"("account_status");
CREATE INDEX IF NOT EXISTS "tenants_expiry_date_idx" ON "tenants"("expiry_date");
CREATE INDEX IF NOT EXISTS "tenants_business_name_idx" ON "tenants"("business_name");

-- 3. Insert Default Business Tenant preserving existing admin's password_hash
INSERT INTO "tenants" (
  "id", "business_code", "business_name", "owner_name", "phone", "email",
  "address", "username", "password_hash", "account_status", "start_date", "expiry_date", "notes"
)
VALUES (
  '00000000-0000-4000-8000-000000000001'::uuid,
  'BIZ-0001',
  'FinTrack Default Business',
  COALESCE((SELECT "name" FROM "users" WHERE "role" = 'admin' ORDER BY "created_at" ASC LIMIT 1), 'System Admin'),
  '+91 98765 43210',
  (SELECT "email" FROM "users" WHERE "role" = 'admin' ORDER BY "created_at" ASC LIMIT 1),
  'Primary Migrated Business Account',
  'business001',
  COALESCE(
    (SELECT "password_hash" FROM "users" WHERE "role" = 'admin' ORDER BY "created_at" ASC LIMIT 1),
    '$2a$10$CwTycUXWue0Thq9StjUM0uJ8uY2lG5W8yR1W9Q4c7x9Z6o2m4X5aK'
  ),
  'Active'::"TenantAccountStatus",
  CURRENT_DATE,
  DATE '2030-12-31',
  'Automatically created during multi-tenant migration to preserve existing records.'
)
ON CONFLICT ("id") DO NOTHING;

-- 4. Update users table with tenant_id, username, status, token_version
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "tenant_id" UUID,
  ADD COLUMN IF NOT EXISTS "username" VARCHAR(80),
  ADD COLUMN IF NOT EXISTS "status" VARCHAR(20) NOT NULL DEFAULT 'Active',
  ADD COLUMN IF NOT EXISTS "token_version" INTEGER NOT NULL DEFAULT 0;

-- Assign existing business users to Default Tenant
UPDATE "users"
SET "tenant_id" = '00000000-0000-4000-8000-000000000001'::uuid
WHERE "tenant_id" IS NULL AND "role"::text <> 'super_admin';

-- Give the primary existing admin login username 'business001' (email login also still works!)
UPDATE "users"
SET "username" = 'business001'
WHERE "id" = (SELECT "id" FROM "users" WHERE "role"::text = 'admin' ORDER BY "created_at" ASC LIMIT 1)
  AND "username" IS NULL;

-- Assign deterministic unique usernames for any additional pre-existing staff users
UPDATE "users"
SET "username" = LOWER(REGEXP_REPLACE(SPLIT_PART("email", '@', 1), '[^a-zA-Z0-9._-]+', '', 'g')) || '_' || SUBSTR("id"::text, 1, 6)
WHERE "username" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "users_username_key" ON "users"("username");
CREATE INDEX IF NOT EXISTS "users_tenant_id_idx" ON "users"("tenant_id");

DO $$ BEGIN
  ALTER TABLE "users"
    ADD CONSTRAINT "users_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 5. Add tenant_id to all business tables, backfill to Default Tenant, enforce NOT NULL & FKs
-- 5a. customers
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
UPDATE "customers" SET "tenant_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "tenant_id" IS NULL;
ALTER TABLE "customers" ALTER COLUMN "tenant_id" SET NOT NULL;

DROP INDEX IF EXISTS "customers_customer_code_key";
DROP INDEX IF EXISTS "customers_loan_id_key";
CREATE UNIQUE INDEX IF NOT EXISTS "customers_tenant_id_customer_code_key" ON "customers"("tenant_id", "customer_code");
CREATE UNIQUE INDEX IF NOT EXISTS "customers_tenant_id_loan_id_key" ON "customers"("tenant_id", "loan_id");
CREATE INDEX IF NOT EXISTS "customers_tenant_id_idx" ON "customers"("tenant_id");
CREATE INDEX IF NOT EXISTS "customers_tenant_id_full_name_idx" ON "customers"("tenant_id", "full_name");
CREATE INDEX IF NOT EXISTS "customers_tenant_id_phone_idx" ON "customers"("tenant_id", "phone");

DO $$ BEGIN
  ALTER TABLE "customers"
    ADD CONSTRAINT "customers_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 5b. devices
ALTER TABLE "devices" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
UPDATE "devices" d SET "tenant_id" = c."tenant_id" FROM "customers" c WHERE d."customer_id" = c."id" AND d."tenant_id" IS NULL;
UPDATE "devices" SET "tenant_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "tenant_id" IS NULL;
ALTER TABLE "devices" ALTER COLUMN "tenant_id" SET NOT NULL;

DROP INDEX IF EXISTS "devices_imei_key";
CREATE UNIQUE INDEX IF NOT EXISTS "devices_tenant_id_imei_key" ON "devices"("tenant_id", "imei");
CREATE INDEX IF NOT EXISTS "devices_tenant_id_idx" ON "devices"("tenant_id");
CREATE INDEX IF NOT EXISTS "devices_tenant_id_imei_idx" ON "devices"("tenant_id", "imei");

DO $$ BEGIN
  ALTER TABLE "devices"
    ADD CONSTRAINT "devices_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 5c. emi_accounts
ALTER TABLE "emi_accounts" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
UPDATE "emi_accounts" a SET "tenant_id" = c."tenant_id" FROM "customers" c WHERE a."customer_id" = c."id" AND a."tenant_id" IS NULL;
UPDATE "emi_accounts" SET "tenant_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "tenant_id" IS NULL;
ALTER TABLE "emi_accounts" ALTER COLUMN "tenant_id" SET NOT NULL;

DROP INDEX IF EXISTS "emi_accounts_account_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "emi_accounts_tenant_id_account_code_key" ON "emi_accounts"("tenant_id", "account_code");
CREATE INDEX IF NOT EXISTS "emi_accounts_tenant_id_idx" ON "emi_accounts"("tenant_id");
CREATE INDEX IF NOT EXISTS "emi_accounts_tenant_id_status_idx" ON "emi_accounts"("tenant_id", "status");

DO $$ BEGIN
  ALTER TABLE "emi_accounts"
    ADD CONSTRAINT "emi_accounts_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 5d. emi_installments
ALTER TABLE "emi_installments" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
UPDATE "emi_installments" i SET "tenant_id" = c."tenant_id" FROM "customers" c WHERE i."customer_id" = c."id" AND i."tenant_id" IS NULL;
UPDATE "emi_installments" SET "tenant_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "tenant_id" IS NULL;
ALTER TABLE "emi_installments" ALTER COLUMN "tenant_id" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "emi_installments_tenant_id_idx" ON "emi_installments"("tenant_id");
CREATE INDEX IF NOT EXISTS "emi_installments_tenant_id_payment_status_idx" ON "emi_installments"("tenant_id", "payment_status");
CREATE INDEX IF NOT EXISTS "emi_installments_tenant_id_payment_status_due_date_idx" ON "emi_installments"("tenant_id", "payment_status", "due_date");

DO $$ BEGIN
  ALTER TABLE "emi_installments"
    ADD CONSTRAINT "emi_installments_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 5e. emi_payments
ALTER TABLE "emi_payments" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
UPDATE "emi_payments" p SET "tenant_id" = c."tenant_id" FROM "customers" c WHERE p."customer_id" = c."id" AND p."tenant_id" IS NULL;
UPDATE "emi_payments" SET "tenant_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "tenant_id" IS NULL;
ALTER TABLE "emi_payments" ALTER COLUMN "tenant_id" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "emi_payments_tenant_id_idx" ON "emi_payments"("tenant_id");
CREATE INDEX IF NOT EXISTS "emi_payments_tenant_id_payment_date_idx" ON "emi_payments"("tenant_id", "payment_date");

DO $$ BEGIN
  ALTER TABLE "emi_payments"
    ADD CONSTRAINT "emi_payments_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 5f. emi_bounces
ALTER TABLE "emi_bounces" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
UPDATE "emi_bounces" b SET "tenant_id" = c."tenant_id" FROM "customers" c WHERE b."customer_id" = c."id" AND b."tenant_id" IS NULL;
UPDATE "emi_bounces" SET "tenant_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "tenant_id" IS NULL;
ALTER TABLE "emi_bounces" ALTER COLUMN "tenant_id" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "emi_bounces_tenant_id_idx" ON "emi_bounces"("tenant_id");
CREATE INDEX IF NOT EXISTS "emi_bounces_tenant_id_bounce_date_idx" ON "emi_bounces"("tenant_id", "bounce_date");
CREATE INDEX IF NOT EXISTS "emi_bounces_tenant_id_status_idx" ON "emi_bounces"("tenant_id", "status");

DO $$ BEGIN
  ALTER TABLE "emi_bounces"
    ADD CONSTRAINT "emi_bounces_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 5g. bounce_payments
ALTER TABLE "bounce_payments" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
UPDATE "bounce_payments" bp SET "tenant_id" = c."tenant_id" FROM "customers" c WHERE bp."customer_id" = c."id" AND bp."tenant_id" IS NULL;
UPDATE "bounce_payments" SET "tenant_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "tenant_id" IS NULL;
ALTER TABLE "bounce_payments" ALTER COLUMN "tenant_id" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "bounce_payments_tenant_id_idx" ON "bounce_payments"("tenant_id");
CREATE INDEX IF NOT EXISTS "bounce_payments_tenant_id_payment_date_idx" ON "bounce_payments"("tenant_id", "payment_date");

DO $$ BEGIN
  ALTER TABLE "bounce_payments"
    ADD CONSTRAINT "bounce_payments_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 5h. customer_documents
ALTER TABLE "customer_documents" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
UPDATE "customer_documents" cd SET "tenant_id" = c."tenant_id" FROM "customers" c WHERE cd."customer_id" = c."id" AND cd."tenant_id" IS NULL;
UPDATE "customer_documents" SET "tenant_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "tenant_id" IS NULL;
ALTER TABLE "customer_documents" ALTER COLUMN "tenant_id" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "customer_documents_tenant_id_idx" ON "customer_documents"("tenant_id");
CREATE INDEX IF NOT EXISTS "customer_documents_tenant_id_customer_id_document_type_idx" ON "customer_documents"("tenant_id", "customer_id", "document_type");

DO $$ BEGIN
  ALTER TABLE "customer_documents"
    ADD CONSTRAINT "customer_documents_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 5i. audit_logs (nullable tenant_id for Super Admin system-level audit entries)
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "tenant_id" UUID;
UPDATE "audit_logs" SET "tenant_id" = '00000000-0000-4000-8000-000000000001'::uuid WHERE "tenant_id" IS NULL;
CREATE INDEX IF NOT EXISTS "audit_logs_tenant_id_idx" ON "audit_logs"("tenant_id");

DO $$ BEGIN
  ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 6. PostgreSQL Row-Level Security (RLS) defense-in-depth on all 8 business tables
-- Note: Production non-superuser app roles MUST set app.current_tenant_id per transaction
-- (or app.bypass_rls = 'on' strictly inside Super Admin / cron jobs).
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'customers',
    'devices',
    'emi_accounts',
    'emi_installments',
    'emi_payments',
    'emi_bounces',
    'bounce_payments',
    'customer_documents'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I USING (current_setting(''app.bypass_rls'', true) = ''on'' OR tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid) WITH CHECK (current_setting(''app.bypass_rls'', true) = ''on'' OR tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid);',
      tbl
    );
  END LOOP;
END $$;
