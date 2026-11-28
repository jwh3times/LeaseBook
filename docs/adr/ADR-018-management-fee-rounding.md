# ADR-018: Management-fee rounding for the owner disbursement run

- **Status:** Accepted
- **Date:** 2026-06-23
- **Milestone:** M6 (plan-local WP-4 — not a `docs/ROADMAP.md` WP id)

## Context

The owner disbursement run (WP-4) folds the management-fee assessment into a single per-owner
posting batch. A rounding rule is required so that fee amounts are deterministic and auditable.

## Decision

`fee = Round(equity × bps / 10000, 2, MidpointRounding.AwayFromZero)`

All arithmetic uses `decimal` (C#) / `NUMERIC(14,2)` (Postgres). Never `float`/`double`.

**Ordering:** `ManagementFeeAssessed` is posted FIRST; this reduces owner equity by `fee` before
the `OwnerDisbursed` guard checks the reserve floor (`GuardReserveFloorAsync` sees equity_after_fee).

**Property-level fee override (Phase-1 simplification):** The disbursement aggregates the
owner's entire equity across all properties; per-property equity decomposition is not performed.
Therefore only the owner-level default bps (`owners.default_mgmt_fee_bps`) is used. Property-level
overrides require per-property equity decomposition (future work, #310).

**Amendment (2026-11-28, #785): the property override is removed.** A `properties.mgmt_fee_bps`
column and an `IManagementFeeConfig` resolver (property override, else owner default) were built in
M2 ahead of this decision. No fee run ever read them, so an override set through the property API was
stored, returned and silently ignored. The column, the field on the property commands and read, and
the unused resolver were removed. The property create and edit requests now refuse an unknown
`mgmtFeeBps` with a 400 rather than dropping it. #310 brings a per-property rate back together with
the equity decomposition that gives it a meaning.

**Owners with no configured bps** receive `fee = 0` (no fee entry posted).

**Equity basis:** Cash+both (the owner's distributable cash balance per §C.6/P30). This is the
`Operating` field from `GetOwnerBalances`, which queries `owner_equity` lines with
`basis IN ('cash', 'both')`. Accrual-only charges (e.g. `RentCharged`) do NOT increase
distributable equity — only cash receipts (`PaymentReceived`, `DepositApplied`, etc.) do.

## Alternatives considered

- **Truncate (floor):** Favors PM but inconsistent with rounding convention.
- **Banker's rounding:** Statistically unbiased but PM industry expects deterministic half-up.
- **Property-level fee:** Requires per-property equity decomposition not implemented in Phase 1.
- **Accrual equity basis:** Would include uncollected rent — violates trust accounting (you can't
  disburse money not yet in the trust account).

## Consequences

- `MgmtFee.Compute(equity, bps)` is a pure static function, unit-testable without DB.
- Golden-file lock of fee + disburse amounts in integration tests provides regression safety.
- Phase-2 work: decompose equity by property and apply property-level bps overrides.
- The DuplicateSourceRefException catch is the idempotency backstop if the run is retried with
  the same source_refs; if equity is zero after disbursement, a re-run excludes the owner
  (correct — there is nothing left to disburse).

## Revisit trigger

Reopen when a real org needs **property-level fee overrides** — that requires the per-property
equity decomposition this ADR deliberately defers — or if the C1 compliance review redefines
either the distributable-equity basis (today: cash+both) or the rounding convention (today:
`AwayFromZero`). Both are fiduciary-policy calls the external review is expected to confirm or
replace.
