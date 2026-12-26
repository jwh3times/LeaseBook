# Architecture

- **Audience:** Contributors and maintainers
- **Status:** Living architecture guide
- **Owner:** Maintainers
- **Last reviewed:** 2026-12-24

This is the canonical public map of the system **as implemented**. It explains how the pieces fit
together and links the decisions that shaped them without reproducing every invariant. Accepted
[ADRs](adr/README.md) own decision rationale, and the code and architecture tests are the executable
truth. Cross-agent working rules live in [`AGENTS.md`](../AGENTS.md).

LeaseBook is a **modular monolith** whose core is a double-entry trust-accounting engine. Every
tenant ledger, owner ledger, bank register, and statement is a _projection of one journal_ — never a
separately maintained number that could drift. Correctness is structural, not a reporting concern,
and the architecture exists to keep it that way.

## System overview

One ASP.NET Core host (`LeaseBook.Web`) composes a set of module projects and serves both a JSON API
under `/api` and the built React SPA. The SPA (`web/`) talks to the host through a typed client
generated from the host's OpenAPI document. PostgreSQL is the single datastore. In production the
same container image serves the SPA and the API on one port, deployed to Azure Container Apps via the
Bicep in [`infra/`](../infra); locally, a Docker Compose `full` profile runs the equivalent stack.
See the README [port map](../README.md#port-map) for every port the project binds.

## Modules and boundaries

Each bounded context is its own project — `Accounting`, `Directory`, `Banking`, `Reporting`,
`Operations`, `Capabilities`, `Payments`, `Migrator` — over a shared `SharedKernel` that holds only
cross-cutting primitives (money, ids, the CQRS spine, tenancy, result types). All of them carry real
behavior. `Payments` implements online tenant payments for an isolated development fixture, with
durable dispatch, authenticated observations and atomic Accounting receipt effects. A host runs one
of two non-live payment modes: `Simulation`, where the processor is a simulator, or `StripeSandbox`,
where it is an adapter to a Stripe sandbox that collects with test payment methods only. There is no
live provider adapter. See [ADR-046](adr/ADR-046-simulated-payment-recognition.md) and
[ADR-054](adr/ADR-054-stripe-sandbox-adapter.md), which is proposed. It also owns refund checks: the check record,
its print history and per-bank print calibration
([ADR-050](adr/ADR-050-refund-checks.md)), and each bank account's check stock and write-only MICR
details, decrypted only to draw a blank-stock check's MICR line
([ADR-051](adr/ADR-051-blank-stock-micr-details.md)). A module references `SharedKernel`
and nothing else; the architecture tests (`ModuleBoundaryTests`) enforce this absolutely.

A module **never reads another module's tables or types directly**. A cross-module read goes through
a **consumer-owned port** — an interface declared in the _consuming_ module's `Contracts` — that a
thin **host adapter** implements by delegating to the producing module via `ISender`, on the same
ambient row-level-security transaction. Ports expose **batch** reads (they return a map), never
per-id reads, except where a posting reads the one entity it names: Accounting reads a tenant's
posting dimensions (`ITenantPostingDimensions`) and a property's owner on a date
(`IPropertyOwnership`) one at a time, and which banks are operating trust (`IBankAccountPurposes`)
as a map, all from Directory
([ADR-014 addendum of 2026-11-14](adr/ADR-014-reconciliation-engine-and-lock.md)). Directory also
owns each bank's display name: a Settings rename changes only its record, so Accounting's bank
balances and the void refusal's `pm_fees_insufficient` message name each bank through
`IBankAccountNames`, another map. The chart of accounts' provisioned copy is only a fallback for a
bank the port returns no name for (#568). This keeps every
module independently extractable and keeps the boundary visible. The one sanctioned exception is a dedicated reporting/read layer, which may read across the schema on
purpose and records its own ADR. See [ADR-007](adr/ADR-007-cross-module-read-contracts.md).

Cross-module writes use the same visible composition seam: the consuming module owns a narrow port,
and the host adapter dispatches the producing module's command inside the ambient transaction. A
property ownership transfer uses this path from Directory to Accounting so its append-only ownership
transition, current Directory owner and deposit-responsibility handoff commit or roll back together. See
[ADR-036](adr/ADR-036-effective-dated-property-ownership-transfer.md).

Payments uses its own `IPaymentEligibility` batch port to resolve tenant/date/bank eligibility through
Directory, and `IPaymentLedger` to dispatch Accounting's `RecordSettledReceipt` command, which no route maps and which
posts a receipt exactly as `RecordPayment` does but is dated by the bank's evidence and so is not
refused for falling after the organization's today. The receipt,
payment effect and operation summary share one org transaction. The same port carries a returned
payment to Accounting's guarded `ReturnTenantPayment`, which an administrator starts and which posts
the receipt's linked reversal or refuses by name
([ADR-052](adr/ADR-052-guarded-simulated-payment-return.md)), and a whole processor payout to
`PostPaymentSettlement`, which posts every line of it or none
([ADR-053](adr/ADR-053-processor-fees-and-batched-settlement.md)). Its `IPaymentProcessor` transport seam
is called outside that transaction; the host simulator persists provider acceptance independently.
A host registers one implementation of that seam, chosen by its payment mode: the simulator, or a
Stripe sandbox adapter ([ADR-054](adr/ADR-054-stripe-sandbox-adapter.md), proposed). The adapter
submits a charge, finds it again, and reads Stripe's signed events for a payment that is
processing, has succeeded or has failed, and for one that was later disputed or refunded. A dispute
is a return when the payment was an ACH debit; to learn that, and whose payment it is, the adapter
asks Stripe for the payment and its charge. A return, a dispute and a refund each send the payment to
review. The adapter also reads that a payout was paid or failed, through a seam read of its own: a
processor's account of a payout, with Stripe's list of the payout's balance lines and no word from a
bank. Payments stores such a payout and holds it with no journal effect. Bank evidence, which in the
sandbox only a signed fixture command supplies and no route or staff control does, releases it: an
amount equal to the processor's posts every line through `PostPaymentSettlement` or none, and any
other amount sends the payout to review. No Stripe event posts by itself. What posts, and when,
differs by mode only in where the bank evidence comes from. In a Simulation host a receipt posts from
complete single-payment bank evidence, or from a payout that arrives with its bank evidence. In a
StripeSandbox host a receipt posts only when a held payout's bank evidence arrives and equals
Stripe's net, and a return only when an administrator posts the payout that carries it. The lines
and amounts of a posting are the same in both modes. Its description alone differs, and follows the
mode stored on the evidence, never the host's mode and never a capability. The staff and tenant
payment lists report the host's mode, and the screens word themselves from it. The seam also answers
what a processor still holds about a fixture's payments and payouts since a given time: the payment
worker asks at most every five minutes for each fixture, whether or not a payment is waiting on its
outcome, so an event that was never delivered is read from Stripe's event list as a delivered one is. A payment
still without an outcome after seven days goes to review under either processor, as does one
reported both failed and succeeded, or one still waiting on a payout that is closed with nothing posted. A host also maps only its own processor's anonymous callback routes, outside `/api`:
the simulator's two under `/callbacks/payments/simulation` in a Simulation host, and
`POST /callbacks/payments/stripe` in a StripeSandbox host, which has its own rate limit and is not
part of the published API contract. Reading a dispute or a paid payout asks Stripe; when Stripe
cannot be asked, that route keeps nothing and defers the delivery with HTTP 503 and the problem code
`payment_callback_deferred`, and the sweep reads the event later. The Stripe library is referenced from
the host alone and used only under `src/LeaseBook.Web/Payments/Stripe/`; an architecture test fails
the build on a Stripe type in any module or elsewhere in the host.

Refund checks use a separate `IRefundCheckLedger` port into Accounting. Accounting derives the refund's
bank from the held deposit or prepayment bucket, writes the posted text, guards the void and reports
each check's status from its bank line; Payments stores only the check record, written in the same org
transaction as the `RefundIssued` entry. A per-organization advisory lock serializes issue ahead of
Accounting's posting lock. The Payments issue handler calls a host port to render the full check PDF
before committing. Print failures propagate out of the organization transaction and roll back issue
or print history as applicable. The same renderer serves both operations
([ADR-059](adr/ADR-059-refund-check-printability.md)).

Directory does not persist snapshots of facts already owned by those sources. Tenant financial
standing is a batch projection from Accounting's journal-derived aging and held-prepayment reads, and
unit occupancy is derived from the lease effective on the requested date. Tenant rows retain only
operational lifecycle; unit rows retain only operational availability. This lets delinquency coexist
with credit on file and lets an occupied unit be unavailable without either source contradicting the
other. See [ADR-038](adr/ADR-038-derived-financial-standing-and-occupancy.md).

## The accounting core

The journal is `journal_entries` + `journal_lines`, written **only** through posting templates keyed
to business events (`RentCharged`, `PaymentReceived`, `DepositApplied`, …). Every line is tagged
`cash`, `accrual`, or `both`, so each accounting basis is a _query_, not a transformation — the two
bases are two readings of the same history and can never disagree about the past. Account _class_
(not a report filter) keeps fiduciary money separated: management income can never carry an owner's
name, and deposits/prepayments are liabilities until applied. This module carries the highest test
rigor in the codebase — invariant, property-based, and golden-file suites. See
[`accounting.md`](accounting.md) for the plain-English model and
[ADR-006](adr/ADR-006-posting-template-catalog.md) /
[ADR-008](adr/ADR-008-journal-dimension-fks-and-aggregates.md) for the engine decisions.

## The capability seam

Whether a behavior is available is answered by one seam (`ICapabilityGate`) over two independent
sources: **feature flags**, which are deployment-wide operations toggles, and **entitlements**, which
are per-organization grants, with per-organization/per-user **cohorts** for betas. Entitlement gates
first, so a rollout can never hand out a paid capability, and an explicit flag kill beats a cohort, so
an emergency shutoff is not silently a customer downgrade. The catalog of what exists is **source
code**, never rows — the database stores state only.

Capabilities gate **reachability**, never money: a capability may decide whether a posting path runs
at all, but never what an accounting event produces. Money-affecting parameters live in `OrgSettings`.
Architecture tests keep the seam out of `Accounting` and out of `SharedKernel`, and a bulk run freezes
its capability set once at run-confirmation entry so one run cannot straddle a toggle. Cheap reads are served
from a short-lived in-process cache invalidated by a Postgres `NOTIFY`; money-path reads bypass it and
resolve inside the ambient transaction. See [ADR-028](adr/ADR-028-platform-capability-model.md).

The four platform tables are gated on `SET LOCAL app.platform`, each shape chosen for what it
protects. `entitlements` and `capability_cohorts` keep `org_id` and an organization read policy plus a
platform escape, an escape rather than no RLS, so a forgotten scope returns zero rows rather than
every organization's. `feature_flags` is deployment config: globally readable (`USING (true)`) and
platform-write-only, because the property worth protecting is that an organization cannot _toggle_ a
flag. `platform_audit_events` is platform-only in both directions. That zero-row failure is why a
read needing rows beyond the ambient organization asserts platform scope and throws without it: RLS
filters rather than raises, and "no row" is a meaningful answer here (the default, not entitled, not
in the cohort), so a scope-less read renders a coherent wrong answer instead of failing. Writes off
the tracked-entity path assert their affected-row count for the same reason.

There is deliberately no endpoint and no screen that writes this state: the `capabilities` CLI verb is
the only write surface, and in production it runs as a manual-trigger Container Apps job inside the
private network, recording an append-only audit row — naming the accountable operator — for every
change.

## The books' calendar

"Today" is the organization's, not the server's: each organization's settings carry one of seven US
time zones, and every default date, as-of and current month the server works out is the injected
`TimeProvider`'s instant read in that zone. Directory owns the setting. Accounting, Operations and
Payments each declare an `IOrgTimeZone` port that one host adapter fills, and the host's own defaults
use the same read. Money moving in or out cannot be dated after that day. The chiseled runtime image
carries a tz database copied from the build stage, and the host resolves every zone at startup, so a
host that cannot fails to start. See [ADR-037](adr/ADR-037-effective-dated-lease-attribution.md).

## Request flow (CQRS pipeline)

The application pattern is **CQRS with vertical slices**. An endpoint binds the request, dispatches a
command or query record through a hand-rolled `ISender`, and maps the result — nothing more. The
dispatcher runs a decorator pipeline in pinned order (telemetry outermost, then validation, then the
handler). Each slice has one colocated FluentValidation validator — the single validation home.
Commands mutate only through domain services; queries read projections or SQL within their own
module. Endpoints are minimal APIs only (`TypedResults`), no MVC controllers; there is no MediatR and
no AutoMapper. See [ADR-005](adr/ADR-005-cqrs-owned-dispatcher-no-mediatr.md).

## Errors and observability

Every error response — CQRS slices and the auth endpoints alike — is built by **one factory**,
`ProblemResults` (`SharedKernel.Endpoints`), which stamps a machine-readable `code` and a
`correlationId` (the W3C trace id, the same value Application Insights indexes as `operation_Id`) on
every response; an architecture test fails the build on any direct `Results.Problem` /
`TypedResults.Problem` call elsewhere. That guard sees only direct calls, so an error response
written by middleware or by a framework event bypasses both the factory and the test — and two did,
for most of the project's life: the cookie handler's unauthenticated 401 (ADR-025, 2026-09-10
addendum 2) and the MFA-enrollment 403, which served a problem body carrying neither field
(2026-09-11 amendment 2). Both now go through `ProblemResults`, and a second, **behavioral** gate
drives the middleware-written error paths it lists against the running host and asserts what each
emits, because a response that never calls the factory is invisible to a call-site scan at any
fidelity. The authorization middleware's role-denial 403 — deliberately bare, so that a problem body
on a 403 still means MFA enforcement — and the rate limiter's 429 remain plain statuses, and that
suite asserts their bareness too, so giving one a body is a deliberate edit rather than a silent
change. A terminal exception handler, registered last, claims anything the typed handlers decline
and returns a generic 500 carrying only that reference — never the
exception message, type, or stack trace. A request the endpoint binder cannot read — malformed JSON,
a wrong-typed value, an unknown field on a request that rejects them — gets a coded 400
`invalid_request` in every environment: the host turns on `ThrowOnBadRequest`, which the framework
enables only in Development, so the binder throws to a handler instead of writing a bare 400 itself
(ADR-025, 2026-09-29 amendment). `ILogger` output shares the tracing pipeline's OpenTelemetry
exporter, so the correlation id an operator sees on screen is directly searchable in Application
Insights once deployed. See [ADR-025](adr/ADR-025-error-contract-and-observability.md) and the
[diagnostics runbook](runbooks/diagnostics.md).

## Organization isolation and security

PostgreSQL **row-level security is the organization-isolation boundary** — EF Core global query filters are
ergonomics layered on top, not the boundary. Organization context is set per-transaction with
`SET LOCAL app.org_id` (never session-level, which would leak across pooled connections); missing
context fails closed. `OrgScopedExecutor` is its only production setter, and it sets the persona in
the same transaction-local statement: `app.persona` (`system`, `staff`, `tenant`, `owner` or `none`)
and `app.user_id`. The host resolves the persona from the principal's roles before the transaction
opens. A portal role mixed with any other role, or an unrecognised role, resolves to `none`. Three database roles separate concerns: `leasebook_migrator` (owns the `public`
schema), `leasebook_app` (runtime, `FORCE ROW LEVEL SECURITY`), and `leasebook_ops` (read-only). The
runtime role holds no DDL privilege in `public` and none on the database; its single exception is the
`hangfire` job-storage schema it owns, described under Background work below. Every
org-scoped table is created through the migrations RLS helper (column + `USING`/`WITH CHECK` policy +
`FORCE` in one call), and a schema-guard test fails CI if any `org_id` table lacks its policy.
`FORCE` binds the migrator role too, so a migration that rewrites existing rows must lift and restore
it around the statement, for every forced table the statement names; an architecture test reads
migration source and fails the build on an unbracketed data rewrite, which would otherwise match no
rows in silence. A missing restore would leave the table unprotected.

Inside the organization, row-level security also enforces the portal personas
([ADR-048](adr/ADR-048-per-persona-row-level-security.md), amending
[ADR-003](adr/ADR-003-portal-suborg-scoping-at-app-layer.md)). Every org-scoped table carries a
deny-by-default persona gate: three `RESTRICTIVE` policies (`{t}_persona`, `{t}_persona_no_update`,
`{t}_persona_no_delete`) that combine with the unchanged org or
platform policies. They admit `staff` and `system` organization-wide and admit a tenant or owner only
through that table's explicit read or insert grant. An unset, `none` or unknown persona sees nothing,
and updates and deletes stay with the organization-wide personas. The database derives the caller's
tenant or owner from its active `resident_access` or `owner_access` link for `app.user_id`, so the
application never supplies that id and a revocation applies on the next statement. The migrations
helper gates every new table by default, so a new table is closed to the portals until a migration
writes its grant, and the schema-guard test pins every grant predicate. Operator sessions are subject
to the same gate: a `psql` or pgAdmin session must set `app.persona` as well as `app.org_id`. The
ADR-003 authorization handlers and allow-list projections remain the first layer. They decide which
endpoint answers and what it may say, and the database decides which rows it can read.

The tenant portal uses a host-owned `resident_access` identity link with forced org RLS and composite
org-consistent references to Identity and Directory. One active link per user identifies their
tenant financial account; several users may share that account. A Tenant-only policy precedes an
endpoint-filter authorization check inside the organization transaction. Its scoped handler resolves
the link, explicitly verifies the RLS-exempt Identity user's org, and asks Directory for a non-system
resident name on every request. Revocation therefore applies to the next request with an existing
cookie. The selector-free `/api/portal/tenant/ledger` dispatches the existing Accounting ledger query
and returns only resident-facing ledger fields, with `Cache-Control: no-store`. The portal displays
the rent ledger balance, excluding held security deposits. It accepts payments only in the isolated
development fixture, as a simulated payment or as a Stripe sandbox test payment (ADR-046, ADR-054).
The portal has no processor payment form in either mode. Tenant navigation uses a dedicated shell; staff routes deny access before
mounting staff queries. Account security and sign-out reuse the existing auth flows.

The read-only owner portal mirrors that shape. A host-owned `owner_access` link, with the same forced
org RLS, composite references and one active link per user, binds an Identity user to a non-system
Directory owner. The Owner persona is exclusive: its policy refuses a principal that also holds a
staff role or Tenant, just as the Tenant policy refuses Owner. The endpoint-filter check resolves the
link and asks Directory for the non-system owner name on every request. The selector-free
`/api/portal/owner` endpoints are `no-store`. The summary returns owner equity on the organization's
accounting basis, excluding deposit liabilities, plus disbursement history and categorized activity
from the existing Accounting owner-ledger query. Property addresses come from Directory, but only for
properties on the owner's own rows. Statements come from Reporting's issued artifacts, never a live
assembly: the list shows every issued statement, and the PDF endpoint serves the stored bytes
unchanged. A foreign or nonexistent artifact id is a bare 404. An owned artifact whose bytes are
missing is a logged 503 problem, `statement_document_unavailable`. Owner sign-in lands at
`/portal/owner`, behind its own persona guard.

Portal invitations ([ADR-049](adr/ADR-049-portal-invitations-and-enrollment.md)) bind a manager-selected
Directory record to a recipient address in the host-owned, organization-scoped `portal_invitations`
table. Admins and staff manage invitations and access through `/api/portal-access`; an admin-only
organization setting can restrict staff mutations. `/api/portal-enrollment` authenticates a protected
invitation before opening a fresh named-system organization transaction, then atomically consumes it
with account and access-link changes. Existing users sign in normally, including MFA, and cannot
change their organization, persona or historical financial target through an invitation. Organization
transaction locks serialize acceptance against cancellation, replacement and revocation. Invitation
rows retain no redeemable proof. A Development-only web worker dispatches committed pending rows to
a local test inbox outside static files; status distinguishes queued, failed and locally stored
messages. Enrollment and management are disabled outside Development until real delivery is added.
The SPA removes proof from the URL fragment and keeps it only in component memory through sign-in.

Layered on top of that organization boundary, the host applies defense-in-depth hardening: a middleware
that sets security response headers — including same-origin `Cross-Origin-Opener-Policy` and
`Cross-Origin-Resource-Policy` — and a strict content-security policy on every response, with
`Strict-Transport-Security` and the policy's `upgrade-insecure-requests` directive sent outside
Development; Kestrel's `Server` header is suppressed, which the CI full-stack smoke job checks against
the real container. The host also applies rate
limiting on the authentication endpoints, config-gated multi-factor enforcement for admin accounts,
and encryption at rest of sensitive authentication data and of the bank routing number and On-Us
field stored for check printing. These controls are environment- and
config-gated — permissive in Development and tests — and a non-Development environment fails fast at
startup if required security configuration is missing. The security model is this section together
with [data handling and retention](compliance/data-handling.md); the vulnerability reporting process
is in [SECURITY.md](../SECURITY.md).

The account-security page remains reachable before required MFA enrollment and supports authenticator
setup, one-time recovery-code display, and password changes. Recovery-code sign-in follows password
verification. The application and pending MFA cookies are host-only. Their protected tickets
also carry the sign-in hostname. A different hostname or a ticket issued before host binding
requires fresh sign-in, even when both hosts use the same Data Protection keys. The pending MFA
scheme now configures ticket events while retaining the framework cookie builder defaults.
The pipeline still enforces the Secure flag as described in ADR-041.
Identity security stamps are checked on every authenticated request, so enrollment,
password changes, operator resets, and signing out revoke older sessions promptly; the stamp is
per-user, so signing out ends that account's sessions on every device rather than only the browser in
front of the operator. A sign-in also carries an absolute twelve-hour ceiling, measured from sign-in
and held in the ticket itself, so sliding renewal and in-session re-authentication move the idle
window but never the ceiling. First-admin provisioning and emergency MFA reset use the operator-only
`accounts` CLI and the existing organization-scoped transaction and audit mechanisms. [ADR-043](adr/ADR-043-account-security-lifecycle.md) owns that
boundary; the [local runbook](runbooks/local-dev.md#account-provisioning-and-recovery) owns the commands.

## Frontend and the generated API client

The SPA is React 19 + TypeScript on Vite, with TanStack Query for server state. Reusable UI
primitives live in the design system (`web/src/design`); app-level shared components composed above
them (page scaffolds, modals, the record quick-switch) live in `web/src/components`; and
`web/src/lib` holds pure TypeScript utilities and hooks only. Money always renders through the
`<Money>` primitive with
tabular numerals and the organization's negative-display preference, and status is never conveyed by
color alone. The typed API client (`web/src/api/generated`) is **generated** by Hey API from the
host's OpenAPI document, never hand-edited. A build-time drift gate regenerates the client from a
build-time copy of the contract and fails CI if the committed files are stale, so the frontend and
backend contracts cannot silently diverge — see
[ADR-012](adr/ADR-012-openapi-client-drift-gate.md) and
[ADR-030](adr/ADR-030-hey-api-and-typescript-7.md).

`web/src/api` owns request **execution** as well as the generated client: one success rule
(`unwrap`) that turns a failed call into the mapped `ApiError`, one file-download helper
(`download`), and the error vocabulary the UI renders. Because reads run through that rule rather
than a hand-written throw, a failed read carries the server's `code` and `correlationId` into the UI
instead of a hardcoded string. A source-scanning architecture test fails the build if the success
rule, `createObjectURL`, a `document.cookie` read, or a raw `fetch(` appears under `web/src` outside
`web/src/api` — see the 2026-08-20 amendment to
[ADR-025](adr/ADR-025-error-contract-and-observability.md).

The UI renders what that rule carries rather than substituting copy of its own: a failed read shows
the server's mapped message, the support reference, and the affordance that matches the failure
— inline beside an auxiliary read, and through `QueryErrorState` for a content region — so an
operator can quote a reference for any failure a user reports, and an empty state means only that
the read succeeded and found nothing. One component (`ErrorAction`) makes that choice everywhere,
because it is not always a retry: an expired session gets a sign-in link, since re-issuing the
request only reproduces the 401 (ADR-025, 2026-09-10 addendum 2). A 404 on a detail route is the
deliberate exception on a read: it is a correct answer to a wrong id, so it keeps a plain not-found
state and offers no retry. **Sign-in is the other, and it is a security decision rather than an
ergonomic one:** a rejected credential renders one uniform message and withholds both the server's
detail and the reference, because login must never reveal whether an email address has an account. A
sign-in failure that judged no credential — an expired two-factor attempt, a rate limit, a server
fault — explains itself normally (ADR-025, 2026-09-11 amendment). See the 2026-09-09 amendment and
addendum to ADR-025 and the [diagnostics runbook](runbooks/diagnostics.md).

That uniformity is a property of the **response time** as well as the body, and the two are enforced
separately because one assertion cannot see the other. The expensive step of a sign-in is the
password-hash verification, and the arms that never reach it — an unknown email, a locked-out
account — would otherwise return in a small fraction of the time, which distinguishes them just as
plainly as different copy would. `PasswordTimingEqualizer` (`LeaseBook.Web.Auth`) does one equivalent
verification against a decoy hash on exactly those paths, and `LoginTimingTests` asserts the arms
stay within a ratio of one another — **two-sided**, because doing an arm's work twice separates it as
well as skipping it does — rather than within a fixed number of milliseconds, so the check holds on a
slow or contended machine. What is equalized is the expensive work, not every instruction: a small
residual remains where one arm does bookkeeping the others do not, which is why the bound is a ratio
with margin rather than a claim of equality. If you add a sign-in path that can reject without
hashing, it needs the same treatment — and decide whether the hasher will run **before** the sign-in
call, because the result cannot be read backwards to tell you. The decoy itself is minted once at Web
startup rather than on first use, so no single sign-in pays for it; that warm-up is one of the host
lifecycle's Web-only steps ([ADR-042](adr/ADR-042-explicit-host-process-lifecycle.md)), because
neither a CLI verb nor the build-time OpenAPI run ever reaches the point of serving one.

## Data and persistence

A **single `AppDbContext`**, owned by the host, discovers each module's `IEntityTypeConfiguration`
implementations by assembly scan; modules contribute mappings but do not each carry their own
context (one database, one transaction per request — the RLS boundary). See
[ADR-004](adr/ADR-004-single-appdbcontext-in-host.md). Migrations are authored in the host and
applied by the `leasebook_migrator` role through a one-shot migrator image — **never at app
startup**. Money is `decimal` in C# and `NUMERIC(14,2)` in Postgres, end to end, never floating
point. The journal, audit, property-ownership-transition, and statement-delivery tables are
append-only: the runtime role holds no `UPDATE`/`DELETE` grant on them, so a correction can only ever
be a linked reversal, a later transition, or a later recorded fact. Statement delivery is modeled that
way end to end — an immutable rendered artifact, the attempts that send it, and the append-only events
that say what became of each attempt — so current delivery status is computed from an attempt's latest
event rather than stored, and a provider acceptance followed by a bounce keeps both facts; see
[ADR-040](adr/ADR-040-statement-delivery-history.md). Every journal entry and audit row also carries a
durable actor — a user id, or the name of the system process that acted — and a write that declares
neither is refused rather than stored unattributed; see
[ADR-039](adr/ADR-039-durable-actor-attribution.md).

A journal entry carries two texts for two audiences. Its `description` is owner-facing: the owner
statement prints it. Its optional `internal_note` is staff-only, written once at posting like every
other column, and a void's reason is stored there rather than in the reversal's description. The
owner-statement data, everything issued from it, and both portals never select the note; staff
ledgers, the bank register, the trust-ledger report and the compliance pack show it, and the staff
statement view reads it from a separate route so the statement record that is rendered and issued
has no field for it. See [ADR-047](adr/ADR-047-owner-facing-description-and-internal-note.md).

That audit trail is read by three deliberately different surfaces: the per-entry trail beside a
journal entry, the money-touching extract the trust compliance pack hands an examiner, and an
admin-only **review** surface (`/api/audit`, the SPA's `/audit`) that spans the whole audited universe
over any period, filtered server-side by actor, record type and action. The review list carries
**metadata only** — one event's `before`/`after` snapshot is a second read behind it, so browsing a
trail never ships the payloads underneath it, and the CSV export is the same filtered metadata,
capped, with a truncated export saying so in its own first row. Payloads are withheld by the **origin
of their content** rather than by a guess at sensitivity: the one audited column LeaseBook does not
author — a row of the customer's previous system's export, verbatim — renders as a marker, as does a
payload that is not a flat object. A column whose name is secret-shaped is withheld earlier, when the
snapshot is written: the stored value is a marker, with a distinct one on the after side of an update
that changed it, so the trail shows that a bank number changed but never what it was or became
([ADR-051](adr/ADR-051-blank-stock-micr-details.md)). Credentials never reach the table at all,
because Identity is deliberately not organization-scoped. Filter vocabularies come from
the EF model and from enumerated source catalogs rather than `SELECT DISTINCT`, so the filter names
the events that _can_ occur rather than the rows that happen to exist; build-time guards fail on a
hand-written `entity_type` or `action` outside its catalog, and on an audited entity that gains an
unclassified `*Json` column, a secret-shaped one, or becomes an Identity type. See
[ADR-044](adr/ADR-044-audit-log-review-surface.md).

## Test execution

Every executable xUnit v3 project runs on Microsoft Testing Platform v2. The .NET 10 runner is selected
once in the repository's `global.json`, and test projects reference the explicit `xunit.v3.mtp-v2`
package; the VSTest adapter and `Microsoft.NET.Test.Sdk` compatibility path are intentionally absent.
The same projects are discovered by Visual Studio 2022 17.14 or later through its MTP Test Explorer
integration. CI uses the MTP console result plus retained TRX reports. See
[ADR-032](adr/ADR-032-microsoft-testing-platform-v2.md).

## Background work

Durable background jobs (statement generation/email, the nightly trust-equation sweep, future
webhook retries) run on **Hangfire backed by PostgreSQL** — no extra infrastructure. The first
integration is the **nightly invariant sweep**: it runs the trust-accounting correctness invariants
across every org at 07:00 UTC, logging each violation under a stable event id for alerting and
failing the run so the breach is also durable in job storage. It shares one code path with the
`check-invariants` CLI verb, so the command an engineer runs and the job that runs nightly can never
check different things.

Scheduling is config-gated (`Jobs:Enabled`) and **off by default** — enabled in production, so local
development, tests, and CI never start a job server. Hangfire's storage lives in its own `hangfire`
schema, owned by the runtime role because Hangfire installs and upgrades its own objects; it is
pre-created by [`infra/db/bootstrap.sql`](../infra/db/bootstrap.sql). The Hangfire **dashboard is
deliberately not mounted** (attack surface) — job state is observed through logs, alerts, and the
`leasebook_ops` read grant.

Redis is deliberately deferred until a concrete need appears. Every job must establish organization context
transactionally before touching data and throw if it is missing. See
[ADR-001](adr/ADR-001-background-job-scheduler.md) and [ADR-002](adr/ADR-002-defer-redis.md).

The isolated Development payment fixture uses a host `BackgroundService` to poll Payments-owned
durable dispatch rows once per second. It starts only in a web host whose payment mode is Simulation
or StripeSandbox; the CLI can run the same worker pass explicitly. Each claim, callback receipt, effect and failure-bookkeeping transaction
establishes a separate org scope. Thirty-second leases and durable provider lookup recover interrupted
work. After each pass over due work the same loop runs the catch-up sweep, at most every five minutes
for each fixture. This fixture-only scheduler choice is recorded in
[ADR-046](adr/ADR-046-simulated-payment-recognition.md); it does not select a live payment scheduler,
and [ADR-054](adr/ADR-054-stripe-sandbox-adapter.md) lists the sweep running inline among its known
limits.

Portal invitation delivery uses a Development-only web `BackgroundService` to poll durable invitation
rows once per second, independently of `Jobs:Enabled`. Each organization receives a separate system
scope; delivery writes only to the local test inbox. CLI and OpenAPI modes start no invitation worker.
This bounded exception to ADR-001 is recorded in
[ADR-049](adr/ADR-049-portal-invitations-and-enrollment.md); production delivery and its scheduler remain
future work.

## Deployment

The production image serves the SPA and `/api` on the container's port `8080` and runs on Azure
Container Apps (East US 2), with secrets in Key Vault accessed by managed identity. Infrastructure is
declared as Bicep modules in [`infra/`](../infra) (see [`infra/README.md`](../infra/README.md)), and
CI compiles every template on each pull request.

The same executable also runs foreground operator CLI verbs and the build-time OpenAPI generator.
One explicit host lifecycle selects those mutually exclusive modes and owns their allowed startup
effects: CLI shares application composition but starts no HTTP or background host, while OpenAPI
generation composes the endpoint surface without database or deployment-dependent startup work. See
[ADR-042](adr/ADR-042-explicit-host-process-lifecycle.md).

Container probes are split by intent. `/api/health` is **liveness** — the process is up, and it touches
no dependency. `/api/health/ready` is **readiness**: it stays unavailable until two independent
preconditions hold — a startup probe has proven the capability seam readable, and the four fixed roles
have been seeded — so a replica that boots while the database is degraded, or entirely unreachable, is
held out of rotation and retried rather than serving traffic it cannot answer. Both preconditions are
retried in the background until they succeed. Neither one is enough on its own: a reachable seam says
nothing about whether roles exist, and a replica with no roles cannot authenticate anyone. Startup
work that would previously have killed the process on an unreachable database now logs and continues,
so the host binds and readiness — not the exit code — keeps the replica out of rotation; a genuine
server-side rejection such as a missing table or a revoked grant still fails the boot. See
[ADR-028](adr/ADR-028-platform-capability-model.md). Readiness is tuned for patience and liveness for
speed; a separate startup probe covers the pre-bind work (role seeding, registry validation, job
wiring) that happens before the host binds a port. Both probe endpoints are anonymous and answer with
status only: liveness returns `{"status":"ok"}`, and readiness returns its aggregate status as plain
text, without naming its checks. Which check is failing is in the logs, where the health-check
service reports each failing check by name on every probe — see the
[diagnostics runbook](runbooks/diagnostics.md#diagnosing-a-replica-that-stays-unready).

Migrations always run separately from the application, as the `leasebook_migrator` role and **never
at app startup**. Production's Azure PostgreSQL server is VNet-injected and has no public endpoint.
An in-network, one-shot **Container Apps Job** runs migrations, and the workflow waits for it to
succeed before rolling the app revision. Development keeps a public, firewall-gated server and
migrates from the deploy runner. See
[ADR-027](adr/ADR-027-prod-private-networking-and-migration-job.md).

When explicitly enabled, [main CI](../infra/README.md#private-ci-release-record) publishes
private runtime and migrator candidates. A separate runner verifies both by digest before
publishing a single private record. These jobs have no deployment step.

The [manual demo release](../infra/README.md#demo-release) uses two private GHCR images
([ADR-061](adr/ADR-061-private-staging-images.md)). After approval, the independent Container Apps
job migrates the dedicated Supabase database. The app takes the reviewed runtime digest only
after the named migration execution succeeds. Restricted customer staging has no deployment
job. Its [admission policy](../infra/README.md#release-boundaries) excludes manual dispatch.

[Production promotion](../infra/README.md#production-promotion) is authored and disabled. It takes a
published pair by digest and never builds one. The pair must first replace the serving release on a
disposable network, where that release has to keep working on the new schema. Each release then needs
its own approval, and success is reported only after read-only checks and an in-network invariant
sweep. A failed release returns to the previous one only when the books are clean and the return was
rehearsed. A confirmed invariant violation or exposed private endpoint stops production, and anything
uncertain halts for an operator ([ADR-062](adr/ADR-062-failed-release-response.md)).

The full stack runs locally through Docker Compose — `./scripts/dev.ps1 app-up` brings up
database → migrate → seed → app.

## Related documents

- [README](../README.md) — overview, getting started, and the port map
- [`blueprint.md`](blueprint.md) — the committed architecture blueprint (tech defaults, RLS design,
  trust-accounting data model)
- [`accounting.md`](accounting.md) — the trust-accounting model in plain English
- [`ROADMAP.md`](ROADMAP.md) — shipped capabilities and high-level product direction
- [`adr/`](adr/) — architecture decision records (start with the [index](adr/README.md))
- [`runbooks/`](runbooks/) — local development, restore, and diagnostics runbooks
- [`AGENTS.md`](../AGENTS.md) — the cross-agent engineering constraints and non-negotiable invariants
