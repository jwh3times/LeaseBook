-- Read-only restore spot-check. This is not a replacement for check-invariants --all.
\getenv org_id LEASEBOOK_ORG_ID
BEGIN READ ONLY;
\if :{?artifact_id}
-- Run on a fresh ops connection so the first read has no persona.
SELECT set_config('app.org_id', :'org_id', true) AS organization \gset
SELECT count(*) AS missing_persona FROM public.statement_artifacts
WHERE id = :'artifact_id'::uuid \gset
\endif
-- Org-wide read: the persona gate (ADR-048) admits nothing without a persona, so state staff.
SELECT set_config('app.org_id', :'org_id', true) AS organization,
       set_config('app.persona', 'staff', true) AS persona;
SELECT current_database() AS database, current_user AS role, inet_server_addr() AS server;
SELECT EXISTS (SELECT FROM public.orgs WHERE id = :'org_id'::uuid) AS org_exists \gset
\if :org_exists
SELECT count(*) AS journal_entry_count, max(entry_date) AS latest_entry_date
FROM public.journal_entries;
\if :{?artifact_id}
-- Exactly one staff row is required. psql rejects an empty or ambiguous \gset.
SELECT artifact_key AS stored_key FROM public.statement_artifacts
WHERE id = :'artifact_id'::uuid AND org_id = :'org_id'::uuid \gset
SELECT set_config('app.persona', 'none', true) AS persona \gset
SELECT count(*) AS denied_persona FROM public.statement_artifacts
WHERE id = :'artifact_id'::uuid \gset
SELECT set_config('app.org_id', gen_random_uuid()::text, true) AS organization,
       set_config('app.persona', 'staff', true) AS persona \gset
SELECT :'stored_key' AS artifact_key, :missing_persona AS missing_persona,
       :denied_persona AS denied_persona, count(*) AS other_org
FROM public.statement_artifacts WHERE id = :'artifact_id'::uuid;
\endif
\else
DO $$ BEGIN RAISE EXCEPTION 'Organization does not exist'; END $$;
\endif
COMMIT;
