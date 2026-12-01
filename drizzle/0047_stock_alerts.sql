-- Stock alerts: out-of-stock + merchant-configurable low-stock reminders.
-- Safe to apply more than once on PostgreSQL 13.

-- Store-wide default threshold ("remind me when stock is at or below N").
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "low_stock_threshold" integer NOT NULL DEFAULT 5;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "low_stock_alerts" boolean NOT NULL DEFAULT true;

-- Per-product override (NULL = use the store default) and the last alert
-- state sent, so each product emails once per drop instead of on every sale.
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "low_stock_threshold" integer;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "stock_alert_state" varchar(8) NOT NULL DEFAULT 'ok';

DO $$ BEGIN
  ALTER TABLE "businesses" ADD CONSTRAINT "businesses_low_stock_threshold_range"
    CHECK ("low_stock_threshold" BETWEEN 0 AND 100000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "products" ADD CONSTRAINT "products_low_stock_threshold_range"
    CHECK ("low_stock_threshold" IS NULL OR "low_stock_threshold" BETWEEN 0 AND 100000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "products" ADD CONSTRAINT "products_stock_alert_state_valid"
    CHECK ("stock_alert_state" IN ('ok', 'low', 'out'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Products already at zero shouldn't all email at once on deploy.
UPDATE "products" SET "stock_alert_state" = 'out'
  WHERE "stock" IS NOT NULL AND "stock" <= 0 AND "stock_alert_state" = 'ok';
