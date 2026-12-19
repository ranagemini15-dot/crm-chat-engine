-- Migration 0023: AI CRM Strategist Dual-Source (SYSPRO ERP + Omnichannel + Morning Briefings + Bot Directives)

-- 1. Perluasan tabel users untuk Morning Briefing & isolasi Sales ERP
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS whatsapp_phone VARCHAR(32),
  ADD COLUMN IF NOT EXISTS briefing_role VARCHAR(16) NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS erp_sales_person_code VARCHAR(64),
  ADD COLUMN IF NOT EXISTS spv_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS briefing_opt_in BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_users_tenant_briefing
  ON users (tenant_id, briefing_opt_in, briefing_role);

-- 2. Perluasan tabel contacts untuk pemetaan Partner SYSPRO lintas channel
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS erp_partner_id INTEGER,
  ADD COLUMN IF NOT EXISTS erp_partner_code VARCHAR(64),
  ADD COLUMN IF NOT EXISTS erp_sales_person_code VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_contacts_tenant_erp_partner
  ON contacts (tenant_id, erp_partner_code)
  WHERE erp_partner_code IS NOT NULL;

-- 3. Tabel integrasi SYSPRO Web ERP per tenant (AES-256-GCM encrypted key)
CREATE TABLE IF NOT EXISTS tenant_erp_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  provider VARCHAR(32) NOT NULL DEFAULT 'syspro_web',
  base_url TEXT NOT NULL,
  tenant_code VARCHAR(64) NOT NULL,
  encrypted_api_key TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_sync_at TIMESTAMPTZ,
  last_health_status VARCHAR(24),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tenant_erp_integrations_tenant
  ON tenant_erp_integrations (tenant_id);

ALTER TABLE tenant_erp_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_erp_integrations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON tenant_erp_integrations;
CREATE POLICY tenant_isolation_policy ON tenant_erp_integrations
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 4. Perluasan tenant_ai_profiles untuk jadwal 2-fase, channel briefing & mode directive bot
ALTER TABLE tenant_ai_profiles
  ADD COLUMN IF NOT EXISTS timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Jakarta',
  ADD COLUMN IF NOT EXISTS nightly_analysis_time VARCHAR(5) NOT NULL DEFAULT '00:30',
  ADD COLUMN IF NOT EXISTS morning_briefing_time VARCHAR(5) NOT NULL DEFAULT '07:30',
  ADD COLUMN IF NOT EXISTS briefing_channel_id UUID REFERENCES wa_channels(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS meta_briefing_template_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS bot_directive_mode VARCHAR(24) NOT NULL DEFAULT 'require_approval',
  ADD COLUMN IF NOT EXISTS enable_external_market_context BOOLEAN NOT NULL DEFAULT FALSE;

-- 5. Perluasan ai_recommendations untuk target peran, PIC user & badge sumber data
ALTER TABLE ai_recommendations
  ADD COLUMN IF NOT EXISTS target_role VARCHAR(16) NOT NULL DEFAULT 'manager',
  ADD COLUMN IF NOT EXISTS assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS data_source_badges JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 6. Tabel ai_daily_briefings (Briefing Pagi per Tanggal & Per Penerima)
CREATE TABLE IF NOT EXISTS ai_daily_briefings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  briefing_date DATE NOT NULL,
  recipient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_role VARCHAR(16) NOT NULL,
  erp_sales_person_code VARCHAR(64),
  whatsapp_message_text TEXT NOT NULL,
  structured_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  delivery_status VARCHAR(16) NOT NULL DEFAULT 'pending',
  sent_at TIMESTAMPTZ,
  error_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, briefing_date, recipient_user_id)
);

CREATE INDEX IF NOT EXISTS idx_ai_daily_briefings_tenant_date
  ON ai_daily_briefings (tenant_id, briefing_date DESC, delivery_status);

ALTER TABLE ai_daily_briefings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_daily_briefings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON ai_daily_briefings;
CREATE POLICY tenant_isolation_policy ON ai_daily_briefings
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 7. Tabel ai_bot_daily_directives (Arahan Taktis 24 Jam untuk 3 AI Bot)
CREATE TABLE IF NOT EXISTS ai_bot_daily_directives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  directive_date DATE NOT NULL,
  bot_role VARCHAR(24) NOT NULL,
  directive_text TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending_approval',
  approved_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, directive_date, bot_role)
);

CREATE INDEX IF NOT EXISTS idx_ai_bot_daily_directives_lookup
  ON ai_bot_daily_directives (tenant_id, bot_role, status, expires_at DESC);

ALTER TABLE ai_bot_daily_directives ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_bot_daily_directives FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON ai_bot_daily_directives;
CREATE POLICY tenant_isolation_policy ON ai_bot_daily_directives
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE tenant_erp_integrations TO crm_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ai_daily_briefings TO crm_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ai_bot_daily_directives TO crm_app;
  END IF;
END
$$;
