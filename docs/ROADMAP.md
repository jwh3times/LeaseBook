# LeaseBook Roadmap

- **Audience:** Evaluators, contributors, and maintainers
- **Status:** Living public direction
- **Owner:** Maintainers
- **Last reviewed:** 2026-12-23

LeaseBook is pre-release software. This page communicates shipped capabilities and broad product
direction; it is not an implementation plan or a commitment to specific dates. Detailed sequencing,
security findings, compliance workpapers, and customer-specific planning are maintained privately.

## Current State

Milestones M0-M7 are complete:

- Foundations: authentication, authorization, organization isolation, audit, CI, and the design system.
- Trust accounting: the double-entry journal, posting templates, dual-basis reads, and invariant,
  property-based, and golden-file verification.
- Directory and workflow: owners, properties, units, tenants, leases, dashboard, and search.
- Tenant ledger: payment and charge entry, deposits, prepayments, reversals, audit detail, and CSV
  export.
- Banking and reconciliation: projected bank registers, statement import, matching, reconciliation,
  period locking, and immutable reports.
- Reporting and operations: owner statements, fiduciary tie-outs, PDF/CSV reports, and bulk rent,
  late-fee, and owner-disbursement runs. Late-fee terms are configurable in the app — organization
  defaults with per-lease overrides — within the North Carolina statutory cap, which is applied
  automatically and is not a setting.
- Migration and onboarding: staged CSV import, opening-balance posting, verification, sign-off, and
  import-first onboarding.

Hardening and beta readiness are in progress. Shipped so far:

- **Quality gates.** End-to-end coverage in CI, automated WCAG 2 AA accessibility checks,
  visual-regression coverage for money-critical states, and a boot check that starts the released
  container stack rather than only building the image.
- **Security.** A hardening pass (security headers and a content-security policy, enforced admin
  MFA, authentication rate limiting, encrypted MFA secrets at rest — with the keys protecting them
  stored durably rather than alongside the running process, and wrapped by a managed key where a
  deployment supplies one — and production startup configuration guards), production safeguards for
  development seed data, and CSV formula-injection protection. Sessions are time-bounded and
  centrally revocable: a sign-in lasts at most twelve hours however active it is, and signing out
  ends that account's sessions on every device rather than only the browser in use.
- **Diagnostics.** A uniform API error contract with machine-readable codes and support-reference
  correlation ids, safe user-facing error messages, and application logging wired to Application
  Insights — see the error diagnostics runbook and ADR-025.
- **Continuous fiduciary verification.** The trust-accounting invariants now run automatically each
  night across every organization, sharing a single code path with the on-demand check so the two
  cannot diverge, and record any violation under a stable event identifier. Scheduling is disabled
  by default and enabled in production; routing those events to an operator as an alert depends on
  a deployed environment and is not yet exercised.
- **Audit support.** A one-click trust compliance pack that bundles the period trust-equation
  tie-out, the trust-account ledger, the deposit-liability register, finalized reconciliation
  snapshots, and a money-touching audit extract for a fully reconciled period.
- **Migration close-outs.** An imported opening balance can be corrected before sign-off through an
  audited reversal-and-revision path, and un-swept management fees held in a trust account import
  as a first-class opening position that must be attested before go-live.
- **Measurement and fixtures.** A documented read-path latency budget measured against a
  design-scale synthetic organization, and an all-scenario fixture organization that exercises every
  posting template, workflow, and report under golden-file lock.
- **Register workflow gaps.** Staff record from the bank register a sweep of the property manager's
  held fees, an owner's contribution into trust, and a vendor payment from an owner's funds against
  a property, so each of those bank lines has an entry to match. A vendor directory, work orders and
  invoice approval remain maintenance-phase work.
- **Authored Azure infrastructure.** Environment templates and deployment workflows exist. The
  **Release to demo** workflow deploys the public synthetic staff demo at
  `https://demo.leasebook.io` (ADR-060) under operator approval; enabling the dev and prod workflows
  for customer hosting requires operator-held cloud access.

Phase 2 now includes tenant own-ledger access and a read-only owner portal, both with per-request
identity checks, database row-level boundaries for each portal persona, account security and
sign-out. Owners see their balance held in trust, their
disbursements and activity, and the statements issued to them. Phase 2 also adds one-time simulated
payments in a dedicated development fixture. Durable processing and explicit simulated bank evidence
exercise the real Accounting receipt path, including processor fees and payouts that post whole or
not at all. A second development-only mode collects the same payments through a Stripe sandbox with
test payment methods; a payout it reports is held until separate bank evidence arrives, and that
adapter is still a proposal. No real money moves in either mode. Staff can issue, print and void refund checks for held
deposits and prepaid credit, on pre-printed check stock or on blank stock with a MICR line LeaseBook
prints itself. Production enrollment, owner-initiated actions and live online payments remain future
work. See the
[payment simulation runbook](runbooks/payment-simulation.md).

## Near-Term Priorities

Before beta, the project is focused on:

- Completing security, accessibility, performance, and operational hardening.
- Validating trust-accounting behavior and migration workflows against real operating scenarios.
- Completing compliance review and documented data-handling procedures.
- Closing remaining workflow gaps found during beta-readiness testing.

The synthetic staff demo is public at `https://demo.leasebook.io` (ADR-060). Production and
customer hosting are not publicly deployed. Production deployment, backup, restore, live telemetry,
and alerting work is consolidated and deferred until the maintainer elects to prepare the app for
public distribution.

Work is considered ready only when the accounting invariants, organization-isolation guarantees, documented
interaction budgets, and relevant automated gates remain green.

## Later Direction

Further product areas include online payments, production tenant and owner enrollment, fuller lease
management, maintenance workflows (a vendor directory, work orders and invoice approval), and
vacancy/listing workflows. Detailed scope and ordering
will be defined at each phase boundary rather than inferred from this summary.

## Sources of Truth

- [Architecture](architecture.md) describes the system as implemented.
- [Accounting](accounting.md) describes the trust-accounting model and shipped workflows.
- [Architecture Decision Records](adr/README.md) record durable engineering decisions.
- [Changelog](../CHANGELOG.md) records released capabilities.

The code and accepted ADRs supersede this roadmap when implementation details differ.
