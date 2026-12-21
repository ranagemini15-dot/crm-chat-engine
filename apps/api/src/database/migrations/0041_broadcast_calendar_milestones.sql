-- Migration 0041: Broadcast Calendar Milestones, Tasks & Reschedule Audit Logs (Enterprise Edition)

-- 1. Ensure broadcast_campaigns.status fits 'completed_with_errors' (21 chars) and add calendar metadata columns
ALTER TABLE broadcast_campaigns
  ALTER COLUMN status TYPE VARCHAR(32);

ALTER TABLE broadcast_campaigns
  ADD COLUMN IF NOT EXISTS campaign_tag VARCHAR(80),
  ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS recipient_timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Jakarta';

CREATE INDEX IF NOT EXISTS idx_broadcast_campaigns_tenant_scheduled
  ON broadcast_campaigns (tenant_id, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_broadcast_campaigns_tenant_tag
  ON broadcast_campaigns (tenant_id, campaign_tag)
  WHERE campaign_tag IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_broadcast_campaigns_tenant_owner
  ON broadcast_campaigns (tenant_id, owner_user_id)
  WHERE owner_user_id IS NOT NULL;

-- 2. Multi-day Milestones & Preparation Tasks table
CREATE TABLE IF NOT EXISTS broadcast_calendar_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL CHECK (type IN ('milestone', 'task')),
  title VARCHAR(180) NOT NULL,
  description TEXT,
  campaign_tag VARCHAR(80),
  owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'done')),
  color_token VARCHAR(24) NOT NULL DEFAULT 'primary',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_broadcast_calendar_items_dates CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_broadcast_calendar_items_tenant_dates
  ON broadcast_calendar_items (tenant_id, start_date, end_date);

ALTER TABLE broadcast_calendar_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE broadcast_calendar_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON broadcast_calendar_items;
CREATE POLICY tenant_isolation_policy ON broadcast_calendar_items
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 3. Broadcast Reschedule History Logs
CREATE TABLE IF NOT EXISTS broadcast_reschedule_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  campaign_id UUID NOT NULL REFERENCES broadcast_campaigns(id) ON DELETE CASCADE,
  changed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  previous_scheduled_at TIMESTAMPTZ,
  new_scheduled_at TIMESTAMPTZ NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_broadcast_reschedule_logs_campaign
  ON broadcast_reschedule_logs (tenant_id, campaign_id, created_at DESC);

ALTER TABLE broadcast_reschedule_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE broadcast_reschedule_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON broadcast_reschedule_logs;
CREATE POLICY tenant_isolation_policy ON broadcast_reschedule_logs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 4. Grant table privileges to crm_app role
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT ALL ON TABLE broadcast_calendar_items TO crm_app;
    GRANT ALL ON TABLE broadcast_reschedule_logs TO crm_app;
  END IF;
END
$$;
