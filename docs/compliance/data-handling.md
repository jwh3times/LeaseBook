# Data Handling and Safeguards

- **Audience:** Contributors, maintainers, and the external compliance reviewer
- **Status:** Draft — pending external GLBA/NCREC compliance review
- **Owner:** Maintainers
- **Last reviewed:** 2026-12-15

> **Draft status.** This document is engineering-authored and **not yet accepted**. What blocks
> acceptance is the external trust-accounting and privacy compliance review — the NCREC-facing review
> anticipated by [ADR-014](../adr/ADR-014-reconciliation-engine-and-lock.md)'s revisit trigger and
> supported by the trust compliance pack recorded in the
> [ADR-016 addendum](../adr/ADR-016-reporting-read-layer.md). This file states engineering facts and
> the safeguards design; sentences that assert a legal conclusion are deferred to that review and
> carry a `[LEGAL REVIEW]` marker in the companion [privacy-notice draft](privacy-notice-draft.md).
>
> **Public-safe.** Per the [documentation policy](../documentation-policy.md), this file carries no
> pricing, customer identity, confidential strategy, active security findings, or private
> infrastructure values. Detailed compliance workpapers remain private.
>
> **Deployment status.** LeaseBook is pre-beta. The application and its data model run today; the
> Azure infrastructure that carries several safeguards below is authored in `infra/` and enabled as
> the first environment is provisioned. Each safeguard is marked **Live** (running today) or
> **At go-live** (authored, enabled during environment provisioning).

## 1. Purpose and scope

LeaseBook is a property-management trust-accounting system for North Carolina residential brokers. It
holds nonpublic personal and financial information about property owners, tenants, and the managing
brokerage, and it keeps the fiduciary trust records a brokerage must maintain under the NCREC
trust-money rules (21 NCAC 58A .0116-.0118, with record retention under .0108). This document is the data map and safeguards description that supports a GLBA Safeguards
review: what data the system holds, where it lives, how it is protected in transit and at rest, who
can reach it, how long it is kept, and how it leaves the system.

Whether LeaseBook is itself a "financial institution" under GLBA or a service provider to one (the
managing brokerage) is a legal determination reserved for the compliance review — see the
[privacy-notice draft](privacy-notice-draft.md). The safeguards below apply regardless of that
classification.

## 2. Data inventory (data map)

All application data lives in a single PostgreSQL database, partitioned per organization
by row-level security (§4). Every table below carries an `org_id` and is reachable only within its
organization's row-level-security context, except the identity and platform tables noted as
global-class.

### 2.1 Nonpublic personal information

| Data                                                | Where it lives                            | Notes                                               |
| --------------------------------------------------- | ----------------------------------------- | --------------------------------------------------- |
| Owner name, email, phone                            | `owners` (Directory)                      | Contact detail for statement recipients             |
| Tenant name, email, phone                           | `tenants` (Directory)                     |                                                     |
| Property street address, city, state, ZIP           | `properties` (Directory)                  |                                                     |
| Managing brokerage legal name, address, phone       | `org_settings` (Directory)                | Firm identity rendered on statements                |
| User email, phone, username, display name           | `asp_net_users` (host)                    | Application login accounts                          |
| User-to-tenant identity links                       | `resident_access` (host)                  | Revoked links remain as access history              |
| User-to-owner identity links                        | `owner_access` (host)                     | Revoked links remain as access history              |
| Recipient email of a statement send                 | `statement_delivery_attempts` (Reporting) | One row per send of a statement artifact            |
| Verbatim imported records (names, emails, balances) | `import_rows` (Onboarding)                | Raw and mapped migration data, kept as import audit |
| Journal entry description and internal note         | `journal_entries` (Accounting)            | Staff free text; may contain personal data (§4)     |
| Refund check payee name and mailing address         | `refund_checks` (Payments)                | Written once at issue; staff-only (§4)              |

### 2.2 Financial information

| Data                                                           | Where it lives                                                          |
| -------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Chart of accounts, accounting periods                          | `accounts`, `accounting_periods` (Accounting)                           |
| Double-entry journal (headers, debit/credit lines, memos)      | `journal_entries`, `journal_lines` (Accounting)                         |
| Bank reconciliation state and finalized snapshots              | `bank_reconciliations`, `bank_line_status` (Accounting)                 |
| Imported bank statement lines and match decisions              | `statement_imports`, `statement_lines`, `statement_matches` (Banking)   |
| Bank account name, institution, masked number, purpose         | `bank_accounts` (Directory) — numbers stored **masked**, last four only |
| Rents, deposits, lease-level fee terms                         | `units`, `lease_lite` (Directory)                                       |
| Bulk run headers and line results (rent/late-fee/disbursement) | `bulk_runs`, `bulk_run_items` (Operations)                              |
| Migration opening balances and verification figures            | `import_batches`, `migration_verifications` (host)                      |
| Refund check number, amount, date, memo and print history      | `refund_checks`, `refund_check_prints` (Payments)                       |
| Per-bank-account check print alignment offsets                 | `check_print_settings` (Payments)                                       |
| Check MICR details: routing number, On-Us field, stock kind    | `bank_micr_profiles` (Payments) — full numbers, **encrypted** (§3)      |

### 2.3 Credentials and authentication data

| Data                                        | Where it lives                                           | Notes                                                                |
| ------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------- |
| Password hashes, security and lockout state | `asp_net_users` (host)                                   | ASP.NET Identity; passwords are salted-hashed, never stored in clear |
| Multi-factor (TOTP) enrollment and tokens   | `asp_net_users`, `asp_net_user_tokens` (host)            | Authenticator state for two-factor sign-in                           |
| Role and claim assignments                  | `asp_net_roles`, `asp_net_user_roles`, `*_claims` (host) | Authorization data                                                   |

Credential tables are **global-class** (not organization-scoped) and are never copied into the audit
trail (§2.5).

### 2.4 Artifacts (generated documents)

Issued owner-statement PDFs are written to an immutable, write-once artifact store
(`IArtifactStore`) so the stored copy is exactly what was sent to the owner; these PDFs contain owner
name, property address, and financial figures. A resend reuses the stored artifact rather than
re-rendering it, so every send of a statement — including one that bounced and the retry that
followed — refers to the same bytes (ADR-040). Alongside the PDF, the `statement_artifacts` row records
the ending balance the statement presented and when its figures were read, so the owner's next
statement can carry forward from exactly what they were given (ADR-045); like the rest of the delivery
history, the row is append-only. Local runs use the filesystem. The hosted demo configuration
stores PDFs in the private Azure Blob `statements` container. The runtime identity can read and
create blobs there. Conditional writes reject changes to issued bytes. This does not impose a
retention lock on storage administrators. Compliance packs,
report CSVs, on-demand statement downloads, and refund-check PDFs (which carry the payee, mailing
address, and amount) are streamed to the requester and **not** persisted.

### 2.5 Audit trail

`audit_events` records a before/after snapshot of every money- or entity-touching change, with the
actor, entity, action, and timestamp. Because it stores full row snapshots, it transitively
retains historical copies of the personal and financial fields above — this is deliberate: the audit
trail is the tamper-evident fiduciary record. Credential tables are excluded by construction. The
audit table is append-only (§4).

The actor is either the acting user or a **named system process** — a seeder, a scheduled job, a CLI
verb — and the row says which, so an automated change is attributable to the process that made it
rather than collapsing into an anonymous "System"
([ADR-039](../adr/ADR-039-durable-actor-attribution.md)). A change with no declared actor is refused
before it is written. Rows written before that decision carry no process name and remain attributed
only as the system; they are deliberately not backfilled, because the process that wrote them is
precisely the fact that was never recorded. The money-touching audit extract in the trust compliance
pack renders the same attribution.

Three surfaces read that trail, all organization-scoped: the per-entry trail beside a journal entry,
the money-touching extract in the trust compliance pack, and an in-product **review** surface covering
every audited record type, restricted to organization administrators for the same reason the
compliance pack is. The review list shows metadata only — actor, record, action, timestamp — and one
event's stored snapshot is a separate read behind it under the same restriction; its CSV export
carries the metadata rows alone, capped. Content the product does not author is **withheld** from that
surface and rendered as a marker rather than shown: the verbatim rows of a customer's previous
system's export (§2.1) and the two fields derived from them, together with any column whose name marks
it as a secret. A build-time check fails if an audited entity gains an unclassified free-form JSON
column — recognized by the `*Json` column-naming convention every such column follows today, so one
named otherwise still has to be classified by hand — or if a credential table is ever made
organization-scoped and so becomes audited. See
[ADR-044](../adr/ADR-044-audit-log-review-surface.md).

### 2.6 Telemetry

Interaction telemetry (`/api/telemetry/budget`) records only a task label, an interaction count, and
a pass/fail boolean for the product's click-budget goals. The label must be one of a fixed set of
budgeted tasks; the host rejects any other value. It carries **no** names, amounts, or entity
identifiers. When configured, spans are exported to Azure Application Insights.

### 2.7 Backups

Point-in-time recovery retains database backups (§5), which necessarily include copies of all
PostgreSQL data above for the retention window.

## 3. Encryption

### In transit

- **At go-live —** TLS terminates at the Azure Container Apps ingress, which enforces TLS 1.2+ and
  HTTPS. Azure Blob Storage is provisioned HTTPS-only with a TLS 1.2 minimum.
- **Live —** the sign-in session cookie and the antiforgery validation cookie are `HttpOnly` and
  `SameSite=Lax`, and are marked `Secure` outside Development. Cross-site request forgery uses the
  double-submit pattern, so the companion token the SPA echoes back in a request header is readable
  by the SPA by design.
- **Live —** every response carries a strict content security policy and the supporting headers
  (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`,
  `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`), and outside Development a one-year
  `Strict-Transport-Security` header with `includeSubDomains` plus the policy's
  `upgrade-insecure-requests` directive. Responses carry no `Server` header, and the anonymous health
  endpoints return status only.
- **Live —** the host refuses to start outside Development unless `AllowedHosts` names real
  hostnames, so host filtering cannot be left permissive in a deployed environment.

### At rest

- **At go-live —** PostgreSQL, Blob Storage, and Key Vault encrypt data at rest with Azure
  platform-managed keys. Key Vault soft-delete retains deleted secrets for 90 days. Customer-managed
  keys are not used in the beta design.
- **Live —** authenticator keys and two-factor recovery codes are encrypted in the identity token
  store with ASP.NET Data Protection, above the database's own at-rest encryption.
- **Live —** a bank account's routing number and On-Us field (which carries the account number),
  held for printing checks on blank stock, are encrypted with ASP.NET Data Protection under their own
  purpose. The MICR settings API returns only their last four digits. The shared refund-check renderer
  uses the decrypted values solely to draw the MICR line during issuance verification or when
  rendering a check or alignment specimen for printing. Only an administrator may change these
  values, and audit rows record the change without including them
  ([ADR-051](../adr/ADR-051-blank-stock-micr-details.md)).
- **Live —** the Data Protection keyring itself persists to PostgreSQL rather than to a container
  filesystem, and is wrapped by a Key Vault key wherever deployment configuration names one, so the
  keys protecting the ciphertext are not stored only alongside it
  ([ADR-041](../adr/ADR-041-durable-keyring-and-proxy-trust.md)).

## 4. Access controls and organization isolation

- **Row-level security is the organization boundary.** Every organization-scoped table has `FORCE ROW LEVEL
SECURITY` and an `org_id` isolation policy applied through one migration helper; a CI schema-guard
  test fails the build if any org-scoped table is missing it. Each authenticated request sets its
  organization context inside a transaction (`set_config('app.org_id', …, is_local => true)`), so the
  setting dies with the transaction and cannot leak across pooled connections. A request with no
  organization context matches no rows — the boundary **fails closed**.
- **Row-level security also confines the portals inside an organization.** The same transaction-local
  statement sets the caller's persona (staff, tenant, owner, system, or none), resolved from its roles.
  Every organization-scoped table carries a deny-by-default persona gate: staff and system processes
  see the organization, while a tenant or owner sees only the rows explicitly granted to its own
  active portal link. An unset or unrecognised persona sees nothing. The application-layer
  authorization checks remain in place as a first layer.
- **Three least-privilege database roles.** A migrator role owns the application schema and runs
  migrations only; the runtime application role holds data-manipulation rights but owns no table
  holding organization data, so row-level security binds it; a read-only role serves support and
  reporting. `PUBLIC` is stripped of schema access. The runtime role's one ownership privilege is a
  separate schema holding background-job scheduling state, which the job library must own in order to
  install and upgrade its own tables; that schema contains no organization data, no customer records,
  and no credentials, and the runtime role holds no schema-creation right on the database or on the
  application schema.
- **Append-only ledger, audit, and delivery history.** The runtime role has no `UPDATE` or `DELETE`
  grant on the journal, audit, and statement-delivery tables; corrections are linked reversals or
  later recorded facts, never edits or deletions.
- **PM income is structurally invisible to owner-facing reads.** Management-fee income cannot appear
  in an owner statement or export by construction — a trust-accounting invariant, not a display
  filter.
- **Internal notes are staff-only.** A journal entry's description is owner-facing and prints on the
  owner statement; its optional internal note, and a void's reason, which is stored as one, never do.
  The note is free text staff type, so it may contain personal data. It is shown only on staff
  surfaces, including the trust compliance pack, and never selected by the owner statement, an issued
  statement, or either portal; a test scans those surfaces for seeded notes. Like the rest of the
  entry it is written once and cannot be edited or removed afterwards. See
  [ADR-047](../adr/ADR-047-owner-facing-description-and-internal-note.md).
- **Application authorization is deny-by-default.** Endpoints require an explicit authorization
  policy; ASP.NET Identity enforces a password-length floor and account lockout. Multi-factor
  authentication applies to administrator accounts and is gated by a configuration setting that the
  Production configuration turns on; it is off by default everywhere else, including Development and
  tests.
- **Sessions are time-bounded and centrally revocable.** A sign-in cannot outlive an absolute
  twelve-hour ceiling measured from the sign-in itself, separately from the idle window that renews
  while a session is in use; a session ticket that does not carry that ceiling is refused rather than
  admitted. Identity security stamps are validated on every authenticated request, so enrollment
  confirmation, password changes, operator MFA resets, and signing out all revoke sessions. The stamp
  is per-user, so signing out ends that account's sessions on every device, not only the browser in
  use. See [ADR-043](../adr/ADR-043-account-security-lifecycle.md).
- **Secrets via managed identity (at go-live).** Connection strings and role passwords are held in
  Azure Key Vault and read by a user-assigned managed identity granted the Key Vault Secrets User role
  scoped to the vault; the same identity pulls container images.

## 5. Retention

| Data class                   | Mechanism                            | Window                                                                  |
| ---------------------------- | ------------------------------------ | ----------------------------------------------------------------------- |
| PostgreSQL data (all tables) | Point-in-time recovery backups       | Dev 7 days; production 35 days (geographically redundant in production) |
| Application telemetry        | Log Analytics / Application Insights | 30 days                                                                 |
| Deleted Key Vault secrets    | Soft-delete                          | 90 days                                                                 |

The windows above are the technical defaults in the authored infrastructure. Two policy windows are
**not yet established** and are inputs to the compliance review:

- **Trust-record retention minimum — `[LEGAL REVIEW]`.** NCREC Rule 21 NCAC 58A .0108 governs how
  long broker records, including trust records, must be retained; .0117 lists the property-management
  records it covers. The compliance review sets the required minimum as applied to LeaseBook; the journal and audit
  trail are append-only and are not purged today, but no enforced retention floor is yet encoded.
- **Artifact and audit-log lifecycle.** Issued statement artifacts, the delivery history recording
  where each was sent, and `audit_events` have no lifecycle policy today (retained indefinitely);
  the delivery tables are append-only, so the recipient addresses they hold cannot be edited or
  purged by the runtime role. A retention and disposal policy for all three is a tracked gap, to be
  set consistent with the trust-record minimum above.

## 6. Data lifecycle: onboarding and offboarding

- **Onboarding.** An organization is provisioned as one transactional operation; opening balances are
  imported through the migration toolkit and proven to tie out to the cent before sign-off.
- **Per-organization export.** The design goal is that a departing customer's data leaves with them as
  a complete per-organization export. This whole-organization export is **designed but not yet
  implemented.** Available today are narrower exports: the trust compliance pack (per trust account
  and period), owner statements, per-report CSV/PDF downloads, and the administrator audit-log CSV
  (filtered trail metadata only, capped — no stored snapshots; §2.5). That last export records its own
  generation in the audit trail, naming the administrator who took it and the filters they applied, so
  a copy of the trail leaving the system is itself part of the trail.
- **Deletion and offboarding.** A documented hard-delete path with retention rules is **designed but
  not yet implemented.** The append-only grant model deliberately prevents routine deletion of
  ledger, audit, and statement-delivery data, so a compliant offboarding or erasure path requires a
  privileged, audited, out-of-band mechanism and will be recorded in its own ADR. Both the export and the deletion path are
  prerequisites for the beta customer-trust commitment and are tracked as unbuilt work.

## 7. Governance and references

- The safeguards above are enforced by repository invariants and CI, not by convention:
  [architecture](../architecture.md) (row-level security, the three-role model),
  [accounting](../accounting.md) and the posting-integrity ADRs (fiduciary correctness), and
  [SECURITY.md](../../SECURITY.md) (append-only ledger and audit as a security property).
- Existing compliance records: the [ADR-016 addendum](../adr/ADR-016-reporting-read-layer.md) (trust
  compliance pack — a review-packet input) and
  [ADR-014](../adr/ADR-014-reconciliation-engine-and-lock.md)'s revisit trigger, which defers two
  fiduciary policies (interest entitlement on trust funds; trust-fee coverage) to this same review.
- Items marked `[LEGAL REVIEW]` here and in the [privacy-notice draft](privacy-notice-draft.md) are
  the determinations the external review confirms or replaces; each resolved item lands as an ADR
  amendment or a new ADR with tests.
