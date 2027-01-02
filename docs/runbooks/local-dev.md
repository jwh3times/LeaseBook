# Runbook: Local development environment

- **Audience:** Contributors and maintainers
- **Status:** Living runbook; canonical development command reference
- **Owner:** Maintainers
- **Last reviewed:** 2027-01-02

## Prerequisites

- **Docker Desktop** running (Postgres runs in a container).
- **.NET 10 SDK** and **Node 26** (`.nvmrc` pins 26; the repo also builds on Node 22.14+).
- **Authorized maintainers:** 1Password desktop app and CLI for runtime-only injection of
  repository-specific local credentials. Public clones can use the safe Compose defaults.
- **OneDrive hazard:** this repo lives under OneDrive. OneDrive file locks intermittently break
  builds and Docker bind-mounts. Either move the repo outside OneDrive, or exclude `bin/`, `obj/`,
  `node_modules/`, `.vite/`, and `TestResults/` from OneDrive sync. If you see `EBUSY`/locked-file
  errors, this is the cause — do not retry-loop.

## The database and its three roles

Postgres 18 runs via `docker-compose.yml`. On first start, `infra/db/bootstrap.sql` creates the
`leasebook` database and three **purpose-separated** login roles. This separation is what makes
Row-Level Security a real boundary: RLS does not apply to a table's owner by default, so the role
that runs traffic must not be the role that owns the tables (see `AGENTS.md` → Organization Isolation).

| Role                 | Purpose                                                     | RLS                                | Dev password      |
| -------------------- | ----------------------------------------------------------- | ---------------------------------- | ----------------- |
| `leasebook_migrator` | Owns the schema; runs migrations only; never serves traffic | owner (bypasses unless FORCE)      | `dev_migrator_pw` |
| `leasebook_app`      | Runtime DML role used by the app                            | subject (FORCE ROW LEVEL SECURITY) | `dev_app_pw`      |
| `leasebook_ops`      | Read-only support / ad-hoc reporting                        | subject                            | `dev_ops_pw`      |

Superuser `postgres` password (dev): `dev_postgres_pw`. **All dev-only** — real credentials live
in Key Vault.

Default privileges are configured so every table the migrator creates automatically grants DML to
`leasebook_app` and SELECT to `leasebook_ops`. Append-only tables — `audit_events`, `journal_*`, the
property-ownership transitions, and the statement-delivery artifact/attempt/event tables among them —
additionally revoke UPDATE/DELETE in their migration.

The one exception to migrator-owns-everything is the `hangfire` schema, which `bootstrap.sql`
pre-creates owned by `leasebook_app`: Hangfire installs and upgrades its own tables at runtime, and
Postgres allows that only to their owner (ADR-001). It is the single place the runtime role holds
`CREATE`; it has none on the database or on `public`, and nothing in `hangfire` is org data or
EF-migration territory. Locally the schema stays empty — job scheduling is gated on `Jobs:Enabled`,
which is `false` everywhere except production, so no job server starts in dev, tests, or CI.

## Scripts

Cross-platform helpers in `scripts/` (`dev.ps1` for Windows/pwsh, `dev.sh` for POSIX):

| Command                      | Effect                                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `./scripts/dev.ps1 up`       | Start **Postgres and pgAdmin** (inner-loop dev — see "Two ways to run" below) and wait until Postgres is healthy |
| `./scripts/dev.ps1 down`     | Stop the containers, keep the data volume                                                                        |
| `./scripts/dev.ps1 reset-db` | Wipe the data volume (`down -v`) and re-bootstrap from scratch                                                   |
| `./scripts/dev.ps1 psql`     | Open `psql` inside the container as the migrator role                                                            |
| `./scripts/dev.ps1 app-up`   | Build + run the **whole product** in Docker (db → migrate → seed → app on :8082)                                 |
| `./scripts/dev.ps1 app-down` | Stop the full stack, keep the data volume                                                                        |
| `./scripts/dev.ps1 app-logs` | Follow the app container's logs                                                                                  |

Both `./scripts/dev.ps1 reset-db` and `./scripts/dev.sh reset-db` wipe the shared local volume.
Run the reset yourself or [explicitly approve the agent's request](../agents/workspace.md#dev-stack).

## Two ways to run

There are two distinct local modes, selected by Docker Compose **profile**:

1. **Inner-loop dev (default).** `dev.ps1 up` starts **Postgres and pgAdmin**, nothing else. You run
   the API on the host (`dotnet run --project src/LeaseBook.Web`, :5080) and the SPA via Vite
   (`npm run dev`, :5373, proxying `/api` → :5080). Fast edit/reload; this is the day-to-day
   developer loop.

2. **Full product in containers.** `dev.ps1 app-up` builds and runs the entire product — Postgres,
   schema migration, demo seed, and the app (SPA + API) — at **<http://localhost:8082>**. This is for
   demoing or sanity-checking the shipped artifact, not for fast iteration (each change needs a
   rebuild). Sign in with the seeded dev admin (below).

Both modes share the same `docker-compose.yml` and the same data volume; the difference is the
`full` profile. `docker compose up -d` starts the services with no `profiles:` entry, `db` and `pgadmin`; `docker compose --profile full up -d --build` adds `migrate`, `seed` and `app`.

## Builds, tests and the image

From the repo root. Integration tests use Testcontainers, so Docker must be running; local compose
is not required. The test projects are xUnit v3 on Microsoft.Testing.Platform, so filters use its
flags (their traps are in [local runs](../agents/local-runs.md#net-test-runs)):

```bash
dotnet test --project tests/LeaseBook.Tests.Integration/LeaseBook.Tests.Integration.csproj   # one project
dotnet test --project <proj> --filter-class '*OrgIsolationTests'                            # one class
dotnet test --project <proj> --filter-method '*Reads_under_an_org_context_see_only_that_orgs_rows'  # one method
```

The first build on a machine, or in a fresh image build, downloads the two Noto Sans CJK PDF fonts
(about 33 MB) and fails unless they match their pinned hashes, so it needs network access. Later
builds reuse a per-machine cache, which CI restores between runs; the
[PDF fonts README](../../src/LeaseBook.Web/Reporting/Fonts/README.md) says where it lives and how to
move it.

Regenerate the API client from `web/` with `npm run api:generate`; it emits the contract itself.

Build the image with `docker build -t leasebook .` and run it with `ConnectionStrings__Default` set.
The container serves the SPA and `/api` on internal port `8080`.

## Running the full product in Docker

```bash
./scripts/dev.ps1 app-up      # build images, start db→migrate→seed→app, wait for /api/health
# → browse http://localhost:8082, sign in as the seeded admin (see "Migrations and seed")
./scripts/dev.ps1 app-logs    # tail the app
./scripts/dev.ps1 app-down    # stop (keeps data; `reset-db` wipes it)
```

The preferred authenticated-maintainer path injects local pgAdmin credentials from 1Password into
the script's child process. The reference file belongs to the separately versioned private checkout
and contains `op://` references, never values:

```powershell
op run --env-file='./private/config/leasebook.local.env.op' -- `
  pwsh -File ./scripts/dev.ps1 app-up
```

```bash
op run --env-file=./private/config/leasebook.local.env.op -- ./scripts/dev.sh app-up
```

Authorized maintainers restore the private checkout itself with one command from the repository
root, which reads the repository locator from 1Password at run time and clones it into `private/`
(`scripts/bootstrap-private.mjs`; it is a no-op when `private/.git` already exists):

```bash
npm run bootstrap:private
```

The root command has no package dependencies. Before running web tasks in a fresh worktree, install
the locked web dependency tree separately with `cd web && npm ci`.

Once installed, update both the public checkout and the private companion from the public repository
root:

```powershell
npm run sync:main
```

The command requires both working trees to be clean, switches each to `main`, and fast-forwards it to
`origin/main`. It never stashes changes or creates merge commits. A missing private checkout is
skipped; use `npm run sync:main -- --skip-private` to update only the public repository
intentionally.

The public [`.env.example`](../../.env.example) documents the optional variable names and Compose's
safe local defaults.
Do not copy real credentials into a repository `.env` or transfer a plaintext `.env` between
computers. A public clone can omit the file entirely and use the defaults in `docker-compose.yml`.

The stack is five services wired by `depends_on` conditions so they start in the only safe order:

| Service   | Image / role                            | What it does                                                                                                                                                                            |
| --------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db`      | `postgres:18`                           | The database (always on, both profiles).                                                                                                                                                |
| `migrate` | `leasebook-migrator`, **migrator role** | One-shot. Runs an **EF migrations bundle** (built in the Dockerfile `migrator` stage) to bring the schema to the latest migration, then exits 0.                                        |
| `seed`    | `leasebook`, **app role**               | One-shot. `dotnet LeaseBook.Web.dll seed --org demo` — provisions the demo org + admin + directory + journal. Idempotent, so it runs every `up` and skips when already seeded. Exits 0. |
| `app`     | `leasebook`, **app role**               | Serves the SPA + `/api` on container port :8080, published on host :8082.                                                                                                               |
| `pgadmin` | `dpage/pgadmin4`                        | Browses the local database (always on, both profiles), once `db` is healthy. Published on loopback only, host :5250, since it runs without a login.                                     |

`migrate` and `seed` are **one-shot** containers: in Docker Desktop they show as **`Exited (0)`** once
the schema is current and the org is seeded — that is success, not a crash. The chain is
`db healthy → migrate done → seed done → app serving`.

Why a separate migrator image rather than migrating at app startup: schema changes must run as
`leasebook_migrator`, never the runtime `leasebook_app` role (that separation is what makes RLS a real
boundary — see Organization Isolation in `AGENTS.md`). The chiseled runtime image carries no SDK/`dotnet ef`, so
the `migrator` stage compiles a self-applying migrations bundle that connects as the migrator role.

Notes:

- **Port already in use?** Override with `LEASEBOOK_APP_PORT` (app) or `LEASEBOOK_DB_PORT` (db), e.g.
  `$env:LEASEBOOK_APP_PORT='8090'; ./scripts/dev.ps1 app-up`.
- **Opening the app from another device (a phone on the same network)?** Every port is published on
  loopback only. `$env:LEASEBOOK_APP_BIND='0.0.0.0'; ./scripts/dev.ps1 app-up` opens the app — and
  only the app: the database and pgAdmin stay on loopback, since pgAdmin runs without a login.
- **Rebuild after code changes:** `app-up` always passes `--build`, so re-running it picks up changes.
- **Auth across restarts:** the Data Protection keyring persists to Postgres in every environment
  ([ADR-041](../adr/ADR-041-durable-keyring-and-proxy-trust.md)), so auth/antiforgery cookies survive
  an app-container recreate — but not a `reset-db`, which drops the keyring with the rest of the
  schema. Sign in again after a reset. Wrapping the keys with a Key Vault key is deployment config
  (`DataProtection:KeyVaultKeyUri`) and is unset locally.
- The full stack is **dev-only** and uses the placeholder passwords from `infra/db/bootstrap.sql`. Real
  environments use Azure Flexible Server + Key Vault + managed identity (`infra/`).

## Connecting as each role

From the host (TCP, password auth — these connection strings live in the development configuration;
note the offset host port from the README port map):

```bash
# app role (runtime)
psql "host=localhost port=5632 dbname=leasebook user=leasebook_app password=dev_app_pw"

# migrator role (migrations / design-time)
psql "host=localhost port=5632 dbname=leasebook user=leasebook_migrator password=dev_migrator_pw"
```

Or inside the container (local socket, no password): `./scripts/dev.ps1 psql`.

Verify the app role can connect:

```bash
docker compose exec db psql -U leasebook_app -d leasebook -c "SELECT current_user;"
```

`leasebook_app` and `leasebook_ops` are subject to row-level security, so a session that reads
organization data must state **both** the organization and a persona, transaction-locally
([ADR-048](../adr/ADR-048-per-persona-row-level-security.md)). Without `app.persona`, every
org-scoped table returns zero rows without raising an error. The same applies to pgAdmin's query tool:

```sql
BEGIN;
SELECT set_config('app.org_id', '<org-uuid>', true),
       set_config('app.persona', 'staff', true);
SELECT count(*) FROM journal_entries;
COMMIT;
```

Use `staff` for support reads. The `tenant` and `owner` personas also need `app.user_id` and see only
what that user's active portal link grants. Never set these at session level. The migrator role
(`./scripts/dev.ps1 psql`) owns the tables but is still bound by `FORCE ROW LEVEL SECURITY`, so it
needs the same context to read org rows.

## Migrations and seed

Use `seed --org demo` only for local fixtures. The dedicated hosted demo has a separate
[operator provisioning command](../../infra/README.md#provision-the-hosted-demo) with a generated
administrator password and an invariant check inside the provisioning transaction. For a real
organization, use [account provisioning](#account-provisioning-and-recovery).

Restore the local tool manifest once (`dotnet tool restore`), then apply migrations as the
**migrator** role (the design-time factory uses `ConnectionStrings:Migrations`):

```bash
dotnet ef database update --project src/LeaseBook.Web --context AppDbContext
```

Add a migration the same way, from the repo root:

```bash
dotnet ef migrations add <Name> --project src/LeaseBook.Web --context AppDbContext
```

Seed the demo org (`Tarheel Property Group`) and its admin — idempotent, safe to re-run:

```powershell
$env:ASPNETCORE_ENVIRONMENT = "Development"   # loads the dev connection strings
dotnet run --project src/LeaseBook.Web -- seed --org demo
```

The dataset is `seed/demo-org.json` (ported from the prototype; the golden-file fixture from M1
on). The seeder creates the org and the admin user, then materializes the **directory** (M2 —
owners, properties, units, tenants, leases, bank accounts and org settings, reusing the journal's
dimension ids) and **replays the demo journal** (§C.8): provision the chart of accounts, post the
cutover BalanceForward, and post every Feb–Jun event through the real engine. The directory step
runs **before** the journal so every journal-dimension FK (ADR-008) has a target. The derived
ledgers reconcile to the cent against the dataset, now rendered with names (golden tests).
Re-running is idempotent (both steps skip if already seeded).

**Seeded dev admin — DEV ONLY:** `renee.calloway@tarheelpg.test` / `Tarheel-Trust-2026!`. MFA is
not enrolled. Use **Settings → Account security** to enroll; when admin MFA is enforced, sign-in
redirects to enrollment automatically. Real organizations use the operator command below; passwords
never live in the repo.

### Seeded fixture organizations

Operator verb options are strict: unknown or repeated options, missing option values, and incompatible
combinations fail with a usage error before the process attempts its first database call.

`seed --org <name>` is strict: an unknown name is an error, never a silent fall-through. Each
fixture serves a different job; all are idempotent and coexist in one database without moving each
other's figures.

| Org        | Command               | Shape & purpose                                                                                                                                     |
| ---------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `demo`     | `seed --org demo`     | The prototype-faithful showcase (20 units, golden-file fixture). Figures are sacred.                                                                |
| `cutover`  | `seed --org cutover`  | Empty org + banks + chart of accounts — the onboarding-wizard e2e fixture. No journal.                                                              |
| `load`     | `seed --org load`     | ~300 units / 12 months, PRNG-generated at fixed seed — performance fixture (`perf-probe`).                                                          |
| `scenario` | `seed --org scenario` | The all-scenario org: 5 owners / 11 units, cutover 2026-02-28 + four months (Mar–Jun 2026) exercising every posting template, workflow, and report. |
| `portal`   | `seed --org portal`   | Three resident and three owner logins across two organizations, with isolated ledgers, issued owner statements, and explicit identity links.        |

The **portal** fixture (`seed --org portal`) provisions two residents in one organization and a third
in another, with explicit identity links and journal activity posted through the accounting engine.
It does the same for owners: `owner-a@portal.test` and `owner-b@portal.test` share the residents'
organization, and `owner-c@portal.test` is in the other one.
Apply migrations first, then run it in the Development environment. Sign in at `/login`
as `resident-a@portal.test`, `resident-b@portal.test`, or `resident-c@portal.test`, using the
development-only password in `PortalSeeder.Password`. Resident A and C each see a $700 rent ledger
balance; Resident B sees $900. Each ledger includes a voided fee and its reversal. Sign-in lands at
`/portal/tenant`; direct staff navigation shows access denied. Account security and sign-out remain
available.

Owner logins use the same password and land at `/portal/owner`. Each owner has trust activity, a
disbursement and an issued statement whose PDF opens from the portal. Owner A also carries a tenant
deposit that the balance excludes, and a voided second disbursement. Staff pages and the tenant
portal show access denied to an owner.

Re-running the fixture leaves existing organizations intact, so a database seeded with an older
`portal` fixture keeps its original shape. To add missing logins such as the owners, follow the
[reset approval steps](#scripts), then apply migrations and re-seed the fixtures you need. Like
the other fixture seeders, it refuses Production. The credentials are synthetic, and production
invitations and enrollment are deferred. The browser suite requires this fixture alongside
`demo` and `cutover`.

The **scenario** org is provisioned post-sign-off through the real migration import path (opening
positions incl. an accrual≠cash delta, a pre-sign-off supersede, and a held-PM-fees position) and
posts only through the engine. It seeds four users — two PMAdmin (`admin@scenario.test`, and
`admin2@scenario.test` with TOTP enrolled on a deterministic committed key) and two PMStaff
(`staff@scenario.test`, `staff2@scenario.test`) — all with the documented dev passwords in
`ScenarioSeeder.cs`, so the PMAdmin/PMStaff boundary (reconciliation unlock, settings writes, the
compliance pack) can be exercised against a running host. March–May are reconciled and locked
(April was unlocked-with-reason and re-finalized); June is open with uncleared items. O-S1's May
statement is issued, and a May-dated maintenance recharge posted after it (voided June 1) makes
O-S1's June accrual statement show an itemized prior-period adjustment (ADR-045). Its figures
are hand-authored tripwires locked by `ScenarioGoldenTests` — treat them as sacred as the demo's.

## Checking the accounting invariants

The `check-invariants` verb exits 3 when a finished sweep found a violation, and with another
non-zero code when it could not finish. It sweeps the core correctness invariants:

| Id  | Assertion                                                                                     |
| --- | --------------------------------------------------------------------------------------------- |
| I1  | Every entry balances per basis                                                                |
| I2  | The trust equation holds per trust bank                                                       |
| I3  | PM-income isolation — no `pm_income` line carries an owner                                    |
| I4  | Deposit and prepayment liabilities are ≥ 0                                                    |
| I7  | Deposit attribution symmetry — a held deposit stays ≥ 0 per owner bucket, not just per tenant |
| I8  | Every event type posting an owner-attributed `owner_equity` line has a statement section      |
| I9  | `migration_clearing` nets to $0 per basis                                                     |
| I10 | Prepayment bank attribution — a held prepayment stays ≥ 0 per bank, not just per tenant       |
| I11 | Held PM fees stay ≥ 0 per bank, whatever drew them down: fee, transfer, processor fee, void   |
| I12 | Every finalized reconciliation nets to its own statement and stamped no line dated after it   |

**I5** and **I6** are not in that table and never will be: they are relational or conditional
assertions proven in the test harness rather than swept per-org — I5 is cash/accrual basis
convergence, I6 is a void and its reversal netting to zero. The migration-clearing check carried the
id I5 until 2026-09-09, which meant an operator paging on a swept "I5" could be sent to the
basis-convergence entry instead; it is I9 now, and `InvariantIdCollisionTests` fails the build if a
swept check takes a harness-reserved id again. The renumber was free because no alert rule keyed on
the id yet.

I8 is the odd one out: it asserts reachability rather than arithmetic. Money is never wrong when it
fires — an unmapped event type makes `StatementSectionMap` throw, so the affected statements refuse
to render rather than quietly omitting a line. It fires the day a new posting template credits owner
equity without a matching section. The verb owns only the operator surface — argument parsing, the console
report, the exit code — over a core it shares with the nightly sweep job (ADR-001), so what you
check by hand and what runs in production can never drift apart. With no `--org`, it checks every
org, which is the mode the nightly job runs in.

```powershell
$env:ASPNETCORE_ENVIRONMENT = "Development"
dotnet run --project src/LeaseBook.Web -- check-invariants --all          # every org
dotnet run --project src/LeaseBook.Web -- check-invariants --org demo     # one org (or a GUID)
dotnet run --project src/LeaseBook.Web -- check-invariants --org load     # the load fixture
dotnet run --project src/LeaseBook.Web -- check-invariants --org scenario # the all-scenario fixture
```

The accounting property suite (`LeaseBook.Tests.Accounting`) runs random valid event sequences
through the real engine. Its iteration count is the `LEASEBOOK_PROPERTY_ITER` environment variable
(default 20); CI and pre-merge runs raise it (e.g. `100`) for deeper coverage:

```powershell
$env:LEASEBOOK_PROPERTY_ITER = "100"; dotnet test --project tests/LeaseBook.Tests.Accounting/LeaseBook.Tests.Accounting.csproj
```

The accounting suite, `LeaseBook.Tests.Payments` and `LeaseBook.Tests.Tenancy` are also what
mutation testing reruns against each edit it makes to those two modules and to the
organization-isolation code. `node scripts/mutation.mjs payments --concurrency 4` runs it for one
module, and takes hours for Payments and a few minutes for `tenancy-kernel` or `tenancy-web`. [Mutation testing](../testing/mutation.md) owns
the commands, how to run part of a module, and what to do about a survivor.

## Capability state

The `capabilities` verb reads and writes platform capability state — feature flags, per-org
entitlements, and cohort membership. It is the **only** write surface for that state: there is no
endpoint and no screen, deliberately (ADR-028). Locally it runs like any other verb; in production it
runs as a Container Apps job, which the [diagnostics runbook](diagnostics.md) covers.

```powershell
$env:ASPNETCORE_ENVIRONMENT = "Development"
dotnet run --project src/LeaseBook.Web -- capabilities list                        # all flags
dotnet run --project src/LeaseBook.Web -- capabilities list --org demo             # + entitlements/cohorts
dotnet run --project src/LeaseBook.Web -- capabilities list --stale                # + age vs the 90-day window
dotnet run --project src/LeaseBook.Web -- capabilities flag enable  <capability>
dotnet run --project src/LeaseBook.Web -- capabilities flag disable <capability>
dotnet run --project src/LeaseBook.Web -- capabilities flag clear   <capability>  # remove override; restore cohort/default
dotnet run --project src/LeaseBook.Web -- capabilities grant  <capability> --org demo
dotnet run --project src/LeaseBook.Web -- capabilities revoke <capability> --org demo
dotnet run --project src/LeaseBook.Web -- capabilities cohort add    <capability> --org demo [--user <id>]
dotnet run --project src/LeaseBook.Web -- capabilities cohort remove <capability> --org demo [--user <id>]
```

Notes that bite:

- The capability name is validated against the **registry** (`Capabilities.All`), which is source
  code. A name the registry does not know is rejected at parse time — a row naming an unregistered
  capability would be inert, so the typo would look like a successful write and a feature that never
  turns on.
- Every mutation writes a `platform_audit_events` row in the same transaction, attributed to
  `LEASEBOOK_OPERATOR`. Outside Development, a mutation with that variable unset is **refused**;
  locally it falls back so the inner loop is not blocked.
- Test-fixture capabilities are refused by every mutating subcommand, `cohort` included.
- `flag disable` is an explicit kill and beats cohorts; `flag clear` removes that override so cohort
  state and then the registry default apply again.
- A user-level cohort add succeeds only when the user exists in the explicitly named org. Removal
  remains available for stale rules after a user has been deleted.
- `list` never mutates and is never refused.

## Measuring read-path latency

`seed --org load` provisions a ~300-unit synthetic org, and the `perf-probe` verb measures
p50/p95/p99 on the four money-critical read paths — tenant ledger, dashboard, bank register, and
owner statement — against a **running** host, exiting non-zero when p95 misses the 300 ms budget. Seed and start the host first, then probe from a second
shell:

```powershell
$env:ASPNETCORE_ENVIRONMENT = "Development"
dotnet run --project src/LeaseBook.Web -- seed --org load                 # once; idempotent
dotnet run --project src/LeaseBook.Web -- perf-probe                      # against a running host
```

[`docs/perf.md`](../perf.md) owns the method, the flags, and the recorded numbers.

## Standalone website preview

From `web/` with Node 26 and `npm ci`, run `npm run site:build` and then
`npm run site:preview`. Open <http://127.0.0.1:4373>. Stop the SPA preview first because the two
use the same port. The static preview serves `web/site/dist/`. The customer
application, database, credentials and mail service are unnecessary. The build does not publish.

With Playwright Chromium installed, stop any preview on port `4373` before running
`npm run site:test`. The test command builds and serves the preview itself.
It checks navigation at phone and desktop widths and rejects unexpected network requests.
The static preview keeps inquiries closed. The same test command runs the website Worker in
a local Cloudflare runtime. The Worker tests verify that a valid submission reaches neither
the queue nor a mail service in email-only mode and that the enabled form queues the same request.
The browser tests check keyboard access to the email link and the adjacent privacy notice
at phone and desktop widths. The tests use
synthetic requests and simulated failures without publishing, sending mail or calling a live
challenge service.

The offline browser rehearsal switches the apex from a stand-in for the previous application
to the Worker and back. It checks the two redirect hops, a failed inquiry and the restored route.
Only HTTPS requests for `leasebook.io` and `www.leasebook.io` belong on this Worker. Keep
`demo.leasebook.io` on its independent application route. The Worker redirects the www root and
exact staff bookmarks to the apex. At the apex those bookmarks lead to a fixed demo login.
Queries, account links, record links and unknown paths return 404. Use the test command above
to verify routing changes. The static preview alone bypasses these rules.

The Worker tests also run a local edge with the Worker ahead of its static assets on those two
hosts, beside stand-ins for the previous application and the demo. They check every approved
bookmark and refused link, and confirm that the stand-in demo, asked at its own address, reports
the same records before, during and after a switch that is undone. A browser then follows the real
redirects to confirm that the fragment and referrer stay behind. Evidence from the hosted demo is
still the operator's to collect.

Before any live change, separately approve the independent demo and the website cutover. Complete
the [preflight](#checking-readiness-before-the-first-website-switch) below, check DNSSEC and mail
records again afterwards, and verify both hosts externally. Restore the saved routing if those
checks fail. Local results cannot establish hosted acceptance.

### Checking readiness before the first website switch

The preflight compares two JSON files that the operator fills in: a saved baseline and fresh
observations. It changes nothing, makes no network requests and gives no approval. From `web/`, run
`npm run site:preflight -- baseline.local observed.local`. It prints `passed`, or `refused` with the
name of every record that stops the switch, and exits with an error on a refusal. It never prints a
recorded value, so the result can go in the deployment record. It trusts what was recorded: a wrong
value copied into both files passes, and only the operator can judge whether a job state or access
rule is healthy.

1. **Create the files in restricted storage.** Only the owner and the rollback operator should have
   access. Git ignores `*.local`, but that alone does not protect a file, so keep both outside the
   checkout and pass their full paths. Start each file as `{}` and run the command. The refusal lists
   every record to collect. `web/site/preflight.test.mjs` holds a complete synthetic pair that shows
   the form. Never copy its values.
2. **Save the baseline** from the provider's settings: `savedAt` and, under `settings`, the addresses,
   ownership records, routes, Worker versions, proxy modes, certificate bindings with expiry, DNS
   lifetimes and both destinations. Save each redirect rule with its hosts, priority, enabled state,
   target and status, so that it can be put back. For a lifetime the provider calls automatic, record
   the seconds an authoritative answer gives. Record empty `routes`, `workers` or `rules` as `[]`,
   `{}` and `[]`. Under `dns`, save the NS, DS, DNSKEY, MX, SPF, DKIM (every active selector) and
   DMARC answers. Under `demo`, save its binding, revision, access rule, books digest, job state and
   statement digest.
3. **Check certificate renewal.** From an external network, read the expiry date each host presents
   and record it. Cloudflare starts renewing its
   [90-day certificates 30 days before expiry](https://developers.cloudflare.com/ssl/reference/certificate-validity-periods/).
   With less than that left, find out why renewal has not happened. The preflight refuses a
   certificate with 14 days or less.
4. **Compare expected use with the account.** The Worker runs ahead of its assets, so every page,
   image, font and script counts as a Worker request. Multiply the requests in one visit by the
   busiest expected day and allow for crawlers. Under `capacity`, record that against what the
   [account's limits](https://developers.cloudflare.com/workers/platform/limits/) leave after its
   other Workers, with CPU milliseconds per request and the number of files in `dist/`.
   `monthlyCost` must be `0`. Take any charge to the owner before provisioning.
5. **Observe again within 24 hours of the switch.** Set `observedAt` and read the same `settings` and
   `demo` records afresh. Ask an authoritative server for the DNS records, but take DS from the parent
   zone's server, which is the one that holds it. Ask two external validating resolvers for all of
   them, recorded as `first` and `second`, and set `validated` only when the resolver reports
   authenticated data (the `ad` flag in `dig`). Under `reachable`, record whether both destinations
   and the demo respond. Under `accepted`, record when the demo and each mailbox check were accepted,
   within the last 90 days.
6. **Record the lasting plan** under `planned`: the website's `routes`, its `bindings`, whether the
   Worker runs before its assets (`workerFirst`), whether the application still answers unmatched
   hostnames (`applicationFallback`) and what is logged. List every redirect rule under `rules`, with
   those on the apex or `www` turned off. Name every live route on those hosts under `removedRoutes`,
   copied exactly: a more specific one left behind would still reach the application.
7. **Stop on a refusal.** Explain each named record, correct its cause and observe again. Save a new
   baseline only for a change the owner understands and accepts, such as a renewed certificate. Keep
   the baseline that passed for the rollback, and request approval for the switch separately.

### Preparing and checking a website package

Run these commands from `web/` after `npm ci` and installing Playwright Chromium. Keep port
`4373` free during the build. Use new output paths for every run.

1. Run `npm run site:package -- build website.local`. This reads the website sources and tests
   from the current Git commit, ignoring local edits. It builds once and runs the Worker, preflight
   and browser suites on a separate copy of the packaged modules and static files. CI exercises
   the same process in temporary storage. Keep the local package in restricted storage.
2. Record the printed SHA-256 `id`, source revision and UTC build time separately in the trusted
   review record. The digest identifies the whole file including its test evidence. A digest
   supplied alongside an untrusted download cannot establish who tested it.
3. Run `npm run site:package -- verify website.local ID review.local` using the recorded ID.
   This verifies the evidence and extracts `worker.mjs`, `delivery.mjs` and `dist/` without
   rebuilding. Use those bytes for review and verify the same ID again before publication.
   Once 30 days have elapsed since build, rebuild, retest and repeat review and approval.
   None of these commands host, approve or publish a site.

### Keeping a recovery copy

When recording a deployment, save its public settings in a separate JSON file such as
`config.local`. For example, `{"contact":"email-only","compatibilityDate":"2026-06-01","workerFirst":true}`.
Use the deployed compatibility date and contact mode (`closed` or `email-only`).
Keep credentials and provider bindings outside the package and the recovery record.

Run `npm run site:package -- retain website.local ID config.local deployed.local` while the
package is eligible. Keep each archive separately from the candidates and record its printed
`pin` with the deployment. To retrieve that version even after expiry, run
`npm run site:package -- recover deployed.local PIN rollback.local`. Check the returned
configuration and original ID against the deployment record. Recovery extracts files locally
and leaves the original expiry intact.

### Website runtime settings

The Worker entry point is `web/site/worker.mjs`. It must run before static assets (`ASSETS`).
Only after mailbox verification and separate approval, `OPEN=yes` exposes direct email and
enables the form with the `INBOX` queue producer, `Limit` Durable Object, Turnstile `SITE_KEY`
and server-only `SECRET`, plus the delivery bindings below. Remove the producer binding to
keep only direct contact available. Leave the consumer and event handler running to drain work.
Per IP, `CHALLENGE_AFTER` defaults to 3 attempts and `MAX_ATTEMPTS` to 20 in ten minutes.
`MAX_PER_EMAIL` defaults to 3 distinct requests per address. Each request reserves its own slot
for `EMAIL_WINDOW_MS` (one hour by default). Within that window, an identical retry reuses the
reference. Never log submission bodies.

The same Worker consumes `INBOX`. Bind the `Delivery` Durable Object by reference. Configure
queue retention at seven days with no longer-lived copies. Monitor consumer failures and queue
age independently so a stopped consumer cannot silently exhaust retention. Use a verified
website-only `WEBSITE_FROM`, restricted Resend `WEBSITE_KEY`, signing secret `WEBHOOK_SECRET`
and a separate HTTPS `ALERT_URL` secret accepting JSON with reference, kind and reason.
Subscribe `/api/mail-events` to delivery, delay, failure, bounce, complaint and suppression events.
Keep provider suppression enabled and tracking disabled. Use simulated endpoints locally.

Provider acceptance starts the wait for signed delivery confirmation. The Worker retries temporary
failures with separate keys for the inquiry and receipt, stopping before the provider's 24-hour
deduplication window closes. Investigate alerts by reference. Use the private operator binding
only for recovery, never expose it as a website route. Delivery clears the inquiry, with only
the recipient kept if the receipt still needs sending. Undelivered requests escalate on day six
and expire on day seven. Content-free diagnostics expire after 30 days from intake.

For unconverted correspondence, run `node site/mailbox-review.mjs 2026-12-19` from `web/`,
substituting the last meaningful contact date. Review deletion in the mailbox on the printed
date (12 calendar months later). Respect holds and verified deletion requests. Converted
correspondence follows customer records policy. The command reads no mailbox and deletes nothing.

Use only screenshots from disposable synthetic books in `web/site/public/screens/`. Review each
capture for development overlays and sensitive information before replacing an image.

## End-to-end (Playwright) + a11y

The Playwright e2e suite runs against a live seeded host. Before your first run, install the
Chromium browser once:

```bash
npx playwright install chromium
```

The suite changes the database it runs on: it signs the cutover organization off, reconciles and
locks a month, clears a register line, moves an owner's figures and runs rent. A second run on the
same database fails on all of that. So run it on a fresh copy each time, from `web/`, with no host
already running on `:5080`:

```bash
npm run e2e:fresh                    # full suite, on a fresh copy
npm run e2e:fresh -- a11y.spec.ts    # Playwright arguments go after --
```

`npm run e2e:fresh` runs `scripts/e2e-db.mjs`. It builds `leasebook_e2e_template` once, migrated and
seeded with `demo`, `cutover`, `portal` and `scenario` as CI seeds them, in about 40 seconds. Before
each run it recreates `leasebook_e2e` from that template in a few seconds, and Playwright starts its
host on the copy. The development database `leasebook` is not touched, so nothing here needs
`reset-db`. The template rebuilds itself when a migration, a seeder or the bootstrap SQL changes.
After changing code a seeder runs through, such as a posting template, rebuild it by hand:

```bash
node scripts/e2e-db.mjs reset --rebuild   # from the repo root
node scripts/e2e-db.mjs drop              # remove both databases
```

`reset` on its own recreates the copy without running anything, for pointing a host or
`npm run e2e:coverage` at it: set `ConnectionStrings__Default` to the connection string in
`src/LeaseBook.Web/appsettings.Development.json` with `Database=leasebook_e2e`.

To run on the development database instead, with `npm run e2e`, it needs the `demo`, `cutover`, and
`portal` fixtures (the a11y spec checks `/onboarding` on the cutover org, the tenant portal with a
resident login, and the owner portal with an owner login). Seed `scenario` beside them, as CI does:
it is the organization new money scenarios drive ([End-to-end scenarios](../testing/scenarios.md)),
and no spec written before the catalogue uses it yet. That works once per seed:

```powershell
$env:ASPNETCORE_ENVIRONMENT = "Development"
dotnet run --project src/LeaseBook.Web -- seed --org demo
dotnet run --project src/LeaseBook.Web -- seed --org cutover
dotnet run --project src/LeaseBook.Web -- seed --org portal
dotnet run --project src/LeaseBook.Web -- seed --org scenario
```

Then start the API and SPA (inner-loop mode), and run the suite from `web/`:

```bash
npm run e2e                          # full suite
npm run e2e -- a11y.spec.ts          # a11y gate only
```

The a11y spec (`a11y.spec.ts`) asserts zero WCAG 2 AA violations on every routed page, and on the
⌘K command palette opened over real results — a surface no route reaches, so it is scanned
explicitly, as are the refund-check and check print settings dialogs. One rule is deferred, with its rationale inline in `a11y.spec.ts`: `nested-interactive`
on `/operations`. The spec uses `@axe-core/playwright`. The scan covers both the light and dark
themes on the default accent; the full accent×density matrix remains out of scope. It runs before
`m7-onboarding` in file-discovery order, so the cutover org's `/onboarding` route is still empty when
the a11y scan hits it — this is intentional and requires no special sequencing on your part.

CI runs the full suite in an `e2e` job (see `.github/workflows/ci.yml` and ADR-022).

`npm run e2e:coverage` runs the same suite and records what it reaches: the host's code by module,
the web source by area, and the API routes. It starts its own host under a coverage collector, so
stop a running one first. [Test coverage](../testing/coverage.md) owns the method, the commands for
the .NET and web unit suites, and the baseline figures.

Every test ends its title with a `@scenario:<id>` tag that names an entry in
`web/e2e/scenario-catalogue.json`. `npm run e2e:coverage` also checks each scenario against what its
tests posted and called, then runs `check-invariants --all`; it reads the journal through `psql`
inside the `leasebook-db` container (set `E2E_DB_CONTAINER` for another).
[End-to-end scenarios](../testing/scenarios.md) owns the catalogue, the checks and how to add a
scenario.

### Visual regression

A handful of high-value UI states are guarded by pixel baselines via Playwright's
`toHaveScreenshot`, wrapped in the `visualSnapshot()` helper (`web/e2e/helpers.ts`). These
assertions are **CI-only**: the helper no-ops unless `process.env.CI` is set, so they never run
on a local (Windows) `npm run e2e` — baselines are Linux (`*-chromium-linux.png`), committed under
`web/e2e-snapshots/`, and gate exclusively in the Ubuntu `e2e` job (ADR-023).

- **Add a snapshot:** call `visualSnapshot(target, 'name.png')` at the state (a `Page` for a
  full-page shot or a `Locator` for an element); mask any wall-clock-relative region.
- **Create / update baselines:** run the **Update visual baselines** GitHub Action
  (`.github/workflows/update-visual-baselines.yml`) on your branch — it regenerates the Linux
  baselines and commits them to `web/e2e-snapshots/`. Do not hand-generate baselines on Windows
  (the OS renders differently). After it commits, re-run the `e2e` check (a GITHUB_TOKEN push does
  not auto-trigger CI — push any commit) to confirm the gate is green. Note: a `workflow_dispatch`
  workflow is only dispatchable once its file is on `main` (a GitHub constraint), so the **initial**
  baseline set (before this workflow first merged) was seeded by committing the `-actual.png` images
  the failing `e2e` run rendered — the same Linux output the workflow would produce.
- **Review a failure:** download the `playwright-report` artifact from the failed `e2e` run and
  inspect the diff image; if the change was intended, re-baseline via the workflow.

## Portal invitations and the local test inbox

[ADR-049](../adr/ADR-049-portal-invitations-and-enrollment.md) owns the enrollment policy. Apply the
latest migrations, seed the demo organization and run the API in `Development` with Vite as above.
No real email is sent. The delivery worker runs only in the Development web host, never in a seed,
migration or OpenAPI process. Management and acceptance are disabled outside Development.

1. Sign in as a PM admin or staff member. Open a tenant ledger or owner detail page and find
   **Portal access**. Confirm the intended person and record before entering an invitation address.
2. Choose **Send invitation**. The invitation expires after 72 hours. Its delivery status is
   separate from whether the invitation is pending, accepted, replaced or cancelled.
3. Choose **Open test inbox**, then **Refresh inbox** if the worker has not stored the message yet.
   Copy the recipient link into a separate private browser session; the staff session cannot accept
   a recipient's invitation. The inbox lives outside static files under the current user's local
   application-data directory, in `LeaseBook/portal-test-inbox/<org>/<invitation>.json`.
4. New recipients choose a name and password, accept, then sign in normally. Existing recipients
   sign in with their existing password and MFA before accepting. An incompatible account or a
   different financial-record history is refused; an invitation is not an account-recovery tool.
   The link is removed from the address bar. If the recipient refreshes before accepting, reopen
   the original link; it is deliberately not retained in browser storage.
5. On the manager's page, **Replace invitation** invalidates the old link and creates a new one.
   **Cancel invitation** prevents acceptance. **Retry test delivery** retries a failed local write.
   If delivery fails repeatedly, check local application-data write access and the configured base
   URL, then retry; exception text and invitation secrets are not published to the audit log.
6. **Revoke access** requires confirmation and takes effect on the recipient's next portal request,
   including an existing session. It also cancels pending invitations for that account and target.
   A deliberate new invitation can restore the same historical relationship.
7. In **Settings → Portal permissions**, an admin can turn off **Allow staff to manage portal
   invitations and access**. Admins retain access. The server rechecks the setting on each mutation.

`PortalEnrollment__BaseUrl` optionally changes the trusted origin used in links; the default is
`http://localhost:5373`, the SPA's inner-loop address in the [port map](../../README.md#port-map).
Never infer that origin from an incoming Host header. A real provider, authorized live recipients
and production enrollment require later delivery engineering and deployment acceptance.

## Account provisioning and recovery

[ADR-043](../adr/ADR-043-account-security-lifecycle.md) owns the account-security lifecycle.
The `accounts` verb runs in the foreground, opens no HTTP listener, and uses the runtime database
connection and durable keyring. Apply migrations before running it. It creates a new, empty
organization and a PMAdmin account; the administrator then enrolls MFA and uses import-first
onboarding. It never imports the fixture credentials or financial data.

Run from the repository root (initial password on standard input from a secure password source):

```bash
<secure-password-source> | dotnet run --project src/LeaseBook.Web -- accounts create-admin \
  --org-name "Organization name" --email "admin@example.com" --name "Administrator"
```

Replace `<secure-password-source>` with the approved password manager's stdout command. The password
must meet the Identity policy: at least 12 characters, upper and lower case letters, a digit, and a
symbol. Do not put a password in command arguments, shell history, a committed file, or terminal logs.
The command prints the new organization id, not the password. It marks the email confirmed without
sending verification or invitation email. Verify the administrator's address independently and deliver
credentials securely. In production, execute from the approved VNet-connected operator environment
with its configured runtime database connection and Key Vault identity; provisioning that access
remains an operator step.

Users manage passwords and MFA at `/account/security`, reachable even before required enrollment.
Save the ten recovery codes in a password manager or another secure location when they are shown.
Each code works once, after the password step at login. Recovery codes are not displayed again.

For a lost authenticator, use a saved recovery code to sign in. To replace the authenticator, an
operator must independently verify the account holder's identity and organization and record that
verification in the confidential operations record. Then run:

```bash
dotnet run --project src/LeaseBook.Web -- accounts reset-mfa \
  --org "<organization-uuid>" --email "admin@example.com" --identity-verified yes
```

The confirmation flag records the operator's explicit choice; it does not perform identity
verification. Reset invalidates existing sessions, the old authenticator key, and all recovery codes.
The administrator signs in with their password and enrolls a replacement authenticator. Reset does
not recover a forgotten password; no forgotten-password or operator password-reset command is supplied.
Escalate that case to the maintainer for an approved recovery procedure. Account
creation, enrollment, password change, and reset write attributed `account-security` audit events
without storing passwords, keys, or recovery codes in the audit payload.
