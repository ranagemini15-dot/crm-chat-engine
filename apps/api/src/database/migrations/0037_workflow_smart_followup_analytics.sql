-- Migration 0037: Workflow Smart Follow-Up, Quiet Hours, Throttle Wait Reasons & Analytics Indexes
-- Additive & idempotent (zero breaking changes for active/waiting workflow_executions)

-- 1. Kolom tambahan pada workflow_execution_steps untuk status granular & pelacakan provider
ALTER TABLE workflow_execution_steps
  ADD COLUMN IF NOT EXISTS wait_reason VARCHAR(40),
  ADD COLUMN IF NOT EXISTS provider_message_id VARCHAR(128);

-- 2. Index analitik konversi per workflow
CREATE INDEX IF NOT EXISTS idx_wf_exec_analytics
  ON workflow_executions (tenant_id, workflow_id, status, created_at DESC);

-- 3. Index funnel per langkah
CREATE INDEX IF NOT EXISTS idx_wf_exec_steps_funnel
  ON workflow_execution_steps (tenant_id, workflow_id, step_id, status);

-- 4. Index percakapan untuk trigger no_reply_timeout
CREATE INDEX IF NOT EXISTS idx_conversations_noreply
  ON conversations (tenant_id, last_message_at)
  WHERE ticket_status <> 'resolved';
