-- ============================================================================
-- Migration 0001_init: EMI Management System (PostgreSQL)
-- 10 relational tables with UUID PKs, NUMERIC(12,2), DATE, TIMESTAMPTZ,
-- foreign keys, indexes for phone/IMEI, and financial CHECK constraints.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Enums
CREATE TYPE "UserRole" AS ENUM ('admin', 'staff');
CREATE TYPE "EmiAccountStatus" AS ENUM ('Active', 'Completed', 'Closed');
CREATE TYPE "InstallmentPaymentStatus" AS ENUM ('Paid', 'Partial', 'Pending', 'Overdue');
CREATE TYPE "BounceStatus" AS ENUM ('Pending', 'Paid', 'Waived');

-- 1. users
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(160) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'admin',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE INDEX "users_role_is_active_idx" ON "users"("role", "is_active");

-- 2. customers
CREATE TABLE "customers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "customer_code" VARCHAR(32) NOT NULL,
    "full_name" VARCHAR(150) NOT NULL,
    "phone" VARCHAR(30) NOT NULL,
    "alternate_phone" VARCHAR(30),
    "address" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "customers_customer_code_key" ON "customers"("customer_code");
CREATE INDEX "customers_full_name_idx" ON "customers"("full_name");
CREATE INDEX "customers_phone_idx" ON "customers"("phone");
CREATE INDEX "customers_alternate_phone_idx" ON "customers"("alternate_phone");
CREATE INDEX "customers_created_at_idx" ON "customers"("created_at");

-- 3. devices
CREATE TABLE "devices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "customer_id" UUID NOT NULL,
    "device_name" VARCHAR(150) NOT NULL,
    "company_name" VARCHAR(120) NOT NULL,
    "imei" VARCHAR(32) NOT NULL,
    "device_price" NUMERIC(12,2) NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "devices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_devices_price_positive" CHECK ("device_price" > 0),
    CONSTRAINT "devices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "devices_imei_key" ON "devices"("imei");
CREATE INDEX "devices_customer_id_idx" ON "devices"("customer_id");
CREATE INDEX "devices_imei_idx" ON "devices"("imei");
CREATE INDEX "devices_company_name_idx" ON "devices"("company_name");

-- 4. emi_accounts
CREATE TABLE "emi_accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "account_code" VARCHAR(32) NOT NULL,
    "customer_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "device_price" NUMERIC(12,2) NOT NULL,
    "down_payment" NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    "remaining_amount" NUMERIC(12,2) NOT NULL,
    "monthly_emi_amount" NUMERIC(12,2) NOT NULL,
    "total_emi_payable" NUMERIC(12,2) NOT NULL,
    "start_date" DATE NOT NULL,
    "duration_months" INTEGER NOT NULL,
    "due_day" INTEGER NOT NULL,
    "status" "EmiAccountStatus" NOT NULL DEFAULT 'Active',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "emi_accounts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_emi_accounts_price_positive" CHECK ("device_price" > 0),
    CONSTRAINT "chk_emi_accounts_down_valid" CHECK ("down_payment" >= 0 AND "down_payment" <= "device_price"),
    CONSTRAINT "chk_emi_accounts_remaining_nonneg" CHECK ("remaining_amount" >= 0),
    CONSTRAINT "chk_emi_accounts_monthly_positive" CHECK ("monthly_emi_amount" > 0),
    CONSTRAINT "chk_emi_accounts_payable_nonneg" CHECK ("total_emi_payable" >= 0),
    CONSTRAINT "chk_emi_accounts_duration_range" CHECK ("duration_months" BETWEEN 1 AND 120),
    CONSTRAINT "chk_emi_accounts_due_day_range" CHECK ("due_day" BETWEEN 1 AND 31),
    CONSTRAINT "emi_accounts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "emi_accounts_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "emi_accounts_account_code_key" ON "emi_accounts"("account_code");
CREATE INDEX "emi_accounts_customer_id_idx" ON "emi_accounts"("customer_id");
CREATE INDEX "emi_accounts_device_id_idx" ON "emi_accounts"("device_id");
CREATE INDEX "emi_accounts_status_idx" ON "emi_accounts"("status");
CREATE INDEX "emi_accounts_start_date_idx" ON "emi_accounts"("start_date");

-- 5. emi_installments
CREATE TABLE "emi_installments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "emi_account_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "installment_number" INTEGER NOT NULL,
    "emi_amount" NUMERIC(12,2) NOT NULL,
    "due_date" DATE NOT NULL,
    "paid_amount" NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    "payment_date" TIMESTAMPTZ(6),
    "payment_status" "InstallmentPaymentStatus" NOT NULL DEFAULT 'Pending',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "emi_installments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_installments_number_positive" CHECK ("installment_number" >= 1),
    CONSTRAINT "chk_installments_emi_positive" CHECK ("emi_amount" > 0),
    CONSTRAINT "chk_installments_paid_valid" CHECK ("paid_amount" >= 0 AND "paid_amount" <= "emi_amount" + 0.01),
    CONSTRAINT "emi_installments_emi_account_id_fkey" FOREIGN KEY ("emi_account_id") REFERENCES "emi_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "emi_installments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "emi_installments_emi_account_id_installment_number_key" ON "emi_installments"("emi_account_id", "installment_number");
CREATE INDEX "emi_installments_customer_id_idx" ON "emi_installments"("customer_id");
CREATE INDEX "emi_installments_due_date_idx" ON "emi_installments"("due_date");
CREATE INDEX "emi_installments_payment_status_idx" ON "emi_installments"("payment_status");
CREATE INDEX "emi_installments_payment_status_due_date_idx" ON "emi_installments"("payment_status", "due_date");

-- 6. payment_methods
CREATE TABLE "payment_methods" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(60) NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payment_methods_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "payment_methods_name_key" ON "payment_methods"("name");
CREATE UNIQUE INDEX "payment_methods_code_key" ON "payment_methods"("code");

-- 7. emi_payments
CREATE TABLE "emi_payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "emi_account_id" UUID NOT NULL,
    "installment_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "payment_method_id" UUID,
    "amount" NUMERIC(12,2) NOT NULL,
    "payment_date" TIMESTAMPTZ(6) NOT NULL,
    "transaction_reference" VARCHAR(120),
    "notes" TEXT,
    "recorded_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "emi_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_emi_payments_amount_positive" CHECK ("amount" > 0),
    CONSTRAINT "emi_payments_emi_account_id_fkey" FOREIGN KEY ("emi_account_id") REFERENCES "emi_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "emi_payments_installment_id_fkey" FOREIGN KEY ("installment_id") REFERENCES "emi_installments"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "emi_payments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "emi_payments_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "emi_payments_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "emi_payments_emi_account_id_idx" ON "emi_payments"("emi_account_id");
CREATE INDEX "emi_payments_installment_id_idx" ON "emi_payments"("installment_id");
CREATE INDEX "emi_payments_customer_id_idx" ON "emi_payments"("customer_id");
CREATE INDEX "emi_payments_payment_date_idx" ON "emi_payments"("payment_date");
CREATE INDEX "emi_payments_transaction_reference_idx" ON "emi_payments"("transaction_reference");

-- 8. emi_bounces
CREATE TABLE "emi_bounces" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "emi_account_id" UUID NOT NULL,
    "installment_id" UUID,
    "customer_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "emi_due_date" DATE NOT NULL,
    "bounce_date" DATE NOT NULL,
    "bounce_amount" NUMERIC(12,2) NOT NULL,
    "penalty_amount" NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    "total_bounce_amount" NUMERIC(12,2) NOT NULL,
    "paid_amount" NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    "waived_amount" NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    "bounce_reason" VARCHAR(255) NOT NULL,
    "status" "BounceStatus" NOT NULL DEFAULT 'Pending',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "emi_bounces_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_bounces_amount_positive" CHECK ("bounce_amount" > 0),
    CONSTRAINT "chk_bounces_penalty_nonneg" CHECK ("penalty_amount" >= 0),
    CONSTRAINT "chk_bounces_total_valid" CHECK ("total_bounce_amount" >= "bounce_amount" + "penalty_amount" - 0.01),
    CONSTRAINT "chk_bounces_paid_waived_nonneg" CHECK ("paid_amount" >= 0 AND "waived_amount" >= 0),
    CONSTRAINT "chk_bounces_settlement_valid" CHECK ("paid_amount" + "waived_amount" <= "total_bounce_amount" + 0.01),
    CONSTRAINT "emi_bounces_emi_account_id_fkey" FOREIGN KEY ("emi_account_id") REFERENCES "emi_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "emi_bounces_installment_id_fkey" FOREIGN KEY ("installment_id") REFERENCES "emi_installments"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "emi_bounces_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "emi_bounces_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "emi_bounces_customer_id_idx" ON "emi_bounces"("customer_id");
CREATE INDEX "emi_bounces_device_id_idx" ON "emi_bounces"("device_id");
CREATE INDEX "emi_bounces_emi_account_id_idx" ON "emi_bounces"("emi_account_id");
CREATE INDEX "emi_bounces_installment_id_idx" ON "emi_bounces"("installment_id");
CREATE INDEX "emi_bounces_bounce_date_idx" ON "emi_bounces"("bounce_date");
CREATE INDEX "emi_bounces_status_idx" ON "emi_bounces"("status");

-- 9. bounce_payments
CREATE TABLE "bounce_payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "bounce_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "payment_method_id" UUID,
    "amount" NUMERIC(12,2) NOT NULL,
    "payment_date" TIMESTAMPTZ(6) NOT NULL,
    "transaction_reference" VARCHAR(120),
    "notes" TEXT,
    "recorded_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bounce_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_bounce_payments_amount_positive" CHECK ("amount" > 0),
    CONSTRAINT "bounce_payments_bounce_id_fkey" FOREIGN KEY ("bounce_id") REFERENCES "emi_bounces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "bounce_payments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "bounce_payments_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "bounce_payments_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "bounce_payments_bounce_id_idx" ON "bounce_payments"("bounce_id");
CREATE INDEX "bounce_payments_customer_id_idx" ON "bounce_payments"("customer_id");
CREATE INDEX "bounce_payments_payment_date_idx" ON "bounce_payments"("payment_date");

-- 10. audit_logs
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID,
    "action" VARCHAR(80) NOT NULL,
    "entity_type" VARCHAR(60) NOT NULL,
    "entity_id" VARCHAR(64),
    "details" JSONB,
    "ip_address" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "audit_logs_user_id_idx" ON "audit_logs"("user_id");
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");
