-- Allow bounce_interval_days = 0 for Fixed single-charge-per-installment policy
ALTER TABLE "emi_accounts" DROP CONSTRAINT IF EXISTS "chk_emi_accounts_bounce_rules";
ALTER TABLE "emi_accounts"
  ADD CONSTRAINT "chk_emi_accounts_bounce_rules" CHECK (
    "initial_bounce_amount" >= 0
    AND "additional_bounce_amount" >= 0
    AND "bounce_interval_days" >= 0
    AND "bounce_interval_days" <= 365
    AND ("maximum_bounce_amount" IS NULL OR "maximum_bounce_amount" >= 0)
  );
