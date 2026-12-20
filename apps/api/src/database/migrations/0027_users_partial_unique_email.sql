-- Migration 0027: Case-insensitive partial unique index for active users email
--                 + filter deleted_at IS NULL in resolve_user_for_login & register_tenant_workspace

DO $$
DECLARE
  v_dup_count INTEGER;
BEGIN
  SELECT count(*)::int INTO v_dup_count
  FROM (
    SELECT tenant_id, lower(btrim(email)) AS norm_email
    FROM users
    WHERE deleted_at IS NULL
    GROUP BY tenant_id, lower(btrim(email))
    HAVING count(*) > 1
  ) d;

  IF v_dup_count > 0 THEN
    RAISE EXCEPTION 'DUPLICATE_ACTIVE_EMAIL: Ditemukan % grup email aktif duplikat (case-insensitive) pada tabel users.', v_dup_count;
  END IF;
END
$$;

-- 1. Normalisasi email aktif ke huruf kecil & trim
UPDATE users
SET email = lower(btrim(email))
WHERE deleted_at IS NULL
  AND email <> lower(btrim(email));

-- 2. Lepas constraint/index unik penuh lama agar email akun soft-deleted dapat dipakai ulang
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_tenant_id_email_key;
DROP INDEX IF EXISTS users_tenant_id_email_key;

-- 3. Pasang partial unique index case-insensitive khusus akun aktif (belum dihapus)
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_tenant_email_active
  ON public.users (tenant_id, lower(email))
  WHERE deleted_at IS NULL;

-- 4. Perbarui resolve_user_for_login agar mengabaikan akun soft-deleted
CREATE OR REPLACE FUNCTION public.resolve_user_for_login(p_email character varying)
 RETURNS TABLE(id uuid, tenant_id uuid, email character varying, password_hash text, full_name character varying, role character varying, is_active boolean)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT u.id, u.tenant_id, u.email, u.password_hash, u.full_name, u.role, u.is_active
  FROM users u
  WHERE LOWER(u.email) = LOWER(p_email)
    AND u.deleted_at IS NULL
  ORDER BY u.is_active DESC, u.created_at DESC
  LIMIT 1;
$function$;

-- 5. Perbarui register_tenant_workspace agar cek email case-insensitive & abaikan akun soft-deleted
CREATE OR REPLACE FUNCTION public.register_tenant_workspace(
  p_company_name character varying,
  p_short_id character varying,
  p_slug character varying,
  p_api_key_prefix character varying,
  p_api_key_hash text,
  p_full_name character varying,
  p_email character varying,
  p_password_hash text
)
 RETURNS TABLE(tenant_id uuid, user_id uuid, email character varying, full_name character varying, role character varying)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant_id UUID;
  v_user_id UUID;
BEGIN
  IF EXISTS (
    SELECT 1 FROM users
    WHERE LOWER(users.email) = LOWER(btrim(p_email))
      AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'EMAIL_EXISTS';
  END IF;

  INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, quotas, timezone)
  VALUES (
    p_short_id,
    p_company_name,
    p_slug,
    p_api_key_prefix,
    p_api_key_hash,
    '{"maxChannels": 3, "dailyBroadcastLimit": 1000, "monthlyAiTokens": 500000, "monthlyExternalApiCalls": 5000}'::jsonb,
    'Asia/Jakarta'
  )
  RETURNING id INTO v_tenant_id;

  PERFORM set_config('app.current_tenant_id', v_tenant_id::text, true);

  INSERT INTO users (tenant_id, full_name, email, password_hash, role, is_active)
  VALUES (v_tenant_id, p_full_name, lower(btrim(p_email)), p_password_hash, 'owner', TRUE)
  RETURNING id INTO v_user_id;

  INSERT INTO bot_configs (tenant_id, bot_role, display_name, system_prompt, model_name, is_active)
  VALUES
    (v_tenant_id, 'sales', 'Asisten Sales', 'Anda adalah asisten sales yang ramah, sopan, dan membantu pelanggan memahami produk serta mengarahkan ke transaksi.', 'gemini-2.5-flash', TRUE),
    (v_tenant_id, 'cs', 'Asisten Customer Service', 'Anda adalah Customer Service yang empatik, sabar, dan siap membantu kendala pelanggan dengan solusi jelas.', 'gemini-2.5-flash', TRUE),
    (v_tenant_id, 'marketing', 'Asisten Marketing', 'Anda adalah asisten marketing yang informatif menyampaikan promo dan penawaran terbaru.', 'gemini-2.5-flash', TRUE);

  INSERT INTO audit_logs (tenant_id, actor_user_id, actor_email, action, target_type, target_id, metadata)
  VALUES (v_tenant_id, v_user_id, lower(btrim(p_email)), 'tenant.registered', 'tenant', v_tenant_id::text, jsonb_build_object('companyName', p_company_name));

  RETURN QUERY SELECT v_tenant_id, v_user_id, lower(btrim(p_email))::varchar, p_full_name::varchar, 'owner'::varchar;
END;
$function$;
