-- Migration 0034: Persistent Workflow Executions, Step Idempotency, Exit Conditions, & Encrypted Flow Secrets
-- Additive & idempotent (no breaking changes to existing automation_workflows / wa_flows)

-- 1. Kolom baru pada automation_workflows
ALTER TABLE automation_workflows
  ADD COLUMN IF NOT EXISTS exit_conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS webhook_token_hash VARCHAR(128),
  ADD COLUMN IF NOT EXISTS encrypted_webhook_token TEXT;

-- 2. Kolom encrypted_secrets pada wa_flows (AES-256-GCM untuk auth header node call_webhook)
ALTER TABLE wa_flows
  ADD COLUMN IF NOT EXISTS encrypted_secrets TEXT;

-- 3. Tabel workflow_executions (state persisten eksekusi & delayed drip sequence)
CREATE TABLE IF NOT EXISTS workflow_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  workflow_id UUID NOT NULL REFERENCES automation_workflows(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  channel_id UUID REFERENCES wa_channels(id) ON DELETE SET NULL,
  trigger_type VARCHAR(50) NOT NULL,
  trigger_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(24) NOT NULL DEFAULT 'queued',
  exit_reason TEXT,
  current_step_path JSONB NOT NULL DEFAULT '[]'::jsonb,
  context_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  scheduled_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  locked_by VARCHAR(100),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  execution_depth INTEGER NOT NULL DEFAULT 0,
  visited_workflow_ids UUID[] NOT NULL DEFAULT '{}',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wf_exec_tenant_due
  ON workflow_executions (tenant_id, status, scheduled_at)
  WHERE status IN ('queued', 'waiting');

CREATE INDEX IF NOT EXISTS idx_wf_exec_tenant_locked
  ON workflow_executions (tenant_id, status, locked_at)
  WHERE status = 'running';

CREATE INDEX IF NOT EXISTS idx_wf_exec_tenant_contact_active
  ON workflow_executions (tenant_id, contact_id, status)
  WHERE status IN ('queued', 'running', 'waiting');

CREATE INDEX IF NOT EXISTS idx_wf_exec_tenant_workflow
  ON workflow_executions (tenant_id, workflow_id, created_at DESC);

ALTER TABLE workflow_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_executions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON workflow_executions;
CREATE POLICY tenant_isolation_policy ON workflow_executions
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 4. Tabel workflow_execution_steps (audit per langkah + idempotency key anti-duplikat)
CREATE TABLE IF NOT EXISTS workflow_execution_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  execution_id UUID NOT NULL REFERENCES workflow_executions(id) ON DELETE CASCADE,
  workflow_id UUID NOT NULL REFERENCES automation_workflows(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  step_id VARCHAR(100) NOT NULL,
  step_type VARCHAR(50) NOT NULL,
  step_label VARCHAR(160),
  idempotency_key VARCHAR(200) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'waiting',
  scheduled_at TIMESTAMPTZ,
  executed_at TIMESTAMPTZ,
  duration_ms INTEGER,
  input_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_wf_exec_steps_exec
  ON workflow_execution_steps (tenant_id, execution_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_wf_exec_steps_contact
  ON workflow_execution_steps (tenant_id, contact_id, created_at DESC);

ALTER TABLE workflow_execution_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_execution_steps FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON workflow_execution_steps;
CREATE POLICY tenant_isolation_policy ON workflow_execution_steps
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 5. Fungsi SECURITY DEFINER untuk verifikasi token webhook_trigger publik (aman terhadap RLS)
CREATE OR REPLACE FUNCTION resolve_workflow_webhook_trigger(p_workflow_id UUID)
RETURNS TABLE(
  tenant_id UUID,
  workflow_id UUID,
  webhook_token_hash VARCHAR,
  is_active BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    w.tenant_id,
    w.id AS workflow_id,
    w.webhook_token_hash,
    w.is_active
  FROM automation_workflows w
  WHERE w.id = p_workflow_id
    AND w.trigger_type = 'webhook_trigger'
    AND w.deleted_at IS NULL
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION resolve_workflow_webhook_trigger(UUID) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE workflow_executions TO crm_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE workflow_execution_steps TO crm_app;
    GRANT EXECUTE ON FUNCTION resolve_workflow_webhook_trigger(UUID) TO crm_app;
  END IF;
END
$$;
