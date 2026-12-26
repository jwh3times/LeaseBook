# Architecture Decision Records

- **Audience:** Contributors and maintainers
- **Status:** Living decision index
- **Owner:** Maintainers
- **Last reviewed:** 2026-12-24

An **Architecture Decision Record** captures a single significant or non-obvious engineering
decision — the context that forced it, the choice made, and the consequences accepted — so it can be
understood later without archaeology through chat logs or commit history. LeaseBook keeps them as
lightweight [Michael Nygard–format](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions)
records, one file per decision, numbered sequentially.

The rule (see [ADR-000](ADR-000-record-architecture-decisions.md)): **every deviation from a
build-plan default gets an ADR**, and every ADR carries an explicit _revisit trigger_ — the
observable condition that should reopen it. ADRs hold engineering rationale only; pricing, strategy,
and customer detail stay out of the public repo.

To add one: copy [`template.md`](template.md), give it the next number in `ADR-NNN-kebab-title.md`
form, write it, and add a row to the index below. When a decision is replaced, mark the old record
**Superseded by ADR-XXX** rather than deleting it — the history is the point.

## Index

| ADR                                                                  | Title                                                                           | Status                                          | Date       |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------- | ---------- |
| [000](ADR-000-record-architecture-decisions.md)                      | Record architecture decisions                                                   | Accepted                                        | 2026-06-12 |
| [001](ADR-001-background-job-scheduler.md)                           | Background job scheduler — Hangfire on PostgreSQL                               | Accepted                                        | 2026-06-12 |
| [002](ADR-002-defer-redis.md)                                        | Defer Redis                                                                     | Accepted                                        | 2026-06-12 |
| [003](ADR-003-portal-suborg-scoping-at-app-layer.md)                 | Portal sub-org scoping at the application layer, not in RLS                     | Accepted (amended by ADR-048, ADR-049)          | 2026-06-12 |
| [004](ADR-004-single-appdbcontext-in-host.md)                        | One AppDbContext, owned by the host                                             | Accepted                                        | 2026-06-12 |
| [005](ADR-005-cqrs-owned-dispatcher-no-mediatr.md)                   | CQRS via an owned dispatcher + FluentValidation; no MediatR, no AutoMapper      | Accepted                                        | 2026-06-12 |
| [006](ADR-006-posting-template-catalog.md)                           | Posting-template catalog & dual-basis journal                                   | Accepted                                        | 2026-06-12 |
| [007](ADR-007-cross-module-read-contracts.md)                        | Cross-module reads go through consumer-owned ports, not shared SQL              | Accepted                                        | 2026-06-12 |
| [008](ADR-008-journal-dimension-fks-and-aggregates.md)               | Journal-dimension FKs and system aggregate rows                                 | Accepted (amended by ADR-013)                   | 2026-06-13 |
| [009](ADR-009-search-and-pagination.md)                              | Search via pg_trgm + GIN; consistent paged list contract                        | Accepted                                        | 2026-06-13 |
| [010](ADR-010-ledger-write-command-surface-and-actor-attribution.md) | Ledger write commands wrap the engine; the actor is attributed at the seam      | Accepted (amended by ADR-037, ADR-039)          | 2026-06-13 |
| [011](ADR-011-deposit-prepayment-over-application-policy.md)         | An application may not exceed the open receivable (warn + block)                | Accepted                                        | 2026-06-13 |
| [012](ADR-012-openapi-client-drift-gate.md)                          | Enforce the generated API client with a build-time OpenAPI drift gate           | Accepted (amended by ADR-030, ADR-042)          | 2026-06-15 |
| [013](ADR-013-composite-org-dimension-fks.md)                        | Promote the journal-dimension FKs to composite `(org_id, id)`                   | Accepted                                        | 2026-06-20 |
| [014](ADR-014-reconciliation-engine-and-lock.md)                     | Bank reconciliation — engine placement, clearance model, and the hybrid lock    | Accepted                                        | 2026-06-20 |
| [015](ADR-015-csv-statement-import-and-matching.md)                  | CSV bank-statement import, auto-match, and dedup                                | Accepted                                        | 2026-06-21 |
| [016](ADR-016-reporting-read-layer.md)                               | Reporting read layer — Approach C: Accounting owns the statement engine         | Accepted                                        | 2026-06-22 |
| [017](ADR-017-rent-proration.md)                                     | Rent proration method                                                           | Accepted                                        | 2026-06-23 |
| [018](ADR-018-management-fee-rounding.md)                            | Management-fee rounding for the owner disbursement run                          | Accepted                                        | 2026-06-23 |
| [019](ADR-019-bulk-run-engine-and-batch-posting.md)                  | Bulk run engine and batch posting                                               | Accepted (amended by ADR-028, ADR-033, ADR-037) | 2026-06-23 |
| [020](ADR-020-opening-balance-posting.md)                            | Balance-forward opening-balance posting model                                   | Accepted                                        | 2026-06-23 |
| [021](ADR-021-migration-toolkit.md)                                  | Migration toolkit architecture & verification gate                              | Accepted                                        | 2026-06-23 |
| [022](ADR-022-e2e-in-ci-and-a11y-gate.md)                            | e2e in CI + automated accessibility gate                                        | Accepted                                        | 2026-06-30 |
| [023](ADR-023-visual-regression.md)                                  | Visual regression (CI-only Linux baselines)                                     | Accepted                                        | 2026-07-01 |
| [024](ADR-024-changelog-cut-policy-gate.md)                          | Enforce the changelog cut policy with a CI gate                                 | Superseded by ADR-057                           | 2026-07-16 |
| [025](ADR-025-error-contract-and-observability.md)                   | Error contract, correlation ids, and diagnostic logging                         | Accepted (amended by ADR-031)                   | 2026-07-19 |
| [026](ADR-026-deposit-disposition-owner-attribution.md)              | A deposit disposition carries its collection's owner attribution (invariant I7) | Accepted                                        | 2026-07-31 |
| [027](ADR-027-prod-private-networking-and-migration-job.md)          | Production private networking and migrations as a Container Apps Job            | Accepted (amended by ADR-061)                   | 2026-08-02 |
| [028](ADR-028-platform-capability-model.md)                          | Platform capability model — feature flags, entitlements, and the money rule     | Accepted                                        | 2026-08-03 |
| [029](ADR-029-frontend-linting-with-oxlint.md)                       | Frontend linting with `Oxlint` and type-aware `tsgolint`                        | Accepted (amended by ADR-030)                   | 2026-08-10 |
| [030](ADR-030-hey-api-and-typescript-7.md)                           | Generate the frontend API client with Hey API across a TypeScript 7 boundary    | Accepted                                        | 2026-08-10 |
| [031](ADR-031-compiled-il-architecture-guards.md)                    | Inspect compiled IL for architecture guards                                     | Accepted                                        | 2026-08-10 |
| [032](ADR-032-microsoft-testing-platform-v2.md)                      | Execute xUnit tests with Microsoft Testing Platform v2                          | Accepted                                        | 2026-08-11 |
| [033](ADR-033-late-fee-eligibility-and-rent-obligation-link.md)      | Late-fee eligibility and rent-obligation linkage                                | Accepted (amended by ADR-034, ADR-037)          | 2026-08-13 |
| [034](ADR-034-computed-fifo-receivable-allocation.md)                | Computed FIFO receivable allocation and charge due dates                        | Accepted                                        | 2026-08-13 |
| [035](ADR-035-single-active-lease-financial-attribution.md)          | One active lease supplies tenant financial attribution                          | Superseded by ADR-037                           | 2026-08-13 |
| [036](ADR-036-effective-dated-property-ownership-transfer.md)        | Effective-dated property ownership transfers preserve deposit responsibility    | Accepted                                        | 2026-08-13 |
| [037](ADR-037-effective-dated-lease-attribution.md)                  | Effective-dated lease attribution and non-overlapping terms                     | Accepted                                        | 2026-08-16 |
| [038](ADR-038-derived-financial-standing-and-occupancy.md)           | Derive tenant financial standing and unit occupancy                             | Accepted                                        | 2026-08-17 |
| [039](ADR-039-durable-actor-attribution.md)                          | Actor attribution is durable                                                    | Accepted                                        | 2026-08-18 |
| [040](ADR-040-statement-delivery-history.md)                         | Statement delivery is an append-only history                                    | Accepted (amended by ADR-045)                   | 2026-08-18 |
| [041](ADR-041-durable-keyring-and-proxy-trust.md)                    | The keyring is durable, and proxy trust is declared                             | Accepted                                        | 2026-08-18 |
| [042](ADR-042-explicit-host-process-lifecycle.md)                    | Make host process lifecycle explicit                                            | Accepted                                        | 2026-09-02 |
| [043](ADR-043-account-security-lifecycle.md)                         | Account security has an application and operator lifecycle                      | Accepted (amended by ADR-049)                   | 2026-09-06 |
| [044](ADR-044-audit-log-review-surface.md)                           | Audit-log review is a separate read, and payloads are withheld by origin        | Accepted (amended by ADR-051)                   | 2026-09-11 |
| [045](ADR-045-statement-carry-forward.md)                            | A statement carries forward from the one issued before it                       | Accepted                                        | 2026-09-13 |
| [046](ADR-046-simulated-payment-recognition.md)                      | Recognize simulated payments from explicit bank evidence                        | Accepted (amended by ADR-052)                   | 2026-09-26 |
| [047](ADR-047-owner-facing-description-and-internal-note.md)         | A journal entry's description is owner-facing; staff notes are separate         | Accepted                                        | 2026-09-29 |
| [048](ADR-048-per-persona-row-level-security.md)                     | Per-persona row-level security inside the organization                          | Accepted                                        | 2026-09-29 |
| [049](ADR-049-portal-invitations-and-enrollment.md)                  | Portal invitations bind an explicit identity before granting access             | Accepted                                        | 2026-09-30 |
| [050](ADR-050-refund-checks.md)                                      | Refund checks post at issue and derive their status from the bank register      | Accepted (amended by ADR-059)                   | 2026-10-01 |
| [051](ADR-051-blank-stock-micr-details.md)                           | Blank-stock checks draw their own E-13B glyphs, and bank numbers are write-only | Accepted (amended by ADR-059)                   | 2026-10-02 |
| [052](ADR-052-guarded-simulated-payment-return.md)                   | A returned simulated payment posts only as a guarded full reversal              | Accepted                                        | 2026-10-04 |
| [053](ADR-053-processor-fees-and-batched-settlement.md)              | Processor fees stay out of the trust journal; a payout posts as one tied batch  | Accepted                                        | 2026-10-05 |
| [054](ADR-054-stripe-sandbox-adapter.md)                             | A Stripe sandbox adapter proves the seam; a payout waits for bank evidence      | Proposed                                        | 2026-10-07 |
| [055](ADR-055-test-coverage-measurement.md)                          | Measure what the test suites exercise, and gate nothing on the figures          | Accepted (amended by ADR-056)                   | 2026-10-12 |
| [056](ADR-056-scenario-catalogue.md)                                 | Every journal event type and route has a scenario or a recorded exemption       | Accepted                                        | 2026-10-12 |
| [057](ADR-057-changelog-section-per-merge.md)                        | Give every merge its own changelog section                                      | Superseded by ADR-058                           | 2026-11-03 |
| [058](ADR-058-stamp-changelog-on-tag.md)                             | Stamp each merge's changelog section after it lands                             | Accepted                                        | 2026-11-20 |
| [059](ADR-059-refund-check-printability.md)                          | Prove refund checks are printable before issuance commits                       | Accepted                                        | 2026-11-29 |
| [060](ADR-060-hosted-demo-deployment.md)                             | Host the seeded demo on a scale-to-zero app                                     | Accepted (amended by ADR-061)                   | 2026-12-15 |
| [061](ADR-061-private-staging-images.md)                             | Deploy two private images to staging                                            | Accepted (amended by ADR-062)                   | 2026-12-16 |
| [062](ADR-062-failed-release-response.md)                            | Return a failed release only when the books are proven sound                    | Accepted                                        | 2026-12-24 |

## Status legend

- **Proposed** — under discussion, not yet in effect.
- **Accepted** — in effect; the codebase should reflect it.
- **Accepted (amended by ADR-XXX)** — still in effect; a later record executes or modifies a
  named part of it (noted in both files' headers) without replacing the decision.
- **Superseded by ADR-XXX** — replaced; kept for the historical record.
