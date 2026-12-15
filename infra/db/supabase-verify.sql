-- Read-only acceptance checks after migrations. Run as the actual ops login.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
DO $$
DECLARE
  protected_table regclass;
BEGIN
  IF current_user <> 'leasebook_ops' OR session_user <> current_user
    OR current_database() <> 'postgres' OR current_setting('server_version_num')::int / 10000 <> 17
    OR (SELECT count(*) FROM pg_extension WHERE extname IN ('btree_gist', 'pg_trgm')
        AND extnamespace = 'public'::regnamespace) <> 2 THEN
    RAISE EXCEPTION 'Expected ops on migrated Supabase PostgreSQL 17 with required extensions';
  END IF;

  IF (SELECT count(*) FROM pg_roles r WHERE rolname IN ('leasebook_app','leasebook_migrator','leasebook_ops')
      AND rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
      AND NOT has_database_privilege(r.oid, current_database(), 'CREATE')
      AND NOT EXISTS (SELECT FROM pg_auth_members m WHERE m.member = r.oid)) <> 3
    OR (SELECT nspowner FROM pg_namespace WHERE nspname = 'public') IS DISTINCT FROM 'leasebook_migrator'::regrole
    OR (SELECT nspowner FROM pg_namespace WHERE nspname = 'hangfire') IS DISTINCT FROM 'leasebook_app'::regrole
    OR has_schema_privilege('leasebook_app', 'public', 'CREATE')
    OR has_schema_privilege('leasebook_ops', 'public', 'CREATE')
    OR has_schema_privilege('leasebook_ops', 'hangfire', 'CREATE')
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
      AND has_schema_privilege(oid, 'public', 'USAGE')) THEN
    RAISE EXCEPTION 'Unexpected role attributes, membership or schema privileges';
  END IF;

  IF EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('public','hangfire') AND c.relkind IN ('r','p')
        AND (has_table_privilege('leasebook_ops', c.oid, 'DELETE,TRUNCATE,TRIGGER')
          OR has_any_column_privilege('leasebook_ops', c.oid, 'INSERT,UPDATE,REFERENCES'))) THEN
    RAISE EXCEPTION 'Ops must be read-only';
  END IF;

  IF EXISTS (SELECT FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p')
        AND a.attname = 'org_id' AND NOT a.attisdropped
        -- Identity lookup precedes org context (SchemaGuardTests).
        AND c.relname <> 'asp_net_users'
        AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity
          OR NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = c.oid AND p.polpermissive)
          -- Check the restrictive policy set here. SchemaGuardTests pins the full predicates.
          OR EXISTS (
            SELECT FROM (VALUES ('_persona','*'), ('_persona_no_update','w'),
                                ('_persona_no_delete','d')) AS gate(suffix, command)
            WHERE NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid = c.oid
              AND NOT p.polpermissive AND p.polname = c.relname || gate.suffix
              AND p.polcmd::text = gate.command AND p.polroles = ARRAY[0::oid])))) THEN
    RAISE EXCEPTION 'Missing forced row security, isolation or persona policy';
  END IF;

  FOREACH protected_table IN ARRAY ARRAY['public.journal_entries'::regclass,
      'public.journal_lines'::regclass, 'public.audit_events'::regclass]
  LOOP
    IF NOT has_table_privilege('leasebook_app', protected_table, 'SELECT')
      OR NOT has_table_privilege('leasebook_app', protected_table, 'INSERT')
      OR NOT has_table_privilege('leasebook_ops', protected_table, 'SELECT')
      OR has_table_privilege('leasebook_app', protected_table, 'DELETE,TRUNCATE')
      OR has_any_column_privilege('leasebook_app', protected_table, 'UPDATE') THEN
      RAISE EXCEPTION 'Unexpected append-only privileges on %', protected_table;
    END IF;
  END LOOP;
END $$;
COMMIT;
