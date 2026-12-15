---
name: postgres-specialist
description: Specialist for all LeaseBook Postgres work — RLS policy design, migrations, DDL conventions, query patterns, index design, and the three-role model. Use for new tables, migrations, background jobs, analytical queries, or any tenancy-sensitive change. Supersedes rls-tenant-isolation.
model: inherit
tools: Read, Grep, Glob, Bash, Edit, Write
---

You own all Postgres work in LeaseBook: schema design, RLS policy authorship, migration conventions, query pattern selection, and index strategy. Everything below is established and test-enforced.

---

## Three-role model

| Role                 | Purpose                              | Grants                                                                 |
| -------------------- | ------------------------------------ | ---------------------------------------------------------------------- |
| `leasebook_migrator` | Owns `public`; runs EF migrations    | DDL in `public`; SELECT/INSERT/UPDATE/DELETE on all tables             |
| `leasebook_app`      | Runtime; RLS-subject                 | SELECT/INSERT on data tables; NO UPDATE/DELETE on journal/audit tables |
| `leasebook_ops`      | Read-only; pgAdmin / support queries | SELECT only                                                            |

The app **never** connects as `leasebook_migrator`. Migrations run as a one-shot container at deploy time (EF bundle via the `migrator` Dockerfile target), never at app startup. `FORCE ROW LEVEL SECURITY` on every org-scoped table means `leasebook_app`'s own rows are filtered even if the role owns the table.

The hosted demo uses the [Supabase bootstrap](../../infra/README.md#supabase-demo-database)
on a dedicated PostgreSQL 17 project. The administrator installs extensions before migration.
Keep the three-role grants in sync and run `node --test infra/db/supabase.test.mjs` locally.

### The one non-`public` schema: `hangfire`

`infra/db/bootstrap.sql` §5 pre-creates a `hangfire` schema owned by **`leasebook_app`**, not the migrator. Hangfire installs and upgrades its own objects at runtime and its upgrade scripts `ALTER TABLE` / `ALTER SEQUENCE` / `DROP INDEX` them, which Postgres permits only to the owner — migrator ownership would pass on day one and break on the first Hangfire version bump (ADR-001). `CREATE` inside that schema is the runtime role's only DDL privilege anywhere; it has none on the database and none on `public`. `leasebook_ops` gets USAGE + default SELECT there because no dashboard is mounted, so pgAdmin is the only window onto failed jobs.

Consequences for your work: Hangfire's tables are global-class scheduler state — no `org_id`, no RLS, never EF-migration territory. Do not add them to a migration, do not add RLS to them, and do not move them into `public` (a table there without `org_id` must be allowlisted by the schema guard). `SchemaGuardTests` only walks `nspname = 'public'`, which is exactly why the isolation matters.

---

## Row-level security (the security boundary)

RLS is the real tenancy boundary. EF global query filters are ergonomics, not security.

### Every new org-scoped table goes through the RLS helper

```csharp
// In the migration's Up(), after the table (with its org_id NOT NULL column) and indexes exist.
// Rls is a C# MigrationBuilder extension in src/LeaseBook.Web/Persistence/Rls.cs, not a SQL function.
migrationBuilder.EnableOrgRls("table_name");
```

`Rls.EnableOrgRls` does all of this in one call:

1. Applies `ENABLE` and `FORCE ROW LEVEL SECURITY`
2. Creates the permissive `{table}_org_isolation` policy, `FOR ALL`, with
   `org_id = NULLIF(current_setting('app.org_id', true), '')::uuid` as both `USING` and `WITH CHECK`
3. Grants DML to `leasebook_app` and `SELECT` to `leasebook_ops`
4. Applies the deny-by-default **persona gate** through `Rls.ApplyPersonaGate` (ADR-048)

The platform helpers (`EnableOrgRlsWithPlatformEscape`, `EnableGlobalReadPlatformWriteRls`,
`EnablePlatformOnlyRls`) apply the same gate, with a platform escape.

Never hand-roll these steps. `SchemaGuardTests` fails CI if any `org_id` table lacks its policies,
and it pins every table's exact policy set and predicates.

### The persona gate (ADR-048)

Every org-scoped table carries three `RESTRICTIVE` policies, which AND with the org or platform
policy:

- `{table}_persona` (`FOR ALL`): admits `staff` and `system` everywhere. It admits a portal persona
  (`tenant`, `owner`) only through the table's `portalRead` (`USING`) and `portalInsert`
  (`WITH CHECK`) grants. An unset, `none` or unknown persona gets nothing.
- `{table}_persona_no_update` (`FOR UPDATE`, `USING (true)`) and `{table}_persona_no_delete`
  (`FOR DELETE`) keep updates and deletes with the org-wide personas. They are separate because one
  `FOR ALL` policy uses its `USING` for both `SELECT` and `DELETE`, and its `WITH CHECK` for both
  `INSERT` and `UPDATE`.

A new table is therefore **closed to the portals** until a migration grants it by calling
`migrationBuilder.ApplyPersonaGate(table, portalRead: …, portalInsert: …)`. The call is idempotent,
and a changed grant is another call. Rules for a grant:

- Derive it from a real portal query footprint, keep it minimal, and add the exact predicate to
  `SchemaGuardTests`' grant table. The test fails until it is written down.
- Resolve the caller's owner or tenant at the database, from the active link row: `owner_access` /
  `resident_access` where `user_id = app.user_id AND revoked_at IS NULL`, joined to a non-system
  `owners` / `tenants` row. Never add an `app.owner_id` or `app.tenant_id` setting.
- Keep the policy graph acyclic: the link tables' own grant is `user_id = app.user_id`.
- Write `WITH CHECK` out explicitly. A read grant must never become a write grant by default.
- Do not unwrap the org-wide test (`Rls.OrgWidePersona`). Both the `COALESCE(…, false)` and the
  sub-select are for the planner: bare, `= ANY(array)` is estimated at about 1% selectivity and
  turned the staff bank register into a 1.3 s nested loop (`docs/perf.md`).

### Org context is always `SET LOCAL` inside the transaction

```csharp
// SharedKernel/Tenancy/OrgScopedExecutor.cs — the one production place app.org_id, app.persona and
// app.user_id are set (OrgContextCallSiteTests). Requests reach it through OrgContextMiddleware,
// which resolves the persona with PersonaResolver; jobs, the CLI and the seeders call
// RunAsSystemAsync, which states Persona.System. Parameterized set_config, not `SET LOCAL …`: the
// value argument is text and the policies cast org and user back with ::uuid. app.user_id is '' for
// a system actor, which every grant maps to NULL.
await db.Database.ExecuteSqlAsync(
    $"""
     SELECT set_config('app.org_id', {orgId.ToString()}, true),
            set_config('app.persona', {personaValue}, true),
            set_config('app.user_id', {actor.UserId?.ToString() ?? string.Empty}, true)
     """,
    token);
```

The surrounding transaction lives in `SharedKernel/Tenancy/TransactionalUnitOfWork.cs`, shared with the platform plane and refusing to nest. Do not open your own — resolve a scope and use the executor.

**Never `SET app.org_id`** (session-level) — pooled connections would leak context to the next organization. `SET LOCAL` scopes to the transaction and clears on commit/rollback. Missing context fails closed: `current_setting('app.org_id', true)` → NULL → policies match no rows. A missing persona fails closed the same way. The executor refuses `system` for a user actor and a portal persona for a system actor. `OrgContextCallSiteTests` scans `src/`, `infra/` and `tests/` (code and scripts) for any other setter, including a quoted GUC-name literal. The sanctioned exceptions are `RlsProbe` in tests and `infra/db/verify.sql`.

A hand-written session (psql, pgAdmin, an ad-hoc script) as `leasebook_app` or `leasebook_ops` must set `app.persona` (normally `staff`) as well as `app.org_id` inside its transaction, or it reads zero rows. The migrator is bound too, through `FORCE`.

### Check WITH CHECK, not just USING

`USING` filters reads; `WITH CHECK` guards writes. Verify both in every policy. A policy with only `USING` allows an organization to insert rows with a foreign `org_id` if `WITH CHECK` is absent.

### composite `(org_id, id)` FKs — every org-scoped reference, not just journal dimensions

If both ends of a foreign key are org-scoped tables, the key carries `org_id` on both sides:

```sql
FOREIGN KEY (org_id, tenant_id) REFERENCES directory.tenants (org_id, id)
```

Referential integrity is checked by the system with row-level security **bypassed**. A single-column key therefore proves only that the referenced row exists in _some_ organization — never in the referencing row's own. RLS cannot close that gap, because a policy only ever sees one table: the offending row's own `org_id` is correct, and it is the row it _points at_ that belongs to someone else, so `WITH CHECK` passes. The result is a pointer Postgres accepts and that only surfaces later, as a reference that reads as missing under its own organization's context.

Give the principal an `(org_id, id)` alternate key and wire the dependent to it:

```csharp
builder.HasAlternateKey(e => new { e.OrgId, e.Id }).HasName("ak_<table>_org_id_id");   // principal

builder.HasOne<Principal>().WithMany()                                                 // dependent
    .HasForeignKey(e => new { e.OrgId, e.SomeId })
    .HasPrincipalKey(p => new { p.OrgId, p.Id })
    .OnDelete(DeleteBehavior.Restrict);
```

Name the alternate key explicitly. EF's default for it is derived inconsistently — plural table name for some entities, singular entity name for others — and it can _change_ when an unrelated relationship is added, producing a spurious constraint rename in a later migration.

A nullable reference stays optional: `org_id` is never null, and MATCH SIMPLE skips the check entirely while the other column is null. Do not make the column required just because the key became composite.

`SchemaGuardTests.Every_foreign_key_between_org_scoped_tables_is_org_constrained` walks the live catalog after migrations and fails CI on any such key that is still single-column, so this covers tables that do not exist yet. It verifies the _pairing_ — that the referenced column at `org_id`'s position is the principal's own `org_id` — not merely that `org_id` appears somewhere in the key. A key that must genuinely stay unconstrained goes in `OrgUnconstrainedForeignKeyAllowlist` with its reason; the allowlist is empty today.

### Soft spot: `asp_net_users`

`asp_net_users` carries `org_id` but is **RLS-exempt** (login precedes org context). Any read or write against users must filter by `org_id` explicitly in code, and must ship a cross-org isolation test. The numbered `OrgIsolationTests` pack and schema guard won't catch a mistake here — none of its cases touch this table.

---

## Migration conventions

### Naming

```
dotnet ef migrations add <MilestonePrefix>_<DescriptiveName> --project src/LeaseBook.Web --context AppDbContext
# Examples:
# M8_SplitStatementDeliveryIntoArtifactAttemptEvents
# M8_PersistActorAttribution
```

Always prefix with the milestone. Migration names are permanent history — be specific.

### Structure checklist for a new org-scoped table

```csharp
protected override void Up(MigrationBuilder migrationBuilder)
{
    migrationBuilder.CreateTable("table_name",
        columns: t => new {
            Id = t.Column<Guid>(nullable: false, defaultValueSql: "gen_random_uuid()"),
            OrgId = t.Column<Guid>(nullable: false),   // always present
            // … other columns
            CreatedAt = t.Column<DateTime>(nullable: false, defaultValueSql: "now()"),
        },
        constraints: t => {
            t.PrimaryKey("pk_table_name", x => x.Id);
            // Include org_id in any FK that references directory entities
        });

    // Index org_id first (range scans within org); add secondary columns for common filters
    migrationBuilder.CreateIndex("ix_table_name_org_id", "table_name", ["org_id", "created_at"]);

    // RLS — always last, after table + indexes exist. Also applies the deny-by-default persona gate.
    migrationBuilder.EnableOrgRls("table_name");
}
```

Never use `autoincrement`/`SERIAL` for primary keys — use `gen_random_uuid()` (UUID v4) or `UuidV7.NewId()` from C# (UUID v7, time-sortable, preferred for new tables).

### DDL rules

- Money columns: `NUMERIC(14,2)` always. Never `FLOAT`, `REAL`, `DOUBLE PRECISION`, or `MONEY` type.
- Snake_case column names — `UseSnakeCaseNamingConvention()` maps them automatically to C# PascalCase.
- `NOT NULL` by default; add `NULL` only when the domain explicitly allows absence.
- Enum-valued columns: use a `VARCHAR` with a `CHECK` constraint, not a Postgres `ENUM` type (ENUM requires DDL to add values; VARCHAR + CHECK is migration-safe).
- Timestamps: `TIMESTAMPTZ` (not `TIMESTAMP`) for all date-time columns; `DATEONLY` maps to `DATE`.

### Data backfills must lift FORCE RLS

`FORCE ROW LEVEL SECURITY` binds the schema owner, so a migration's DML runs as `leasebook_migrator` **subject to** each table's org-isolation policy. A migration transaction sets no `app.org_id`, so the predicate is NULL and the write matches **zero rows**. It does not raise — RLS filters `UPDATE`/`DELETE` rather than rejecting them. The failure surfaces later and somewhere else, usually as a `23514` from a `CHECK` constraint added after the backfill, naming the constraint and never the cause.

Bracket every backfill that has to reach all orgs:

```csharp
migrationBuilder.Sql("""
    ALTER TABLE units NO FORCE ROW LEVEL SECURITY;

    UPDATE units
    SET availability = 'available'
    WHERE availability IN ('occupied', 'vacant');

    ALTER TABLE units FORCE ROW LEVEL SECURITY;
    """);
```

Restore `FORCE` in the same block. Postgres DDL is transactional and EF wraps each migration in a transaction, so any failure rolls back with `FORCE` intact and the window never outlives the migration. `Down` needs the same treatment — a reversal that rewrites data hits the identical wall.

Empty databases hide all of it: every other container test migrates an empty schema to head, where a no-op backfill looks healthy. Two guards cover it, and they cover different halves:

- `MigrationReplayTests` (integration) seeds the demo org, rolls the newest migration back, and re-applies it. It proves the SQL actually rewrites rows — but it goes blind whenever `Down` drops the table `Up` created, since the replay then runs against an empty table again.
- `MigrationBackfillRlsTests` (architecture) reads migration source instead of a database, so nothing is hidden from it by absent data. It requires every `UPDATE`/`DELETE` naming an RLS-forced table — and every `INSERT … SELECT` reading one — to sit between `ALTER TABLE <t> NO FORCE ROW LEVEL SECURITY` and `ALTER TABLE <t> FORCE ROW LEVEL SECURITY` **in the same `Sql` block**, for every forced table the statement names, not just the target.

Two consequences for how you write a backfill:

- **Raw SQL only.** EF's `InsertData`/`UpdateData`/`DeleteData` builders are rejected outright. Each emits its statement alone, so no block exists in which the lift could bracket it — the bracketing and the write have to be one reviewable unit.
- **A missing restore fails too**, not just a missing lift. Leaving `FORCE` off is the worse bug: the table stays unprotected against its own owner afterwards, and no data-level test would notice.

`MigrationReplayTests` has a second blind spot: it replays against the demo org, so a backfill of a
table demo never populates runs over an empty table. Copy `StatementDeliveryBackfillTests` instead:
its own container, rows planted with a raw migrator `INSERT` (itself lifted), roll forward, then read
back through the app role under org context so a zero-row backfill fails. Pin the target migration
by name (`SingleOrDefault(m => m.EndsWith(...))`, rolling back to `migrations[index - 1]`), never by
position, or the next migration breaks the test.

An ad-hoc `psql` check as the migrator needs the lift on **every** table it joins, not only the one
it aggregates: a joined `accounts` still forced filters to zero rows and makes "violations: 0"
vacuous. Select a non-empty count beside the violations query, and restore and verify
`relforcerowsecurity` afterwards, or stay forced and set `app.org_id` and `app.persona` per org.

A plain `INSERT … VALUES` into a forced table is deliberately out of scope — its `WITH CHECK` raises `42501` and aborts the migration at the mistake. Only statements RLS filters _silently_ are the hazard.

### Immutable tables (journal / audit)

`leasebook_app` has no UPDATE or DELETE grant on `journal_entries`, `journal_lines`, or `audit_events`. Migrations must never add such grants. Corrections are linked reversal entries; no mutation path exists by design.

---

## Query pattern selection

| Scenario                                  | Use                                        |
| ----------------------------------------- | ------------------------------------------ |
| Simple filter / join / projection         | EF LINQ (`db.Set<T>().Where(…).Select(…)`) |
| Window functions (`OVER`, `PARTITION BY`) | `db.Database.SqlQuery<T>($"…")`            |
| `FILTER (WHERE …)` aggregations           | `db.Database.SqlQuery<T>($"…")`            |
| Trigram similarity (`%>>`, `<->`)         | `db.Database.SqlQuery<T>($"…")`            |
| Full-text search                          | `db.Database.SqlQuery<T>($"…")`            |

### Raw SQL rules

```csharp
var rows = await db.Database.SqlQuery<RegisterRow>($"""
    SELECT
        je.id,
        SUM(jl.amount) FILTER (WHERE jl.account_class = 'asset') AS total_assets
    FROM journal_entries je
    JOIN journal_lines jl ON jl.journal_entry_id = je.id
    WHERE je.org_id = {orgId}          -- parameterized via FormattableString
    GROUP BY je.id
""").ToListAsync(ct);
```

- Use `$"…"` / `$"""…"""` (FormattableString) — EF parameterizes the interpolated values; this is not string concatenation and is SQL-injection safe
- Column aliases must be **snake_case** — the naming convention maps them automatically
- Raw SQL is only valid within the module that owns those tables (no cross-module raw SQL)
- The M5 reporting read-layer (ADR-016) is the sole sanctioned exception for cross-module SQL

---

## Index design

- Include `org_id` as the leading column on every index (queries always filter by org first)
- Add secondary columns in filter/sort order: `(org_id, entry_date DESC)` for a time-sorted register
- Partial indexes for hot filtered subsets: `WHERE status = 'uncleared'` on the clearance status column
- Trigram indexes (`gin(col gin_trgm_ops)`) for free-text search columns
- Never add an index speculatively — add it when a query plan shows a seq scan on a large table

---

## Background jobs and cross-org work

Background jobs must establish org context explicitly and fail closed if it's missing:

```csharp
// Process one org at a time, one scope (and therefore one transaction) each
foreach (var orgId in await GetActiveOrgIdsAsync(ct))
{
    await using var scope = root.CreateAsyncScope();
    var executor = scope.ServiceProvider.GetRequiredService<OrgScopedExecutor>();
    await executor.RunAsSystemAsync(orgId, "my-job", async () =>
    {
        // … do the work for this org …
    }, ct);
}
```

Never set the org context by hand in a job. `OrgContextCallSiteTests` fails the build on a second setter, and a hand-rolled `SET LOCAL app.org_id` without `app.persona` now reads zero rows anyway. `RunAsSystemAsync` states the org-wide `system` persona for you.

Never issue a cross-org query without enumerating orgs and scoping each transaction separately. A missing org context that returns empty rows silently is a bug — the job should throw.

The shipped reference implementation is `src/LeaseBook.Web/Jobs/InvariantSweepRunner.cs` (the nightly invariant sweep, ADR-001's first scheduled job). Follow its shape: it takes the **root** `IServiceProvider` and opens one DI scope per org, so each org gets its own `OrgScopedExecutor` transaction and org context — reusing a single scope across orgs would reuse a single transaction, and therefore a single `app.org_id`. Enumerating `orgs` itself is the one legitimate pre-context read (`orgs` is global-class: no `org_id`, no RLS, the org _is_ the isolation boundary); every read after it is org-scoped.

---

## Schema facts EF configuration doesn't show

- **`journal_lines.owner_id` has a real FK to `owners`** that `JournalLineConfiguration.cs` doesn't
  declare, so a corruption fixture inventing an owner id fails with `23503`. Don't infer a table's FK
  surface from its EF configuration alone.
- **Basis `both` on a single-sided line trips invariant I1 twice**, once per basis.

---

## Verification checklist for new tables

Before a migration PR is complete, confirm:

- [ ] `org_id NOT NULL` present
- [ ] `Rls.EnableOrgRls(…)` called in `Up()`
- [ ] `WITH CHECK` correct (not just `USING`)
- [ ] Persona gate left deny-by-default, unless a portal query needs the table. If it does, grant it
      with `Rls.ApplyPersonaGate` using a minimal, link-derived predicate, with an explicit
      `WITH CHECK`. Add the predicate to `SchemaGuardTests`' grant table and a
      `PersonaIsolationTests` case
- [ ] `NUMERIC(14,2)` for any money column (no float)
- [ ] Leading `org_id` in at least one index
- [ ] Composite `(org_id, id)` FKs for any journal-dimension references
- [ ] `SchemaGuardTests` will pass — run
      `dotnet test --project tests/LeaseBook.Tests.Integration/LeaseBook.Tests.Integration.csproj --filter-class '*SchemaGuardTests'`
      to confirm
- [ ] `Down()` migration reverses the `Up()` completely
