-- Migration 0023: SECURITY DEFINER helper to sync WhatsApp channel status from Super Admin

CREATE OR REPLACE FUNCTION super_admin_update_channel_status(
  p_channel_id UUID,
  p_status VARCHAR
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
BEGIN
  SELECT tenant_id INTO v_tenant_id FROM wa_channels WHERE id = p_channel_id LIMIT 1;
  IF v_tenant_id IS NULL THEN
    RETURN FALSE;
  END IF;

  PERFORM set_config('app.current_tenant_id', v_tenant_id::text, true);

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'wa_channels'
      AND column_name = 'updated_at'
  ) THEN
    EXECUTE 'UPDATE wa_channels SET status = $1, updated_at = NOW() WHERE id = $2'
      USING p_status, p_channel_id;
  ELSE
    EXECUTE 'UPDATE wa_channels SET status = $1 WHERE id = $2'
      USING p_status, p_channel_id;
  END IF;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION super_admin_update_channel_status(UUID, VARCHAR) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION super_admin_update_channel_status(UUID, VARCHAR) TO crm_app;
  END IF;
END
$$;