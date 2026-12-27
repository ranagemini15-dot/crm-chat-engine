-- Migration 0043: Dynamic Platform Media Storage Settings (MinIO, RustFS, GCS, R2, AWS S3, Custom S3, Local)
-- Credentials are stored encrypted with AES-256-GCM using APP_ENCRYPTION_KEY.

ALTER TABLE platform_settings
  ADD COLUMN IF NOT EXISTS media_storage_config JSONB NOT NULL DEFAULT '{"provider":"local","fallbackToLocal":true}'::jsonb,
  ADD COLUMN IF NOT EXISTS media_storage_encrypted_credentials TEXT;

INSERT INTO platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION get_platform_media_storage()
RETURNS TABLE(
  media_storage_config JSONB,
  media_storage_encrypted_credentials TEXT,
  updated_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COALESCE(ps.media_storage_config, '{"provider":"local","fallbackToLocal":true}'::jsonb) AS media_storage_config,
    ps.media_storage_encrypted_credentials,
    ps.updated_at
  FROM platform_settings ps
  WHERE ps.id = 1
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION get_platform_media_storage() FROM PUBLIC;

CREATE OR REPLACE FUNCTION super_admin_update_platform_media_storage(
  p_config JSONB,
  p_set_credentials BOOLEAN,
  p_encrypted_credentials TEXT
)
RETURNS TABLE(
  media_storage_config JSONB,
  media_storage_encrypted_credentials TEXT,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

  UPDATE platform_settings
  SET
    media_storage_config = COALESCE(p_config, '{"provider":"local","fallbackToLocal":true}'::jsonb),
    media_storage_encrypted_credentials = CASE
      WHEN COALESCE(p_set_credentials, FALSE)
        THEN NULLIF(btrim(p_encrypted_credentials), '')
      ELSE platform_settings.media_storage_encrypted_credentials
    END,
    updated_at = NOW()
  WHERE id = 1;

  RETURN QUERY
  SELECT
    COALESCE(ps.media_storage_config, '{"provider":"local","fallbackToLocal":true}'::jsonb) AS media_storage_config,
    ps.media_storage_encrypted_credentials,
    ps.updated_at
  FROM platform_settings ps
  WHERE ps.id = 1;
END;
$$;

REVOKE ALL ON FUNCTION super_admin_update_platform_media_storage(JSONB, BOOLEAN, TEXT) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION get_platform_media_storage() TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_update_platform_media_storage(JSONB, BOOLEAN, TEXT) TO crm_app;
  END IF;
END
$$;
