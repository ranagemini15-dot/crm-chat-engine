-- Migration 0031: Commerce ACID Stock, SYSPRO ERP Catalog/Price/Qty Sync, Vouchers, Payment Webhooks & Auto-Expire
-- Strictly additive & backward-compatible.

-- 1. Upgrade commerce_products to BIGINT pricing + variants + WhatsApp Catalog + SYSPRO ERP mapping
ALTER TABLE commerce_products
  ALTER COLUMN price_amount TYPE BIGINT;

ALTER TABLE commerce_products
  ADD COLUMN IF NOT EXISTS compare_at_price BIGINT,
  ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS wa_catalog_retailer_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS source VARCHAR(24) NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS erp_product_id INTEGER,
  ADD COLUMN IF NOT EXISTS erp_product_code VARCHAR(80),
  ADD COLUMN IF NOT EXISTS erp_min_stock INTEGER,
  ADD COLUMN IF NOT EXISTS erp_pricelists JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS erp_synced_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_commerce_products_cursor
  ON commerce_products (tenant_id, updated_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_commerce_products_sku
  ON commerce_products (tenant_id, lower(sku))
  WHERE sku IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_commerce_products_erp_code
  ON commerce_products (tenant_id, erp_product_code)
  WHERE erp_product_code IS NOT NULL AND deleted_at IS NULL;

-- 2. Upgrade commerce_orders to BIGINT totals + idempotency + pricing breakdown + shipping + expiry/reminder
ALTER TABLE commerce_orders
  ALTER COLUMN total_amount TYPE BIGINT;

ALTER TABLE commerce_orders
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(120),
  ADD COLUMN IF NOT EXISTS subtotal_amount BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_amount BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS shipping_amount BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_rate_bps INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS voucher_code VARCHAR(60),
  ADD COLUMN IF NOT EXISTS currency VARCHAR(8) NOT NULL DEFAULT 'IDR',
  ADD COLUMN IF NOT EXISTS payment_provider VARCHAR(32),
  ADD COLUMN IF NOT EXISTS payment_url TEXT,
  ADD COLUMN IF NOT EXISTS payment_external_id VARCHAR(128),
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS shipping_courier VARCHAR(80),
  ADD COLUMN IF NOT EXISTS tracking_number VARCHAR(120),
  ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS stock_released_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS abandoned_reminder_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS channel_id UUID REFERENCES wa_channels(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS erp_so_number VARCHAR(80),
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_commerce_orders_cursor
  ON commerce_orders (tenant_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_commerce_orders_status
  ON commerce_orders (tenant_id, payment_status, order_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_commerce_orders_phone
  ON commerce_orders (tenant_id, customer_phone);

CREATE UNIQUE INDEX IF NOT EXISTS idx_commerce_orders_idempotency
  ON commerce_orders (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_commerce_orders_unpaid_expiry
  ON commerce_orders (tenant_id, expires_at)
  WHERE payment_status = 'unpaid' AND stock_released_at IS NULL;

-- 3. Vouchers table
CREATE TABLE IF NOT EXISTS commerce_vouchers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code VARCHAR(60) NOT NULL,
  name VARCHAR(150) NOT NULL,
  discount_type VARCHAR(16) NOT NULL DEFAULT 'fixed',
  discount_value BIGINT NOT NULL DEFAULT 0,
  max_discount_amount BIGINT,
  min_order_amount BIGINT NOT NULL DEFAULT 0,
  usage_limit INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_commerce_vouchers_tenant_code
  ON commerce_vouchers (tenant_id, upper(code))
  WHERE deleted_at IS NULL;

ALTER TABLE commerce_vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE commerce_vouchers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON commerce_vouchers;
CREATE POLICY tenant_isolation_policy ON commerce_vouchers
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 4. Payment Gateway & Commerce Automation Config per tenant (AES-256-GCM encrypted secrets)
CREATE TABLE IF NOT EXISTS commerce_payment_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  provider VARCHAR(32) NOT NULL DEFAULT 'manual',
  is_sandbox BOOLEAN NOT NULL DEFAULT TRUE,
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  merchant_id VARCHAR(120),
  encrypted_server_key TEXT,
  encrypted_client_key TEXT,
  encrypted_webhook_secret TEXT,
  default_expiry_minutes INTEGER NOT NULL DEFAULT 1440,
  abandoned_reminder_minutes INTEGER NOT NULL DEFAULT 60,
  default_tax_rate_bps INTEGER NOT NULL DEFAULT 0,
  auto_notify_wa BOOLEAN NOT NULL DEFAULT TRUE,
  erp_auto_sync BOOLEAN NOT NULL DEFAULT FALSE,
  erp_sync_interval_minutes INTEGER NOT NULL DEFAULT 60,
  erp_last_sync_at TIMESTAMPTZ,
  erp_last_sync_summary JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE commerce_payment_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE commerce_payment_configs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON commerce_payment_configs;
CREATE POLICY tenant_isolation_policy ON commerce_payment_configs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 5. Payment Webhook Event Deduplication & Audit Log
CREATE TABLE IF NOT EXISTS commerce_payment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider VARCHAR(32) NOT NULL,
  external_event_id VARCHAR(160) NOT NULL,
  order_id UUID REFERENCES commerce_orders(id) ON DELETE SET NULL,
  order_code VARCHAR(40),
  event_status VARCHAR(32) NOT NULL,
  signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
  amount BIGINT,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_commerce_payment_events_dedup
  ON commerce_payment_events (tenant_id, provider, external_event_id);

ALTER TABLE commerce_payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE commerce_payment_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON commerce_payment_events;
CREATE POLICY tenant_isolation_policy ON commerce_payment_events
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 6. Security-definer lookup for public payment webhooks (/webhooks/payments/:provider/:tenantShortId)
CREATE OR REPLACE FUNCTION resolve_commerce_payment_webhook(
  p_tenant_short_id VARCHAR,
  p_provider VARCHAR
)
RETURNS TABLE(
  tenant_id UUID,
  provider VARCHAR,
  is_enabled BOOLEAN,
  is_sandbox BOOLEAN,
  encrypted_server_key TEXT,
  encrypted_webhook_secret TEXT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    t.id AS tenant_id,
    c.provider,
    c.is_enabled,
    c.is_sandbox,
    c.encrypted_server_key,
    c.encrypted_webhook_secret
  FROM tenants t
  INNER JOIN commerce_payment_configs c ON c.tenant_id = t.id
  WHERE t.short_id = p_tenant_short_id
    AND t.is_active = TRUE
    AND lower(c.provider) = lower(p_provider)
  LIMIT 1;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      commerce_vouchers,
      commerce_payment_configs,
      commerce_payment_events
    TO crm_app;
    GRANT EXECUTE ON FUNCTION resolve_commerce_payment_webhook(VARCHAR, VARCHAR) TO crm_app;
  END IF;
END
$$;
