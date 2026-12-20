-- Migration 0032: Loyalty Immutable Point Ledger, Earning Rules, Tiers, Redemptions, Expiration & POS/SYSPRO Sync
-- Strictly additive & backward-compatible.

-- 1. Upgrade contacts with lifetime points, total spend, birthday, external POS member ID & tier audit timestamp
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS loyalty_lifetime_points INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS loyalty_total_spend BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS birth_date DATE,
  ADD COLUMN IF NOT EXISTS external_member_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS loyalty_tier_updated_at TIMESTAMPTZ;

UPDATE contacts
SET loyalty_lifetime_points = GREATEST(loyalty_lifetime_points, GREATEST(loyalty_points, 0))
WHERE loyalty_points > 0
  AND loyalty_lifetime_points < loyalty_points;

-- 2. Upgrade loyalty_transactions into an append-only Point Ledger with FIFO expiry tracking & idempotency
ALTER TABLE loyalty_transactions
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(160),
  ADD COLUMN IF NOT EXISTS balance_after INTEGER,
  ADD COLUMN IF NOT EXISTS remaining_points INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expiry_warned_7d_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expiry_warned_3d_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS source VARCHAR(32) NOT NULL DEFAULT 'crm',
  ADD COLUMN IF NOT EXISTS external_reference VARCHAR(120),
  ADD COLUMN IF NOT EXISTS actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Only backfill remaining_points for legacy positive entries that explicitly have expires_at
UPDATE loyalty_transactions
SET remaining_points = points_delta
WHERE points_delta > 0
  AND remaining_points = 0
  AND expired_at IS NULL
  AND balance_after IS NULL
  AND expires_at IS NOT NULL;

-- Immutability guard: financial ledger columns cannot be mutated after insert; only FIFO/notification tracking columns may update
CREATE OR REPLACE FUNCTION prevent_loyalty_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.contact_id IS DISTINCT FROM OLD.contact_id
     OR NEW.points_delta IS DISTINCT FROM OLD.points_delta
     OR NEW.tx_type IS DISTINCT FROM OLD.tx_type
     OR NEW.reference_id IS DISTINCT FROM OLD.reference_id
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.balance_after IS DISTINCT FROM OLD.balance_after
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'Loyalty ledger entries are immutable; create a compensating transaction instead.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_loyalty_transactions_immutable ON loyalty_transactions;
CREATE TRIGGER trg_loyalty_transactions_immutable
  BEFORE UPDATE ON loyalty_transactions
  FOR EACH ROW
  EXECUTE FUNCTION prevent_loyalty_ledger_mutation();

-- 3. Upgrade loyalty_rewards with type, discount config, minimum tier, per-contact limit & Commerce voucher linkage
ALTER TABLE loyalty_rewards
  ADD COLUMN IF NOT EXISTS reward_type VARCHAR(32) NOT NULL DEFAULT 'voucher_discount',
  ADD COLUMN IF NOT EXISTS discount_type VARCHAR(16),
  ADD COLUMN IF NOT EXISTS discount_value BIGINT,
  ADD COLUMN IF NOT EXISTS min_order_amount BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS min_tier VARCHAR(32) NOT NULL DEFAULT 'Silver',
  ADD COLUMN IF NOT EXISTS max_per_contact INTEGER,
  ADD COLUMN IF NOT EXISTS valid_days INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES commerce_products(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS auto_generate_voucher BOOLEAN NOT NULL DEFAULT TRUE;

-- 4. Loyalty Program Config per Tenant (earning rules, tiers, expiration, WA notifications, SYSPRO ERP & POS webhook sync)
CREATE TABLE IF NOT EXISTS loyalty_program_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  currency_per_point INTEGER NOT NULL DEFAULT 10000,
  points_per_unit INTEGER NOT NULL DEFAULT 1,
  min_order_amount_for_points BIGINT NOT NULL DEFAULT 0,
  signup_bonus_points INTEGER NOT NULL DEFAULT 0,
  birthday_bonus_points INTEGER NOT NULL DEFAULT 0,
  interaction_bonus_points INTEGER NOT NULL DEFAULT 0,
  point_expiry_days INTEGER DEFAULT 365,
  tier_evaluation_mode VARCHAR(24) NOT NULL DEFAULT 'lifetime_points',
  tiers JSONB NOT NULL DEFAULT '[{"code":"Silver","label":"Silver","minThreshold":0,"multiplier":1},{"code":"Gold","label":"Gold","minThreshold":500,"multiplier":1.25},{"code":"Platinum","label":"Platinum","minThreshold":2000,"multiplier":1.5}]'::jsonb,
  notify_on_earn BOOLEAN NOT NULL DEFAULT TRUE,
  notify_on_tier_up BOOLEAN NOT NULL DEFAULT TRUE,
  notify_on_redeem BOOLEAN NOT NULL DEFAULT TRUE,
  notify_expiry_warning_days JSONB NOT NULL DEFAULT '[7,3]'::jsonb,
  notify_daily_limit_per_contact INTEGER NOT NULL DEFAULT 3,
  erp_auto_sync_sales_orders BOOLEAN NOT NULL DEFAULT FALSE,
  erp_sync_interval_minutes INTEGER NOT NULL DEFAULT 60,
  erp_sync_lookback_days INTEGER NOT NULL DEFAULT 7,
  erp_last_sync_at TIMESTAMPTZ,
  erp_last_sync_summary JSONB,
  external_webhook_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  external_webhook_url TEXT,
  encrypted_webhook_secret TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE loyalty_program_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_program_configs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON loyalty_program_configs;
CREATE POLICY tenant_isolation_policy ON loyalty_program_configs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 5. Loyalty Redemptions table (tracks issued vouchers, fulfillment & per-contact limits)
CREATE TABLE IF NOT EXISTS loyalty_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  reward_id UUID REFERENCES loyalty_rewards(id) ON DELETE SET NULL,
  transaction_id UUID REFERENCES loyalty_transactions(id) ON DELETE SET NULL,
  idempotency_key VARCHAR(160),
  points_spent INTEGER NOT NULL,
  reward_title VARCHAR(150) NOT NULL,
  reward_type VARCHAR(32) NOT NULL DEFAULT 'voucher_discount',
  voucher_code VARCHAR(80),
  commerce_voucher_id UUID REFERENCES commerce_vouchers(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'issued',
  source VARCHAR(32) NOT NULL DEFAULT 'crm',
  expires_at TIMESTAMPTZ,
  fulfilled_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE loyalty_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_redemptions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON loyalty_redemptions;
CREATE POLICY tenant_isolation_policy ON loyalty_redemptions
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 6. Loyalty Sync Logs (audit inbound/outbound sync with POS & SYSPRO ERP)
CREATE TABLE IF NOT EXISTS loyalty_sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  direction VARCHAR(16) NOT NULL,
  system_type VARCHAR(32) NOT NULL,
  event_type VARCHAR(48) NOT NULL,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  reference_code VARCHAR(120),
  idempotency_key VARCHAR(160),
  status VARCHAR(24) NOT NULL DEFAULT 'success',
  http_status INTEGER,
  error_message TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE loyalty_sync_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_sync_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON loyalty_sync_logs;
CREATE POLICY tenant_isolation_policy ON loyalty_sync_logs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 7. Performance & Idempotency Indexes
CREATE UNIQUE INDEX IF NOT EXISTS idx_loyalty_tx_idempotency
  ON loyalty_transactions (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_loyalty_tx_cursor
  ON loyalty_transactions (tenant_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_loyalty_tx_expiry_fifo
  ON loyalty_transactions (tenant_id, contact_id, expires_at ASC, created_at ASC)
  WHERE remaining_points > 0 AND expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_loyalty_tx_expiry_scan
  ON loyalty_transactions (tenant_id, expires_at ASC)
  WHERE remaining_points > 0 AND expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_loyalty_leaderboard
  ON contacts (tenant_id, loyalty_points DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_external_member
  ON contacts (tenant_id, external_member_id)
  WHERE external_member_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_birthday
  ON contacts (tenant_id, (EXTRACT(MONTH FROM birth_date)), (EXTRACT(DAY FROM birth_date)))
  WHERE birth_date IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_loyalty_redemptions_contact
  ON loyalty_redemptions (tenant_id, contact_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_loyalty_redemptions_cursor
  ON loyalty_redemptions (tenant_id, created_at DESC, id DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_loyalty_redemptions_idempotency
  ON loyalty_redemptions (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_loyalty_sync_logs_cursor
  ON loyalty_sync_logs (tenant_id, created_at DESC, id DESC);

-- 8. Role Grants
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      loyalty_program_configs,
      loyalty_redemptions,
      loyalty_sync_logs
    TO crm_app;
  END IF;
END
$$;
