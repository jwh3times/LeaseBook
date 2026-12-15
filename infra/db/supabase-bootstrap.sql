-- First installation only, on a dedicated empty project. Run with psql -X -f, never the SQL editor.
\set ON_ERROR_STOP on
\set ECHO none
\set ECHO_HIDDEN off
\getenv expected_host LEASEBOOK_CONFIRM_HOST
\getenv expected_user LEASEBOOK_CONFIRM_USER
\getenv tls_mode PGSSLMODE
BEGIN;
SET LOCAL search_path = pg_catalog;
SELECT :'HOST' = :'expected_host' AND :'USER' = :'expected_user'
  AND :'tls_mode' = 'verify-full' AND :'PORT' = '5432'
  AND current_user = 'postgres' AND session_user = current_user
  AND current_database() = 'postgres' AS confirmed \gset
\if :confirmed
\else
DO $$ BEGIN RAISE EXCEPTION 'Unconfirmed Supabase target or TLS mode'; END $$;
\endif

SELECT pg_advisory_xact_lock(337, 1);
DO $$
BEGIN
  IF current_setting('server_version_num')::int / 10000 <> 17
    OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'postgres' AND rolcreaterole AND NOT rolsuper)
    OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'supabase_admin') THEN
    RAISE EXCEPTION 'Expected the Supabase PostgreSQL 17 administrator';
  END IF;
  IF EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace)
    OR EXISTS (SELECT FROM pg_proc WHERE pronamespace = 'public'::regnamespace)
    OR EXISTS (SELECT FROM pg_namespace WHERE nspname = 'hangfire') THEN
    RAISE EXCEPTION 'Expected a fresh project with an empty public schema';
  END IF;
END $$;

-- Never adopt an existing login or silently rotate its password on replay.
CREATE ROLE leasebook_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE leasebook_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE leasebook_ops LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT leasebook_migrator, leasebook_app TO postgres WITH SET TRUE, INHERIT TRUE;

-- The administrator installs the extensions before EF runs. The migrator has no database CREATE.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_extension WHERE extname IN ('pg_trgm','btree_gist')
      AND extnamespace = 'public'::regnamespace) <> 2 THEN
    RAISE EXCEPTION 'Required extensions must resolve in public';
  END IF;
END $$;

ALTER SCHEMA public OWNER TO leasebook_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO leasebook_app, leasebook_ops;
ALTER DEFAULT PRIVILEGES FOR ROLE leasebook_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO leasebook_app;
ALTER DEFAULT PRIVILEGES FOR ROLE leasebook_migrator IN SCHEMA public
  GRANT SELECT ON TABLES TO leasebook_ops;
ALTER DEFAULT PRIVILEGES FOR ROLE leasebook_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO leasebook_app;

CREATE SCHEMA hangfire AUTHORIZATION leasebook_app;
GRANT USAGE ON SCHEMA hangfire TO leasebook_ops;
ALTER DEFAULT PRIVILEGES FOR ROLE leasebook_app IN SCHEMA hangfire
  GRANT SELECT ON TABLES TO leasebook_ops;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname IN ('leasebook_migrator','leasebook_app','leasebook_ops')
    AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR NOT rolcanlogin
      OR has_database_privilege(oid, current_database(), 'CREATE')
      OR (rolname <> 'leasebook_migrator' AND has_schema_privilege(oid, 'public', 'CREATE'))))
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
      AND has_schema_privilege(oid, 'public', 'USAGE')) THEN
    RAISE EXCEPTION 'Unexpected role or schema privileges';
  END IF;
END $$;

SET LOCAL password_encryption = 'scram-sha-256';
\password leasebook_migrator
\password leasebook_app
\password leasebook_ops
COMMIT;
