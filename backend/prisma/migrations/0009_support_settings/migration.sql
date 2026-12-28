-- Migration 0009: Add Super Admin configurable Help & Support contact details
-- Uses ASCII-safe strings for Windows WIN1252 PostgreSQL compatibility.

ALTER TABLE "system_settings"
  ADD COLUMN IF NOT EXISTS "support_phone" VARCHAR(40) DEFAULT '+91 98765 43210',
  ADD COLUMN IF NOT EXISTS "support_email" VARCHAR(160) DEFAULT 'support@fintrack.local',
  ADD COLUMN IF NOT EXISTS "support_whatsapp" VARCHAR(40) DEFAULT '+91 98765 43210',
  ADD COLUMN IF NOT EXISTS "support_hours" VARCHAR(120) DEFAULT 'Mon-Sat, 9:30 AM - 6:30 PM IST',
  ADD COLUMN IF NOT EXISTS "support_address" TEXT DEFAULT '123 Finance Tower, MG Road, Bengaluru',
  ADD COLUMN IF NOT EXISTS "support_note" TEXT DEFAULT 'For login issues, password resets, or subscription renewals, please contact our support team.';

UPDATE "system_settings"
SET
  "support_phone" = COALESCE("support_phone", '+91 98765 43210'),
  "support_email" = COALESCE("support_email", 'support@fintrack.local'),
  "support_whatsapp" = COALESCE("support_whatsapp", '+91 98765 43210'),
  "support_hours" = COALESCE("support_hours", 'Mon-Sat, 9:30 AM - 6:30 PM IST'),
  "support_address" = COALESCE("support_address", '123 Finance Tower, MG Road, Bengaluru'),
  "support_note" = COALESCE("support_note", 'For login issues, password resets, or subscription renewals, please contact our support team.')
WHERE "id" = 'default';
