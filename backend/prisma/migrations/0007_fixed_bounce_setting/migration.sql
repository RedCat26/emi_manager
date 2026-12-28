-- ============================================================================
-- Migration 0007: Fixed EMI Bounce Charge Setting (default INR 600 per installment)
-- Preserves all existing historical emi_bounces records untouched.
-- ============================================================================

CREATE TABLE IF NOT EXISTS "system_settings" (
  "id" VARCHAR(40) NOT NULL DEFAULT 'default',
  "fixed_bounce_amount" NUMERIC(12, 2) NOT NULL DEFAULT 600.00,
  "updated_by" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "system_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "system_settings_fixed_bounce_non_negative_chk" CHECK ("fixed_bounce_amount" >= 0)
);

INSERT INTO "system_settings" ("id", "fixed_bounce_amount")
VALUES ('default', 600.00)
ON CONFLICT ("id") DO NOTHING;

-- Update column defaults on emi_accounts for new EMI accounts only
-- (Existing rows & historical bounce records are NOT modified!)
ALTER TABLE "emi_accounts"
  ALTER COLUMN "initial_bounce_amount" SET DEFAULT 600.00,
  ALTER COLUMN "additional_bounce_amount" SET DEFAULT 0.00,
  ALTER COLUMN "bounce_interval_days" SET DEFAULT 0,
  ALTER COLUMN "maximum_bounce_amount" SET DEFAULT 600.00;
