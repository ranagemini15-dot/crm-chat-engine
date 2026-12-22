#!/bin/sh
set -eu

: "${CRM_APP_PASSWORD:?CRM_APP_PASSWORD is required}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<-EOSQL
  SELECT 'CREATE DATABASE evolution_db'
  WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'evolution_db')\gexec

  SELECT 'CREATE DATABASE crm_saas_db'
  WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'crm_saas_db')\gexec
EOSQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -v crm_app_password="$CRM_APP_PASSWORD" <<-EOSQL
  SELECT CASE
    WHEN NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
      format(
        'CREATE ROLE crm_app WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS',
        :'crm_app_password'
      )
    ELSE
      format(
        'ALTER ROLE crm_app WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS',
        :'crm_app_password'
      )
  END\gexec
EOSQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname crm_saas_db <<-EOSQL
  CREATE EXTENSION IF NOT EXISTS "pgcrypto";
  CREATE EXTENSION IF NOT EXISTS "vector";

  GRANT USAGE ON SCHEMA public TO crm_app;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO crm_app;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO crm_app;
EOSQL
