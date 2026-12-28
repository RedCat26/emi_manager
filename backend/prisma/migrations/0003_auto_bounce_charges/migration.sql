-- Migration 0003_auto_bounce_charges: Per-account bounce rules & automatic recurring overdue bounce tracking

-- Add Reversed status for admin bounce charge reversal
ALTER TYPE "BounceStatus" ADD VALUE IF NOT EXISTS 'Reversed';

-- Extend emi_accounts with configurable automatic bounce charge rules
ALTER TABLE "emi_accounts"
  ADD COLUMN IF NOT EXISTS "initial_bounce_amount" NUMERIC(12,2) NOT NULL DEFAULT 100.00,
  ADD COLUMN IF NOT EXISTS "additional_bounce_amount" NUMERIC(12,2) NOT NULL DEFAULT 100.00,
  ADD COLUMN IF NOT EXISTS "bounce_interval_days" INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS "maximum_bounce_amount" NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS "partial_payment_policy" VARCHAR(30) NOT NULL DEFAULT 'CHARGE_IF_UNPAID';

ALTER TABLE "emi_accounts"
  DROP CONSTRAINT IF EXISTS "chk_emi_accounts_bounce_rules";

ALTER TABLE "emi_accounts"
  ADD CONSTRAINT "chk_emi_accounts_bounce_rules"
  CHECK (
    "initial_bounce_amount" >= 0
    AND "additional_bounce_amount" >= 0
    AND "bounce_interval_days" BETWEEN 1 AND 365
    AND ("maximum_bounce_amount" IS NULL OR "maximum_bounce_amount" >= 0)
  );

-- Extend emi_bounces with overdue days, charge period, carry-forward previous/new amounts, and reversal audit
ALTER TABLE "emi_bounces"
  ADD COLUMN IF NOT EXISTS "overdue_days" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "charge_period" INTEGER,
  ADD COLUMN IF NOT EXISTS "previous_bounce_amount" NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "new_bounce_amount" NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "is_auto_generated" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "reversed_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "reversed_reason" TEXT;

-- Backfill existing manual bounce rows so new_bounce_amount matches bounce_amount
UPDATE "emi_bounces"
SET "new_bounce_amount" = "bounce_amount"
WHERE "new_bounce_amount" = 0 AND "bounce_amount" > 0;

-- Partial unique index guarantees idempotency: never add the same auto charge period twice for an installment
CREATE UNIQUE INDEX IF NOT EXISTS "emi_bounces_installment_charge_period_key"
  ON "emi_bounces"("installment_id", "charge_period")
  WHERE "installment_id" IS NOT NULL AND "charge_period" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "emi_bounces_is_auto_generated_idx"
  ON "emi_bounces"("is_auto_generated");

CREATE INDEX IF NOT EXISTS "emi_bounces_installment_id_charge_period_idx"
  ON "emi_bounces"("installment_id", "charge_period");
