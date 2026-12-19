-- Migration 0024: Partner Offer Intelligence (partner_offer_recommendations + RLS)

CREATE TABLE IF NOT EXISTS partner_offer_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  erp_partner_code VARCHAR(60) NOT NULL,
  erp_sales_person_code VARCHAR(60),
  rfm_segment VARCHAR(30),
  avg_reorder_cycle_days INT,
  days_since_last_order INT,
  aging_status VARCHAR(20) NOT NULL DEFAULT 'CLEAR',
  offer_type VARCHAR(30) NOT NULL,
  priority_score INT NOT NULL DEFAULT 0,
  recommended_skus JSONB NOT NULL DEFAULT '[]'::jsonb,
  reasoning_summary TEXT,
  suggested_message TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  UNIQUE (tenant_id, erp_partner_code)
);

CREATE INDEX IF NOT EXISTS idx_partner_offers_type_score
  ON partner_offer_recommendations (tenant_id, offer_type, priority_score DESC);

CREATE INDEX IF NOT EXISTS idx_partner_offers_sales
  ON partner_offer_recommendations (tenant_id, erp_sales_person_code);

CREATE INDEX IF NOT EXISTS idx_partner_offers_contact
  ON partner_offer_recommendations (tenant_id, contact_id)
  WHERE contact_id IS NOT NULL;

ALTER TABLE partner_offer_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_offer_recommendations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON partner_offer_recommendations;
CREATE POLICY tenant_isolation_policy ON partner_offer_recommendations
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE partner_offer_recommendations TO crm_app;
  END IF;
END
$$;
