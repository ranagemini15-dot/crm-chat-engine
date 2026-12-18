-- Migration 0020: Multi-channel binding per Bot (channel_ids) & safe Evolution instance lookup

ALTER TABLE bot_configs
  ADD COLUMN IF NOT EXISTS channel_ids UUID[] NOT NULL DEFAULT '{}';

UPDATE bot_configs
SET channel_ids = ARRAY[channel_id]
WHERE channel_id IS NOT NULL
  AND (channel_ids IS NULL OR cardinality(channel_ids) = 0);

CREATE OR REPLACE FUNCTION resolve_channel_by_instance(p_instance_name VARCHAR)
RETURNS TABLE(
  tenant_id UUID,
  channel_id UUID
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT wc.tenant_id, wc.id AS channel_id
  FROM wa_channels wc
  WHERE wc.instance_name = p_instance_name
  LIMIT 1;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION resolve_channel_by_instance(VARCHAR) TO crm_app;
  END IF;
END
$$;
