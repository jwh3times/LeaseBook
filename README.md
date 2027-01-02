# LeaseBook

**Property-management software for small residential operators, built around correct trust accounting.**

LeaseBook is a modular monolith for managing owners, properties, tenants, and the money that flows
between them. Its differentiator is correctness: a true double-entry accounting engine that keeps
landlord (owner) funds, tenant deposits, and management income strictly separated at the data-model
level — the way fiduciary trust accounting for residential property management is supposed to work.

![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)
![.NET](https://img.shields.io/badge/.NET-10-512BD4.svg)
![React](https://img.shields.io/badge/React-19%20%2B%20TypeScript-61DAFB.svg)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-336791.svg)

> **Status: pre-release, under active development.** The foundations, trust-accounting engine, directory,
> the tenant ledger action hub, banking & reconciliation, owner statements & reporting, bulk operations,
> the migration toolkit, and read-only tenant and owner portals are implemented and tested; a compliance
> and hardening pass toward beta is underway. Not yet deployed for production use.

---

## Why it exists

Most property-management tools treat trust accounting as a reporting concern — a filter applied after
the fact. That is how owner money and management income get commingled, how a security deposit gets
recognized as income before it should, and how a month's books stop tying out. LeaseBook takes the
opposite approach: **correctness is structural, not cosmetic.**

- **Owner income is isolated from management income at the data-model level**, never by a report filter.
  No management-fee entry is reachable by an owner-statement query.
- **Deposits and prepayments are liabilities until applied.** Income is recognized only on application —
  identically in cash and accrual modes.
- **Ledgers are append-only.** Corrections are linked reversal entries; posted rows are never updated or
  deleted (the runtime database role has no `UPDATE`/`DELETE` grant on the journal). Every entry carries
  an actor and a full audit trail.
- **The trust equation holds continuously**: for every operating trust account and
  security-deposit trust account,
  `book balance = Σ owner equity + Σ deposit liabilities + held management fees`. It is tested on every
  posting and swept by an invariant checker.
- **Money is `decimal` / `NUMERIC(14,2)` end to end** — never floating point.

These rules are enforced by the database, the posting engine, and a property-based + golden-file test
suite — not by convention. See [`docs/accounting.md`](docs/accounting.md) for the plain-English model.

---

## What's implemented

| Area                             | Capability                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Foundations**                  | Email/password auth with TOTP MFA, role-based authorization, Postgres row-level security as the organization-isolation boundary, an append-only audit log, a ported design system, and CI.                                                                                                                                                                                               |
| **Trust accounting engine**      | Double-entry journal with dual-basis (cash/accrual) posting templates per business event, a single write path, linked void/reversal, accounting periods, and a continuously-tested invariant suite that also runs as a nightly sweep.                                                                                                                                                    |
| **Directory**                    | Owner, property, and tenant lists and detail pages — with units and lightweight lease records surfaced in context — full-text search, a ⌘K command palette, and a live dashboard with all-owner ending balances.                                                                                                                                                                         |
| **Tenant ledger action hub**     | Record a payment or charge in place (≤ 3 interactions), collect/hold/apply deposits and prepayments, void with a linked reversal and a per-entry audit drawer, staff-only internal notes kept off owner statements and portals, refund checks for held deposits and prepaid credit printed on pre-printed or blank check stock, and a filterable, CSV-exportable running-balance ledger. |
| **Tenant portal**                | Tenants view their own rent ledger and balance through an explicitly linked account, with account security and sign-out. Access is checked on every request; payments and production enrollment remain future work.                                                                                                                                                                      |
| **Owner portal**                 | Owners view their balance held in trust, disbursements, trust activity, and the PDFs of statements issued to them, through an explicitly linked account. Read-only; access is checked on every request.                                                                                                                                                                                  |
| **Banking & reconciliation**     | A bank register and clearance layer projected from the immutable journal, reconcile-in-place to $0 with finalize + per-account period lock and an immutable reconciliation report, and CSV statement import with auto-match and de-duplication.                                                                                                                                          |
| **Owner statements & reporting** | Per-owner statements (per property or consolidated) with a structural statement-to-ledger tie-out that blocks issuance on any variance and a computed fiduciary-integrity panel, a filterable report catalog rendered to print-grade PDF (QuestPDF) or CSV, and a one-click trust compliance pack for a fully reconciled period.                                                         |
| **Bulk operations**              | Preview-confirm-post rent charge, late-fee, and owner disbursement runs — idempotent, reviewable before posting, and recorded as auditable runs. Late-fee policy is configurable per organization with per-lease overrides, inside the automatically-applied statutory cap.                                                                                                              |
| **Migration & onboarding**       | Tolerant AppFolio CSV import with balance-forward opening postings (including un-swept management fees held in trust), pre-sign-off correction of an already-posted opening figure, a hard verification sign-off gate that blocks go-live until imported totals tie, and an import-first onboarding wizard.                                                                              |

On the roadmap: a compliance and hardening pass toward beta (accessibility, security, performance,
and live deployment), alongside further Phase 2 work: online payments, production tenant and owner
enrollment, and lease/maintenance workflows. See [`docs/ROADMAP.md`](docs/ROADMAP.md) for the public product direction.

---

## Architecture

LeaseBook is a **modular monolith**: one ASP.NET Core host composes a set of independent module
projects. Modules reference only a shared kernel; cross-module reads go through consumer-owned ports
implemented by thin host adapters, so each module stays extractable.

```text
ASP.NET Core host (LeaseBook.Web)
├─ Modules.Accounting    journal, accounts, posting templates, periods  — the core
├─ Modules.Directory     orgs, owners, properties, units, tenants, leases-lite
├─ Modules.Banking       register, import, reconciliation
├─ Modules.Reporting     statement engine, report catalog, PDF/CSV
├─ Modules.Operations    bulk runs: rent, late fees, disbursements
├─ Modules.Capabilities  feature flags, entitlements, cohorts
├─ Modules.Payments      simulated payments (dev only), refund checks
├─ Modules.Migrator      data-import toolkit
└─ SharedKernel          Money, ids, CQRS spine, organization context, result types
```

Key design decisions (each recorded as an ADR in [`docs/adr/`](docs/adr)):

- **Double-entry journal as the source of truth.** Tenant ledgers, owner ledgers, bank registers, and
  statements are all read-model projections of the journal — never independently maintained state.
  Business events (`RentCharged`, `PaymentReceived`, `DepositApplied`, …) post through balanced,
  per-basis templates so each accounting basis is a _query_, not a transformation.
- **PostgreSQL row-level security is the security boundary.** Every organization-scoped table carries an `org_id`
  column with a `FORCE ROW LEVEL SECURITY` policy; organization context is set per-transaction with
  `SET LOCAL app.org_id`. Inside an organization, a deny-by-default persona gate confines the tenant
  and owner portals to rows explicitly granted to them. EF Core global query filters are ergonomics
  layered on top, not the boundary.
  Three database roles separate schema ownership, runtime DML, and read-only access.
- **CQRS with vertical slices.** Commands and queries dispatch through a small hand-rolled `ISender`
  with a validation/telemetry decorator pipeline (no MediatR/AutoMapper). Endpoints are minimal APIs
  only — bind → dispatch → `TypedResults`.
- **Generated, type-safe API client.** Hey API generates the SPA's named TypeScript models and fetch
  SDK from the host's OpenAPI document, so the frontend and backend contracts cannot silently drift —
  a CI gate regenerates the client from a build-time copy and fails if the committed client is stale
  (ADR-012, ADR-030).

---

## Tech stack

| Layer      | Technology                                                                                                      |
| ---------- | --------------------------------------------------------------------------------------------------------------- |
| Backend    | C# / .NET 10, ASP.NET Core minimal APIs, EF Core + Npgsql                                                       |
| Database   | PostgreSQL 18 (row-level security, `NUMERIC` money)                                                             |
| Frontend   | React 19 + TypeScript 7, Vite, TanStack Query, Hey API generated client                                         |
| Validation | FluentValidation (one validator per slice)                                                                      |
| CSV / PDF  | CsvHelper (imports/exports) · QuestPDF (statement, report and check PDFs)                                       |
| Jobs       | Hangfire on PostgreSQL storage (nightly trust-invariant sweep)                                                  |
| Telemetry  | OpenTelemetry                                                                                                   |
| Testing    | xUnit v3 on Microsoft Testing Platform v2, Shouldly, Testcontainers, CsCheck (property-based), Playwright (e2e) |
| Infra / CI | Docker, Azure Container Apps + Bicep (`infra/`), GitHub Actions                                                 |

---

## Repository layout

```text
.
├─ src/                     backend: host + module projects + shared kernel
├─ web/                     React + TypeScript SPA (Vite), with app browser tests in web/e2e
│  └─ site/                 standalone website, its Worker, the switch preflight and their tests
├─ tests/                   xUnit test projects organized by module and test altitude
├─ infra/                   Bicep modules and environment parameters
├─ docs/                    architecture, accounting, ADRs, product scope, runbooks, and roadmap
├─ scripts/                 local dev helpers (dev.ps1)
├─ seed/                    committed fixture-org seed assets (demo, cutover, scenario)
├─ Dockerfile              production image (serves the API and built SPA on one port)
├─ docker-compose.yml      local Postgres + optional full-product profile
└─ LeaseBook.slnx          the solution
```

> A confidential `private/` checkout (product planning and design sources) is intentionally
> **gitignored by this public repository** and absent from public clones. Authorized maintainers may
> restore it from a separately versioned private source whose locator is kept outside this repository;
> nothing in it is required to build, run, or test the application.

---

## Getting started

### Prerequisites

- **.NET 10 SDK** (`global.json` pins `10.0.100`)
- **Node.js 26** (see `web/.nvmrc`)
- **Docker** — for local PostgreSQL and the Testcontainers-based integration tests

### Run it locally

The fastest path to a running product is the full Docker flow (database → migrate → seed demo data → app):

```bash
./scripts/dev.ps1 app-up      # builds and runs everything → http://localhost:8082
```

Sign in to the seeded demo organization with the development credentials printed by the script. When
you're done: `./scripts/dev.ps1 app-down`.

### Develop against the codebase

For the split backend/frontend inner loop, database lifecycle, migrations, seeding, invariant checks,
and the complete verification command set, follow the
[local-development runbook](docs/runbooks/local-dev.md). That runbook owns development commands; this
README keeps only the fastest product startup path and the authoritative port map.

### Port map

Every port the project binds, and where each is configured. The inner-loop API and the containerized
app deliberately use **different** ports (`5080` vs `8082`) so both can run side by side. Host ports
(`5373`/`8082`/`5632`/`5250`) are offset from the defaults so the stack coexists with other local
projects. Only host-side ports move; container ports (and the Azure image) never change. Every
Compose port is published on loopback (`127.0.0.1`) only; the app alone can be opened to the network,
with `LEASEBOOK_APP_BIND`.

These ports are LeaseBook's local allocation: slot 2 of a shared scheme (Vite `5373`, preview `4373`,
Postgres `5632`, test/e2e Postgres `5633`/`5634` reserved, pgAdmin `5250`, app container `8082`), plus
the fixed ports `5080`, `4010`, `5090`, `5390` and `4242`. A new local port (a stub, inspector or extra
test host) takes the lowest unused number in the private block `41200`–`41299`. Vite runs with
`strictPort`, so a busy port is an error rather than a silent move. On the maintainer's Windows machine
the map of every local project's ports is `C:\dev\PORTS.md`.

**Inner-loop development** — backend and frontend on the host, Postgres in Docker (`./scripts/dev.ps1 up`):

| Port   | Service                                         | Configured in                                                                                                                                   |
| ------ | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `5373` | Vite dev server (SPA); proxies `/api` → `:5080` | `web/vite.config.ts` · `web/playwright.config.ts`                                                                                               |
| `4373` | SPA or website preview                          | `web/vite.config.ts` (`preview.port`) or [`npm run site:preview`](docs/runbooks/local-dev.md#standalone-website-preview) in `web/package.json`  |
| `5080` | .NET API / host (`dotnet run`)                  | `src/LeaseBook.Web/Properties/launchSettings.json` (`http` profile) · proxied from `web/vite.config.ts` · `web/playwright.config.ts` (`--urls`) |
| `5632` | PostgreSQL (Docker, published to the host)      | `docker-compose.yml` (`db`) · connection strings in `appsettings.Development.json`                                                              |
| `5250` | pgAdmin (Docker)                                | `docker-compose.yml` (`pgadmin`)                                                                                                                |
| `4010` | Local stand-in for Stripe (browser test only)   | `Payments__Stripe__ApiBase` · defaults in `web/playwright.config.ts` and `scripts/stripe-stand-in.mjs`                                          |
| `5090` | .NET host of a maintainer's Stripe sandbox run  | `scripts/stripe-sandbox-run.mjs` (`HOST_PORT`) · proxied from the run's SPA via `LEASEBOOK_API_PROXY_TARGET`                                    |
| `5390` | Vite dev server of the same run (Playwright)    | `web/playwright.config.ts` (`SANDBOX_SPA`, with `STRIPE_SANDBOX_E2E=1`; `--strictPort`) · `web/vite.config.ts` reads the proxy target           |
| `4242` | Stripe sandbox probe listener (maintainer only) | `scripts/stripe-probe.mjs` (`--port`) · `docs/runbooks/stripe-sandbox-probe.md`                                                                 |

**Full Docker stack** — the whole product in containers (`./scripts/dev.ps1 app-up`, Compose `full` profile):

| Port   | Service                                                                                         | Configured in                                                                           |
| ------ | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `8082` | App container (host port) — SPA + `/api` → `http://localhost:8082`; container listens on `8080` | `Dockerfile` (`ASPNETCORE_HTTP_PORTS` / `EXPOSE` `8080`) · `docker-compose.yml` (`app`) |
| `5632` | PostgreSQL container (internal `db:5432`, published to the host)                                | `docker-compose.yml` (`db`)                                                             |
| `5250` | pgAdmin (Docker)                                                                                | `docker-compose.yml` (`pgadmin`)                                                        |

**Production** — Azure Container Apps (`infra/`):

| Port   | Service                                                       | Configured in                                     |
| ------ | ------------------------------------------------------------- | ------------------------------------------------- |
| `8080` | Container ingress `targetPort` (same image as the full stack) | `infra/modules/containerapp.bicep` · `Dockerfile` |

**Host-port overrides** (the container's internal port is unchanged; only the host mapping moves):

| Variable                 | Default     | Remaps                                                                            |
| ------------------------ | ----------- | --------------------------------------------------------------------------------- |
| `LEASEBOOK_APP_PORT`     | `8082`      | host port for the full-stack app container (container stays `8080`)               |
| `LEASEBOOK_DB_PORT`      | `5632`      | host port for the Postgres container (container stays `5432`)                     |
| `LEASEBOOK_PGADMIN_PORT` | `5250`      | host port for pgAdmin                                                             |
| `LEASEBOOK_APP_BIND`     | `127.0.0.1` | host address the app container is published on; `0.0.0.0` opens it to the network |

---

## Testing

Correctness is the product, so the accounting module carries the highest test rigor in the codebase:

- **Invariant tests** assert the trust equation, per-basis balance, deposit-liability non-negativity, and
  management-income isolation on engine-produced data.
- **Property-based tests** (CsCheck) replay random valid event sequences and check the invariants hold.
- **Golden-file tests** replay fixed fixture datasets (the demo and scenario orgs) and assert owner
  balances, tenant ledgers, and bank balances to the cent.
- **Integration tests** (Testcontainers + real migrations) exercise the HTTP surface as the RLS-subject
  application role — never bypassing organization isolation — including a cross-organization isolation pack.
- **Architecture tests** enforce the module boundaries.
- **End-to-end tests** (Playwright) cover the budgeted user flows against a seeded host.

Docker must be running for the integration and accounting suites. The
[contributing guide](CONTRIBUTING.md#testing-expectations) defines which suites a change requires;
the [local-development runbook](docs/runbooks/local-dev.md) owns the commands.

---

## Documentation

- [`docs/README.md`](docs/README.md) — documentation index and audience-based navigation
- [`docs/product-scope.md`](docs/product-scope.md) — supported product boundary and explicit non-goals
- [`docs/architecture.md`](docs/architecture.md) — module map and data-flow overview
- [`docs/blueprint.md`](docs/blueprint.md) — the historical architecture baseline (tech defaults,
  RLS design, trust-accounting data model)
- [`docs/accounting.md`](docs/accounting.md) — the trust-accounting model in plain English
- [`docs/adr/`](docs/adr) — architecture decision records
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — shipped capabilities and high-level product direction
- [`docs/migration/parallel-run.md`](docs/migration/parallel-run.md) — migration parallel-run checklist
- [`docs/runbooks/`](docs/runbooks) — local development, restore, and diagnostics runbooks
- [`docs/documentation-policy.md`](docs/documentation-policy.md) — classification and canonical ownership

---

## Contributing

LeaseBook follows a few firm conventions:

- Nullable reference types and warnings-as-errors are on; `dotnet format`, `Oxlint`, and Prettier are CI
  gates.
- The accounting invariants are non-negotiable — changes that touch money must keep the invariant,
  property-based, and golden-file suites green.
- Significant decisions are recorded as short ADRs in `docs/adr/`.

CI (GitHub Actions) builds, runs the full test suite against real PostgreSQL, applies the migrations to
a blank database, seeds the performance fixture, type-checks and builds the web app, validates the public
documentation, checks the standalone website preview and runs the Playwright suite (including the
WCAG 2 AA accessibility gate) in a dedicated `e2e` job, compiles the Bicep infrastructure templates,
builds the container image and boots the full stack, and scans for secrets on every push and pull request.

---

## Security

If you discover a security vulnerability, please report it privately to the maintainers rather than
opening a public issue. As trust-accounting software, LeaseBook treats cross-organization isolation and
the append-only ledger guarantees as security-critical; isolation is enforced by PostgreSQL row-level security
in addition to application-layer checks.

---

## License

Licensed under the **GNU Affero General Public License v3.0** — see [`LICENSE`](LICENSE). Under the
AGPL, if you run a modified version of LeaseBook as a network service, you must make the corresponding
source available to its users.
