# How LeaseBook keeps the books

- **Audience:** Contributors, operators, and reviewers
- **Status:** Living accounting guide
- **Owner:** Maintainers
- **Last reviewed:** 2026-12-01

This is the canonical public explanation of the shipped trust-accounting model, written so a
property manager, bookkeeper, or attorney can evaluate it without reading C#. The Accounting module
and its invariant, property-based, and golden-file suites are the executable truth; accepted
accounting ADRs record why the model takes its current shape. Cross-agent implementation constraints
live in [`AGENTS.md`](../AGENTS.md).

## The one ledger

Everything is a **double-entry journal**. Each event writes one _entry_ made of _lines_; within an
entry the debits equal the credits. Nothing is ever edited or deleted after it is posted — a mistake
is fixed by posting a linked **reversal** (an equal-and-opposite entry), so the history is always the
truth of what happened and when. Every tenant statement, owner statement, bank balance, and deposit
register is a **query over this journal**, never a separately maintained number that could drift.

## The accounts (and why classes matter)

Every line points at an account, and every account has a **class**. The class — not a report filter —
is what keeps fiduciary money straight:

| Class               | What it holds                                                                     |
| ------------------- | --------------------------------------------------------------------------------- |
| `trust_bank`        | Money in an operating trust or security-deposit trust account — held _for_ others |
| `owner_equity`      | How much of the trust belongs to each owner                                       |
| `tenant_receivable` | What a tenant owes (rent, fees) — a promise, not cash                             |
| `deposit_liability` | Security deposits and prepayments — money we **owe back** until it is applied     |
| `pm_income`         | Held PM fees: fees earned and not yet swept, plus any PM contribution             |
| `pm_operating_bank` | The property manager's own **PM operating account**                               |

The crucial separation: **`pm_income` can never carry an owner's name.** It is enforced at the
database level (a line tagged owner-and-PM-income is rejected), so the manager's fee income can never
appear on an owner's statement. Only the earned part of it is income: the management-fee report leaves
out a PM contribution, and an opening position, along with their voids. Likewise security deposits and prepayments are **liabilities** — they
are not income, and they do not become income until they are actually applied.

### Bank purpose fixes the trust boundary

**Bank accounts** is the generic category for every real-world account configured in LeaseBook. Each
one receives an immutable **bank purpose** when it is created; that purpose determines the account
class and whether the account participates in the trust equation:

| Bank purpose                   | API value   | Account class       | Trust equation |
| ------------------------------ | ----------- | ------------------- | -------------- |
| Operating trust account        | `trust`     | `trust_bank`        | Inside         |
| Security-deposit trust account | `deposit`   | `trust_bank`        | Inside         |
| PM operating account           | `operating` | `pm_operating_bank` | Outside        |

The generic label is never **trust bank accounts**, because that would incorrectly include the PM
operating account. Likewise, **operating account** is not shorthand for the operating trust account:
the unqualified phrase can be mistaken for the PM operating account. Bank purpose cannot be changed
after creation because changing it would move an existing account across the fiduciary boundary.

### Dashboard figures keep unlike money separate

The dashboard uses four deliberately narrow financial terms:

- **Trust total** sums only the cash-basis book balances of `trust_bank` accounts. The PM operating
  account is company cash outside the fiduciary boundary and is excluded from both the total and the
  dashboard's trust-account panel.
- **Owner operating balance** is cash-basis owner equity before a prospective fee or reserve. It is
  shown in the owner table, but it is not called payable or available for disbursement.
- **Available to disburse** applies the same per-owner policy as the disbursement run: compute the
  management fee on current cash-basis owner equity, subtract it, retain the configured reserve, and
  include only a positive remainder. The dashboard sums those per-owner results.
- **Tenant payments received** is the net trust-bank cash movement from `PaymentReceived` events in
  the calendar month. A payment counts in the month received even when it settles a prior-month
  charge; owner contributions and other owner-equity credits do not count. Because one payment may
  settle rent, fees, or an excess prepayment, the product does not relabel this figure “rent
  collected.”

**Scheduled rent** is shown separately: it is the month's rent-run billing amount for non-pending
lease terms effective during the period, with the rent run's actual-days proration. It is a billing baseline, not a
collection target and not the denominator of a collection percentage.

## Two bases, one set of books

Every line is tagged **cash**, **accrual**, or **both**:

- _accrual_ records what is owed/earned when it happens (rent charged today is income today).
- _cash_ records money when it actually moves (rent is income when the tenant pays).
- _both_ means the line counts in either view (a deposit hitting the bank is simultaneously real
  cash and a real liability).

Because the basis is just a tag, the cash and accrual views are two readings of the **same** journal —
they can never disagree about the past. (Technical note for implementers: a `both` line belongs to
each basis, so a balance is "this basis plus both," never a blind sum of all three tags.)

**Where a basis is chosen, and where it is not.** Choosing a basis only means something where the two
readings differ. Owner equity is the figure that moves: it is credited when rent is _charged_ on the
accrual basis and when the money _arrives_ on the cash basis, so the owner statement and the
all-owner balances report each let you pick one — and each labels the basis the figures were actually
computed on rather than the one that was asked for. Nothing else on offer moves: bank balances, held
deposits and management-fee income are posted `both` and read identically either way, and a
receivable exists only on the accrual basis. Offering a basis for any of those would assert a
difference that does not exist.

Money movement is never a choice. Owner disbursements, the folded management fee, and the dashboard's
available-to-disburse figure are all decided on the **cash** basis, because the trust account can only
pay out money it has actually received. The basis a figure may be _read_ on is not a basis money may
be _moved_ on.

## A worked month

A tenant, Jasmine, rents a unit from an owner, Renée's client.

1. **Rent charged ($1,450).** Jasmine now owes $1,450 (receivable up) and the owner has earned $1,450
   (owner equity up). _Accrual only_ — no cash has moved yet.
2. **Payment received ($1,450, ACH into the operating trust account).** That account goes up $1,450
   (cash in). This clears her receivable (accrual) and turns into the owner's cash income (cash). If she had
   **overpaid**, only the part covering what she owed would clear the receivable; the rest would be
   booked as a **prepayment liability** — money we hold for her — never as a negative balance.
3. **Management fee assessed ($290).** The owner's equity goes down $290 and the manager's
   `pm_income` goes up $290. The fee is _held in the operating trust account_ for now (it is the
   manager's money, sitting there until it is moved out).
4. **Fees swept ($290, operating trust account → PM operating account).** The $290 moves between those
   accounts; the income attribution moves with the cash. Net income is unchanged —
   the money just changed pockets.
5. **Owner disbursed ($8,200).** The owner's equity and operating trust account go down by the same
   amount. A disbursement is refused if it would take the owner below their configured reserve.

A **security deposit** follows a different rule on purpose: when collected it increases the deposit
security-deposit trust account and a deposit _liability_ — and books **no income at all**. It only becomes income (or
clears a charge) when it is actually **applied** at move-out, and that recognition is identical in the
cash and accrual views.

A deposit is also tagged with the **owner** whose property it was collected for, so an owner can see
the deposit money being held on their behalf next to their operating balance. That tagging is
**symmetric**: when the deposit is later applied or refunded, the release is booked against the _same_
owner it was collected under, so the owner's held-deposit figure comes back down as well as up
(**[ADR-026](adr/ADR-026-deposit-disposition-owner-attribution.md)**). A tenant **prepayment** is
different — it is money held against that tenant's own future rent, so it carries no owner tag in
either direction, and a prepayment refund does not invent one.

If the property is sold while a deposit remains held, the explicit ownership-transfer workflow
(**Transfer ownership** on the property page) posts `DepositResponsibilityTransferred`: one balanced entry debits the seller's held-deposit bucket and
credits the buyer's bucket for each tenant and deposit bank as of the effective date. No cash moves,
and the seller's owner equity does not move; a sale settlement is separate work. The handoff is
rejected in a closed accounting period or a reconciled deposit-bank month. See
[ADR-036](adr/ADR-036-effective-dated-property-ownership-transfer.md). Future-dated transfers are
rejected; scheduling a closing requires a separate workflow. A backdated transfer is also rejected
when later seller-attributed deposit activity has changed the position: reverse and re-post that
later activity under the effective owner before recording the transfer.

## The trust equation (the safety check)

At all times, for every operating trust account and security-deposit trust account:

> **bank book balance = owners' equity + deposit/prepayment liabilities + PM fees held in that bank**

In words: every dollar sitting in a trust account is accounted for as belonging to an owner, owed back
to a tenant, or being a fee not yet swept. If this is ever off by a cent, something is wrong. The
engine tests this continuously, and a `check-invariants` command can verify it for any organization on
demand.

The same sweep checks the companion rules: every entry balances in each basis, no management-fee
income line carries an owner's name, no held deposit or prepayment can go negative — and, because a
deposit is owner-tagged, no _owner's_ held-deposit position can go negative either. That check is
what catches a release booked against a different owner than the collection: the tenant's own total
would still come to zero while the owner's column silently stayed high. Prepayments get the same check
per **bank**: no bank's held prepayment for a tenant can go negative, which catches credit applied from
a bank that never received it. So do the PM's held management fees: no bank's can go negative, trust or
PM operating, whatever took them there — a bank fee, a transfer, a processor fee larger than the one
quoted, or a staff void. Each of those is refused at posting when it would go below zero; the check
catches a journal that got there anyway.

The sweep also checks one thing that is not about balances at all: that every kind of event crediting
an owner is one the statement knows how to present. If a new kind of transaction reaches an owner's
money without being given a place on the statement, the statement refuses to render rather than
leaving the line out — so this is caught the same night rather than when an owner asks for a document
that will not open. The
[local-development runbook](runbooks/local-dev.md#checking-the-accounting-invariants) lists the full
sweep.

## Fixing mistakes

Posted entries are never altered. To correct one, the system posts a **reversal**: the same lines with
debits and credits swapped, linked back to the original, dated into the current open period (never a
closed one). The original and its reversal net to zero in every report. An entry can be reversed at
most once, and a reversal cannot itself be reversed.

A void needs a reason, and the reason is **staff-only**: it is stored as the reversal's internal note
(see below). The reversal's owner-facing description names what it corrects, `Void — {original
description}`, so an owner statement shows that a correction happened and to what, but not why
(ADR-047). Reversals posted before this change keep their original `VOID: {reason}` text, because posted
rows and issued statements are never rewritten.

## Refund checks

A held deposit or prepaid credit goes back to the tenant as a **refund check**
([ADR-050](adr/ADR-050-refund-checks.md)). Issuing the check posts `RefundIssued` on the issue date:
the held liability and the trust bank fall together, so the trust equation holds throughout. The bank is
the one that **holds the liability** — the deposit's exact collection bucket (bank, property and owner,
ADR-026) or the bank holding the prepayment — never a bank the user picks. When a tenant's held funds
sit in more than one bucket, the user chooses the bucket. The check number is part of the posted
description (`Refund check #1043 — security deposit`), and is unique per bank account.

Before the issue commits, LeaseBook renders the check using that bank account's current stock and
print settings. A failed render leaves the funds held and the check number available. Printing is
separate and uses the settings in effect when staff print or reprint
([ADR-059](adr/ADR-059-refund-check-printability.md)).

Until the bank pays it, the check is an outstanding withdrawal in the register; it clears and reconciles
like any other line. A refund check is voided **from the check**, not with the generic void (which
refuses it): the void is refused once the check has cleared, and otherwise posts a linked reversal that
restores the held funds and clears the withdrawal and its reversal together, since neither reaches the
bank. A misprinted check is voided and reissued on the next number.

## Closing a period

Two independent locks keep settled history settled. Each month is an accounting **period** that can be
**closed** for the whole organization; the engine then refuses to post into it, and corrections for a
closed month post into the current open month instead. Separately, **reconciling one bank account** for a
month locks _that account's_ month (see "Banking" below) — a finer-grained lock that is what month-end
reconciliation actually uses. A post is rejected if either lock covers it.

## Which day it is

The books keep the organization's calendar, not the server's. Each organization's settings carry a US
time zone (Eastern unless an administrator chooses another), and whenever the system works out
"today" or "the current month" it reads the clock in that zone. At 21:00 Eastern on 31 October it is
still 31 October for an Eastern organization, though the UTC date is already 1 November. A void with no
date of its own is dated that day, the late-fee run assesses on it, the current lease and occupancy are
read for it, and a statement, run or report with no period named opens on its month
([ADR-037](adr/ADR-037-effective-dated-lease-attribution.md)).

Money that moves in or out cannot be dated after that day: a payment received, a deposit or prepayment
collected or applied, deposits moved with a sale, a void, a refund check or its void, and a bank fee,
interest, transfer, PM contribution, fee sweep, owner contribution or vendor payment. Each has happened by the day it is recorded, so a later date is refused
(`posting_date_in_future`). A charge or a credit may be billed ahead, and so may the rent, late-fee and
disbursement runs, which date their entries by the period they bill. A processor's settled payment is
dated by its bank evidence and is not refused this way.

## Writing entries through the ledger composer

Money first moves through the UI in M3. The tenant-ledger composer never builds journal lines itself —
it sends a small **command** that the server wraps around the existing posting engine, so there is still
exactly one write path to the journal. The command carries only a tenant id plus the amount/date/method,
a description and an optional internal note; the owner, property and unit are resolved server-side from the tenant's **lease effective on
the command's accounting date** (a post with no effective lease is rejected, never guessed). Each
command maps to one business event:

| Command (endpoint)                                    | Business event                                                                   |
| ----------------------------------------------------- | -------------------------------------------------------------------------------- |
| `POST /tenants/{id}/payments`                         | `PaymentReceived` (ACH/Card/Check/Cash)                                          |
| `POST /tenants/{id}/charges`                          | `RentCharged` (rent) or `FeeCharged` (late / maintenance-recharge / other)       |
| `POST /tenants/{id}/credits`                          | `CreditIssued`                                                                   |
| `POST /tenants/{id}/deposits`                         | `DepositCollected`                                                               |
| `POST /tenants/{id}/prepayments`                      | `PrepaymentReceived`                                                             |
| `POST /tenants/{id}/deposit-applications`             | `DepositApplied` (to owner income, or against charges)                           |
| `POST /tenants/{id}/prepayment-applications`          | `PrepaymentApplied`                                                              |
| `POST /api/refund-checks`                             | `RefundIssued` (a refund check; see "Refund checks")                             |
| `POST /entries/{id}/void`                             | a linked reversal (see "Fixing mistakes")                                        |
| `POST /directory/properties/{id}/ownership-transfers` | `DepositResponsibilityTransferred` plus the effective-dated Directory transition |

Every submit carries a client-minted **idempotency key** (`sourceRef`), so a double-click or retry maps
to "already posted" rather than posting twice. `GET /tenants/{id}/ledger.csv` exports the on-screen
ledger.

**Owner-facing descriptions and staff-only notes (ADR-047).** Every entry has one **description**, and
it is owner-facing: the owner statement prints it, in the PDF, the CSV and the issued copy. The API
field is `description` (it was called `memo` before, which read as internal); on a credit and a
deposit application the owner-facing text is the `reason`. Anything the owner should not read goes in
the optional **internal note** (`internalNote`). The note is written once, when the entry posts, and
cannot be edited afterwards, like the rest of the entry. It is never read by the owner statement or
either portal. Staff see it beside the description on the tenant ledger and its CSV, the bank register
(whose search also matches it), the trust-ledger report, the compliance pack and the staff statement
view. The staff statement view reads notes from a separate route,
`GET /api/statements/{ownerId}/internal-notes`, so the statement record that is rendered and issued
never carries one. Entries the system posts on its own (runs, sweeps, transfers, opening positions)
have no note, with one exception: every reversal carries its void reason as its note, including the
reversal the import supersede path posts. A request that still sends `memo` is rejected with a 400
rather than posted without its text.

**The over-application rule (ADR-011).** A payment that exceeds what the tenant owes auto-splits the
excess into a prepayment. An _application_ has no such overflow, so applying a deposit **against charges**
— or applying a prepayment — that would exceed the tenant's open receivable is **rejected**
(`insufficient_receivable`); the composer asks the user to lower the amount. Applying a deposit **to owner
income** (damages) is deliberately _not_ capped — damages legitimately exceed any rent owed. This sits
alongside the existing rule that an application can never exceed the deposit/prepayment actually held.

**A credit is bounded the same way (ADR-011 addendum).** A goodwill credit moves no cash, so one larger
than what the tenant owes would leave them owing less than nothing with no money held behind it. The
engine refuses it (`insufficient_receivable`) unless the request sets `allowUnappliedCredit`, which only an
administrator may do: anyone else is refused with a 403 (`unapplied_credit_requires_admin`). A credit
that went past the receivable this way is marked `unapplied` on its entry. The tenant ledger read reports
`owed`, the open receivable never below zero, and the credit form shows it and checks against it. It can
be more than the ledger balance, because a held prepayment is not yet applied to anything.

**Which bank a prepayment is applied from.** Applying a prepayment draws on the bank that **holds** it,
as a refund does ([ADR-050](adr/ADR-050-refund-checks.md), addendum) — the liability release and the
owner's income both land on the bank the cash was collected into, never on one that did not receive
it. When the tenant's prepaid credit sits in more than one bank, the apply dialog lists those banks
with what each holds and the user chooses one (`prepayment_bank_ambiguous`); a bank that holds less
than the amount is refused (`insufficient_liability`), even when the tenant's total would cover it.

### Open charges, allocation and aging

The delinquency report reconstructs open charges as of its report date. Each charge carries a
contractual due date separately from its accounting date; the monthly rent run records the effective
lease due date even though the rent entry posts on the first of the month. Historical charges from
before this field existed fall back to their entry date because their former lease policy cannot be
reconstructed safely.

Tenant payments, applied deposits/prepayments and general credits reduce the oldest due charge
first. Charges with the same due date use stable journal order. A linked reversal removes both the
original activity and its mirror from allocation once the reversal is effective, so reversing a
payment reopens the original charge at the original age. Only the remaining amount of a charge enters
an aging bucket. The report's total is therefore gross open receivables; excess general credit is a
separate unapplied-credit amount and never makes a bucket negative. A payment overage is different:
the posting template holds it as a prepayment liability until an operator applies it to charges
(ADR-034).

Directory's tenant financial-standing projection keeps the past-due portion of those open charges
separate from unapplied credit. The credit amount combines unapplied general credit with held
prepayment liability as of the same date, so a tenant can correctly show both a delinquent balance
and credit on file. Neither amount is stored on the tenant row or maintained by an operator
([ADR-038](adr/ADR-038-derived-financial-standing-and-occupancy.md)).

### Tenant financial attribution

A non-pending lease supplies the owner, property and unit copied onto a new tenant-account journal
line when its inclusive term contains the event's accounting date. Lifecycle status alone is not the
selector: an ended lease remains effective historically inside its term, while a future or expired
active lease is not effective on the event date.

Create, update and activation reject overlapping non-pending terms for the same tenant or unit, and
PostgreSQL exclusion constraints enforce the same rule under concurrency. Pending terms may overlap
until activation. Sequential records may both retain an `active` lifecycle status when their terms do
not overlap.

A lease is ended by its end date, set from the tenant's ledger page (**Tenants → tenant → Edit
lease**), where its lease rent, deposit required and lifecycle status are edited too. A lease saved
as `ended` must have an end date: the status alone leaves the term open, so the rent run would keep
charging it. The entity import refuses a past or ended row with no lease end date for the same
reason, before creating its tenant. A new end date reverses nothing already posted: the dialog lists
the rent charged from the end date's month on, for the operator to void or credit. A changed lease
rent overwrites the stored one and applies to every rent charge not yet made, earlier months
included; charges already made keep their amount.

The property owner is then resolved for the event's accounting date from append-only ownership
transitions. Recording a transfer changes the current Directory owner and hands off only security
deposits still held on the effective date. A later backdated post uses the owner effective on its date,
but already-posted journal lines are never rewritten. Disposition guards read the exact
tenant/property/owner/bank bucket, so a post dated before the handoff cannot consume the buyer's
transferred liability.

Posted dimensions are immutable historical attribution. A later lease or directory change does not
move an existing journal line to another owner or property. Simultaneous occupancies require distinct
tenant accounts until Accounting has persisted per-lease receivable and liability allocation. See
[ADR-037](adr/ADR-037-effective-dated-lease-attribution.md) and
[ADR-036](adr/ADR-036-effective-dated-property-ownership-transfer.md).

## Who did it

Every posted entry records who is accountable, and the record is durable
([ADR-039](adr/ADR-039-durable-actor-attribution.md)). The authenticated user's id is stamped onto the
journal entry (`created_by`) and onto each `audit_events` row (`actor_user_id`); a reversal carries the
user who voided. Background jobs and most seeders write as the **system**, which names the process
that acted — `seed:demo`, `invariant-sweep` — in `actor_process`, with `actor_kind` saying which of the
two cases a row is. The scenario seeder instead writes as its seeded PMAdmin user, so the scenario
org's history reads as an admin operating it. A write that declares no actor at all is refused rather
than saved.

Entries and audit rows written before ADR-039 carry a null `actor_kind`. That is the honest reading:
for those rows the acting process is exactly the fact that was never recorded, so they are marked as
belonging to the earlier era rather than backfilled with a guess.

The per-entry audit trail (`GET /entries/{id}/audit`) returns the entry's and its reversal's rows
newest-first, resolving each actor to a name/email — an org-scoped identity lookup, so one company can
never see another's users. An automated write shows as `System (<process>)`; a row from before
ADR-039, which recorded no process, still shows as plain `System`. A person the lookup cannot resolve
— deleted, or belonging to another organization — shows as `Unknown user` rather than falling through
to `System`, because the row records that a _user_ acted and reading it as automated would be a false
attribution rather than a missing name. The compliance pack's audit extract and the administrator
review surface use the same label.

## Banking: the register, clearing & reconciliation (M4)

A **bank register** is the journal seen from one bank account: every line posted to that account, shown
statement-style (deposits = debits, withdrawals = credits), newest first. Like every other ledger it is a
_projection_ of the journal — nothing is independently maintained.

**Clearing.** A bank line is `uncleared`, `cleared`, or `reconciled`. That status is operational metadata,
not part of the immutable journal, so it lives in a side table (`bank_line_status`) the runtime may update —
the journal itself stays byte-stable. The register's **book** balance is every line; **cleared** is the
lines marked cleared or reconciled; **uncleared** is the difference. Absence of a status row means uncleared.

**Reconciling.** Reconcile-in-place takes the statement's ending balance and ticks uncleared lines until the
**difference reaches $0.00**, then **finalizes**. Finalize is rejected unless the difference is zero; on
success it marks the ticked lines `reconciled`, stores an **immutable report snapshot**, and **locks that
account for that month**. A later post carrying that bank account dated into a locked month is rejected
(`account_period_locked`) and surfaced in the composer the way an over-application is, offering only what
the reader can do: an administrator is pointed at the month's reconciliation history on Banking, and staff
are told to ask an administrator. A `PMAdmin` can **unlock** a finalized month from its row in that history,
giving a reason the audit log keeps with the acting user. The month then reads **Reopened**: postings dated
into it land again until it is finalized again, and items stay reconciled meanwhile. Reconcile-in-place
finalizes the organization's current month, read in its zone ("Which day it is" above) and never the
viewer's. Until the organization's settings are read, Finalize waits rather than guess the month (#740).
There is no bulk un-reconcile.

**A month's cleared balance.** A month reconciles to its own statement ([ADR-014](adr/ADR-014-reconciliation-engine-and-lock.md),
addendum of 2026-11-09). Its cleared balance is the lines the account's reconciliations stamped for that
month or an earlier one, plus the cleared, unreconciled lines assigned to it as it is finalized, and finalize
stamps only those. A line's date does not decide its month: a check written on 28 April and paid on 3 May
is assigned to May, the statement that shows it paid. Only a line dated on or before the month's last day can
be assigned to it (`reconciliation_line_not_assignable`). Only the organization's current month may be
finalized without naming its lines, and it is assigned every cleared, unreconciled line dated through its last
day. Any other month names them (`reconciliation_lines_required`): for a past month that default would count
the 28 April check in April. The engine takes the named lines, with the rest of any processor payout they
belong to, clears any that were uncleared, and checks them against the month's statement, so re-finalizing
April in June reaches zero at April's own balance and stamps none of May's or June's lines. Finalizing again
replaces the stored report, which then also records when the month first closed, who reopened it and why,
and when it closed again; the report it replaced stays in the audit trail. A reopened month's history row
offers **Finalize again**, which opens that month's reconcile view in place: the statement ending balance
prefilled from the stored one and editable, every unreconciled line dated through the month's last day,
cleared or not and none ticked, and the live difference the engine will compute. Lines of one payout tick
together, ticking an uncleared line clears it as the month finalizes, and Finalize is offered only at a zero
difference; a refusal is shown in the view with the month it names. A payout the engine would refuse for the
month, such as one with a line dated after its last day, is listed but cannot be ticked, with the engine's
reason beside it, so the difference never counts a line finalize would then refuse (#775).

**Months finalize in order.** Per bank account, a month cannot be finalized or unlocked while a later month
is finalized (`reconciliation_later_month_finalized`), and cannot be finalized while an earlier one is
reopened (`reconciliation_earlier_month_reopened`); each refusal names the month to act on first. To correct
April when May and June are finalized, an administrator unlocks June, then May, then April; April is
corrected and finalized, then May, then June. A month never reconciled blocks nothing, and a month after the
organization's current month cannot be started or finalized (`reconciliation_period_in_future`). Invariant
I12 sweeps the result: every finalized month nets to its statement and stamped no line dated after it.

**Bank-only adjustments.** Three posting templates cover the statement lines reconciliation needs that are
not tenant/owner activity: `BankFeeCharged` (a service charge — a PM operating cost), `InterestEarned`
(interest credited to the trust), and `TrustTransfer` (moving the PM's held fees between two of the
org's trust accounts). Each balances per basis and posts through the single journal write path. A fee, a transfer out of a bank and a fee sweep
(below) are paid from the PM's held fees there and only from them: each is refused
(`pm_fees_insufficient`) when it exceeds the lowest fees held in that bank on or after its date, and
invariant I11 reports any bank whose held fees are below zero. A transfer is refused (`transfer_bank_not_trust`) when either end is the PM
operating bank ([ADR-014 addendum](adr/ADR-014-reconciliation-engine-and-lock.md)). Staff record a fee,
a transfer, a PM contribution, a fee sweep, an owner contribution or a vendor payment (all four below)
from the bank register; interest has no screen until #307 settles who it belongs to.

**PM contributions.** When a charge is larger than the PM's held fees in a trust account, the property
manager covers it with its own money: `PMContribution` (`DR bank / CR pm_income@bank`, both bases)
records that deposit, so the bank and the held fees rise together and the trust equation still holds.
It is recorded from the same register dialog, into a trust account only (`contribution_bank_not_trust`
for the PM operating account), and keeps to the same period and reconciliation locks as a fee. The
held-fees floor stays strict: a contribution covers a charge dated on or after it, so staff record it
first and date the fee on or after it, putting the bank's own date in the internal note. A staff void is
held to the same floor: a void whose lines take held fees from a bank, such as voiding a management fee
already swept out, or a sweep the PM operating account has since spent from, is refused with
`pm_fees_insufficient` when they would go below zero there on its date or later. There is no cap on a contribution yet; whether one applies is an open compliance
question ([ADR-014 addendum, #720](adr/ADR-014-reconciliation-engine-and-lock.md)).

**Fee sweeps.** `PMFeesSwept` (`DR pm_operating_bank / CR trust bank`, with `pm_income` moving from the
trust bank's dimension to the operating bank's, all both bases) is the only way the property manager's
earned fees leave trust. Staff record it from a trust account's register dialog, operating or
security-deposit, as **Sweep PM fees**; the PM operating account has no such choice. It goes only to a
PM operating account (`sweep_bank_invalid` otherwise), keeps to the period and reconciliation locks of
both accounts, cannot be dated after the organization's today, and is held to the floor above. The
dialog prefills the amount with that floor at the chosen date, from
`GET /api/accounting/banks/{bankAccountId}/held-fees`, so it offers exactly what the posting accepts
([ADR-014 addendum, #743](adr/ADR-014-reconciliation-engine-and-lock.md)). How often fees must be swept,
and whether a cap applies, are open compliance questions.

**Owner contributions.** `OwnerContribution` (`DR trust bank / CR owner_equity`, both bases, tagged with
the owner, the property and the bank) records an owner's own money paid into trust, such as a float for
a repair or to cover a negative balance, so the bank and the owner's balance rise together. Staff record
it from an operating trust account's register dialog as **Owner contribution**, naming the owner and
the property; a security-deposit trust account and the PM operating account offer no such choice, and
the template refuses either (`contribution_bank_not_operating_trust`), however it is posted. The
property must belong to the owner on the contribution's date, after any ownership transfer
(`property_not_owned` otherwise), and it appears in the Contributions section of that property's
statement and the owner's, and in the owner portal. It keeps to the period and reconciliation locks
and cannot be dated after the organization's today
([ADR-014 addendum, #744](adr/ADR-014-reconciliation-engine-and-lock.md)). It is the owner's money,
never the property manager's: the PM's own money is a PM contribution, above.

**Vendor payments.** `VendorPaid` (`DR owner_equity / CR trust bank`, both bases, tagged with the owner,
the property and the bank) records a payment to a vendor, such as a plumber, from an owner's money in
trust, so the owner's balance and the bank fall together. Staff record it from an operating trust
account's register dialog as **Vendor payment**, naming the property, the payee (typed: there is no
vendor directory), a description and an optional reference such as a check number; a security-deposit
trust account and the PM operating account offer no such choice, and the template refuses either
(`vendor_payment_bank_not_operating_trust`). The owner charged is never named by the client: it is the
property's owner on the payment's date, after any ownership transfer (`property_not_found` for a
property that is not the organization's). The payment may spend the owner's whole operating balance,
reserve included, and never more: past zero it is refused with `reserve_floor`, and an owner
contribution recorded first covers it. The reference is plain text in the posted description, so the
register shows and searches it; nothing makes it unique. It appears under Operating expenses on that
property's statement and the owner's, and in the owner portal, keeps to the period and reconciliation
locks, and cannot be dated after the organization's today
([ADR-014 addendum, #745](adr/ADR-014-reconciliation-engine-and-lock.md)). Work orders, invoices and
their approval are later maintenance work.

**Processor fee differences.** `ProcessorFeeDifference` records the amount by which a payment
processor's fee differed from the fee quoted to the tenant
([ADR-053](adr/ADR-053-processor-fees-and-batched-settlement.md)). Like the bank-only adjustments it
moves only the PM's held fees in one bank and carries no owner, property or tenant dimension. A
surplus raises the bank and held fees. A shortfall lowers both and is guarded: it is refused
(`pm_fees_insufficient`) when it exceeds the lowest fees held in that bank on or after its date, the
same rule as a bank fee.

**Payout batches.** `PostPaymentSettlement` posts one processor payout as a batch, on the bank date and
in the trust bank that received it: a `PaymentReceived` receipt per payment, the guarded return of an
earlier receipt, and a `ProcessorFeeDifference` for each fee difference. It posts all of them or none.
The items post as receipts, surpluses, returns, then shortfalls, so each guard sees what the earlier
entries left. A refusal by any accounting rule undoes the batch to a savepoint and is returned as the
rule's code and the item it refused on, leaving the caller's transaction usable. Every entry's source
reference begins `payout:{payout reference}:`. The Payments simulation calls it to post a payout batch.

**Statement import.** A bank CSV can be imported (column-mapped, with saved per-bank mappings) and
auto-matched against uncleared register lines: an exact amount on a nearby date is a confident match that
clears the line on confirm; an exact amount on a far date is a suggestion; no amount match offers to create a
transaction. Re-importing the same statement is de-duplicated, never double-counted: a row repeating a line
already decided is skipped, and one repeating an undecided line brings that line into the new import for
review (ADR-015). A confirmation is refused whole unless every decision names an undecided line still in
that import, so one statement line never clears two register lines. Matching and clearing
always run through the accounting engine — the importer never writes the journal directly. A mapping that
names a column the file does not have is refused whole, naming each missing column, and nothing is stored;
the wizard fills a saved mapping only with the columns the file has and asks for the rest. The columns it
offers come from the server, read by the same reader the import uses, so every column offered maps. The
wizard's map step saves the columns chosen under a name for that bank account. Saving a name the account
already has replaces that mapping, and the wizard says so before the save.

A processor payout is one deposit at the bank and several lines in the register: a receipt for each
payment, and a line for each fee difference or return. Those lines are one group. A statement line
matches the group when the lines sum to it, and never one of them by itself. Clearing any line, or reversing its clearance,
from the import or from the register, does the same to every line of the payout.

## Statements & reporting (M5)

An **owner statement** is a period summary that shows a property manager's fiduciary story to an
owner: beginning balance, income received, operating expenses, any applied deposit or credit events,
owner contributions, disbursements, and the resulting ending balance. Like every other view in
LeaseBook, it is a **query over the double-entry journal** — there is no separately maintained
statement ledger that could drift. The statement is generated on demand and the same journal replay
that computes it also verifies it independently.

### How the engine categorizes owner-equity lines into sections

The journal holds every financial event as lines tagged with an `event_type`. When a statement is
generated, only lines carrying `account_class = 'owner_equity'` for the requested owner are
considered — this is what structurally excludes PM income (`pm_income` lines can never match). Those
lines are grouped by `event_type` using a single exhaustive map (`StatementSectionMap`):

| Event type(s)                                         | Statement section                                              |
| ----------------------------------------------------- | -------------------------------------------------------------- |
| `RentCharged`, `FeeCharged`, `PaymentReceived`        | Income — rent collected                                        |
| `ManagementFeeAssessed`, `VendorPaid`                 | Operating expenses                                             |
| `DepositApplied`, `PrepaymentApplied`, `CreditIssued` | Applied deposits & credits                                     |
| `OwnerContribution`                                   | Owner contributions                                            |
| `OwnerDisbursed`                                      | Owner disbursement                                             |
| `BalanceForward`                                      | Folded into beginning balance only; never an in-period section |

The map is _exhaustive by construction_: any event that posts to `owner_equity` but has no entry in
this map throws at runtime rather than silently dropping a line off the statement. Adding a new
posting template that touches owner equity requires updating the map. Two things enforce that: the
property-based suite catches the omission before deployment, and invariant **I8** sweeps the live
journal nightly for owner-equity event types missing from the map — which also catches rows that
entered the journal without going through the posting service at all, such as a data-repair
migration, which no source-level test can see.

### The structural tie-out ($0.00 variance or issuance is blocked)

The statement engine runs **three independent reads over the journal** per owner per request:

1. **In-period lines** — the `owner_equity` movements that feed the sections.
2. **Beginning balance** — cumulative owner equity before `entry_date < period_start`.
3. **Independent period-end balance** — cumulative owner equity before `entry_date < period_end`
   (the same filter as the beginning balance but extended by one month, re-queried fresh from the
   journal — it is _not_ derived by adding the section totals).

The tie-out then computes `variance = statement_ending − journal_ending_balance`. If variance is
non-zero, the statement was not issued — the API returns HTTP 409 and the UI surfaces a fiduciary
warning. A zero variance means the statement's own arithmetic (begin + section totals) agrees with
an independent replay of the journal to the cent, ruling out any categorization or sign error in the
C# section pipeline.

This design is deliberate: the three-query structure means a bug in the grouping or sign convention
produces a _detectable_ non-zero variance, not a silently balanced ledger (which would happen if the
ending balance were derived from the section totals themselves).

### The fiduciary panel

Every rendered owner statement carries a **fiduciary integrity panel** — three computed assertions,
not static copy:

| Check                                    | What it proves                                                                                                                                                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **PM income excluded ✓**                 | The query is structurally scoped to `owner_equity` lines; no `pm_income` account-class line can ever enter the owner's section totals. This is a data-model constraint, not a filter applied at reporting time.                                  |
| **Deposits recognized on application ✓** | A `DepositApplied` or `PrepaymentApplied` entry appears in the _Applied deposits & credits_ section if and only if one was posted in the period. Collected-but-unapplied deposits sit in `deposit_liability` and never reach the owner's income. |
| **$0.00 variance ✓**                     | The structural tie-out (above) confirmed that the statement's section arithmetic matches an independent journal re-query to the cent for this period.                                                                                            |

If the variance check fails, the statement is still shown (for diagnosis) but marked unbalanced, the
panel flag is set, and delivery is blocked until the underlying journal discrepancy is resolved.

The gate governs _issuing_ a statement. A statement that passes it is stored as an immutable
artifact, and each send of that artifact is a separate attempt whose outcome — queued, accepted by
the provider, delivered, bounced, or failed — is recorded as an append-only event; the current status
is read from an attempt's latest event, never stored. A resend is a new attempt against the same
artifact, so it cannot present different figures than the send it follows and the tie-out does not
run again. See [ADR-040](adr/ADR-040-statement-delivery-history.md).

### Carrying forward from an issued statement

A posting may be dated into a month whose statement was already issued — period locks gate bank
lines, not statements, so an accrual charge or a correction dated into an unlocked month is legal. An
issued statement is treated as true when it was issued: it is never amended, and the owner's **next**
statement carries the change forward instead.

Issuing a statement records the ending balance it presented and the instant its figures were read.
The following month's statement, for the same owner, basis and property scope, then opens with:

1. the beginning balance **as issued** for the previous month;
2. a **prior-period adjustments** section listing every entry dated into that month or earlier that
   was posted after it was issued — each with the date it is booked to and the date it was posted;
3. an **adjusted beginning balance**, which is the same live beginning balance the tie-out uses.

The issued figure is authoritative, so the adjustment total is always the exact difference. If the
listed entries do not account for all of it — possible only when a posting, such as a bulk run, was
still being committed while the earlier statement was issued — the remainder appears as a labelled _unitemized adjustments_ line
and is logged, never folded into another figure. The section is omitted when nothing changed, when no
statement was issued for the immediately preceding month, or when the earlier statement predates this
behavior. See [ADR-045](adr/ADR-045-statement-carry-forward.md).

The person posting such an entry is told at the time. After a payment, charge, credit, application or
void is recorded — and after a rent, late-fee or disbursement run is confirmed — the screen shows a
notice naming each owner whose statement the posting falls under, the basis, and the latest month
already issued, and saying the change will appear as a prior-period adjustment on the statement for
the month after it. A run preview shows the same warning before confirmation, projected from the run
plan through the same posting-template builders that confirmation uses and filtered to the targets
currently selected. The post-confirm notice remains the exact check against the entries actually
written, including a statement issued after the preview was read. A run's own page (see
[Run history](#run-history)) shows the same notice, checked against the entries that run wrote,
whenever the run posted anything; it can be dismissed for that visit.

Both notices follow the carry-forward's rules: the same owner, a statement issued for the entry's
month or later, a basis the posting touches, a whole-owner statement or one for the same property, a
statement read before the posting was made, and a posting that still moves that statement once its
lines are netted the way the statement reads them. They are informational only: neither blocks or
changes a posting, and nothing about issued statements is an input to posting. If either check fails,
the screen says so rather than showing nothing.

### The ADR-016 read-layer boundary

The statement engine is the one place in LeaseBook where the read layer is intentionally allowed to
span module boundaries (the ADR-007 cross-module exception). The rule is documented in ADR-016:

- **Accounting owns all financial math.** The `GetOwnerStatementData` handler runs inside the
  Accounting module, reading only `journal_lines` and `journal_entries` — no other module's tables.
  The section categorization, the per-basis filter, the PM-exclusion, and the tie-out all live here.
- **A batch port (`IOwnerStatementData`) carries results to the host.** The host's
  `StatementAssembler` calls this port for every requested owner in one batch, then enriches each
  result with display names (from Directory) and branding/reconciliation metadata (from Banking).
  None of the enrichment touches financial figures.
- **Reporting composes and presents; it never re-derives money.** If a report needs a financial
  figure that Accounting doesn't already expose, the fix is to extend the Accounting port — not to
  write a cross-module SQL join inside Reporting.

The report catalog (`/reports`) follows the same pattern: each report preview is dispatched
through `ISender` to the appropriate Accounting or Directory handler; the host's
`ReportPreviewService` projects the result through one typed column definition. That definition
drives both the generic row payload the SPA renders and the CSV cells, and it preserves the declared
columns even when a report has no rows. CSV and (for statements) PDF exports use the same data path —
no separate re-query for a different output format. A generic report CSV records the filters the
server actually applied as key/value rows above its column header; ignored request parameters are
omitted, and the filename includes a period only when the report applied one.

## Bulk operations (M6)

A property manager's month is batch-shaped: charge all tenants' rent on the first, apply late fees
to delinquent ledgers mid-month, then sweep owner equity and management fees out at month-end. M6
implements these three **bulk runs** as a shared pipeline — preview → confirm → atomic post → run
history — so the fiduciary concerns (idempotency, atomicity, audit, run-history) are written once
and inherited by all three.

### The three runs

**Monthly rent charge run.** Charges rent for every lease effective during the chosen period. Leases
whose `StartDate` or `EndDate` falls mid-period are **prorated** by actual days occupied (ADR-017):
daily rate = monthly rent ÷ actual days in month; charge = daily rate × days the lease is effective in
the period; half-up rounding to the cent. The run is idempotent: re-running a period marks
already-charged leases as "already done" and posts only newly eligible ones — never double-charges.

**Late-fee run.** Selectively charges `FeeCharged(FeeKind.Late)` against a specific unpaid rent
obligation. The policy is five fields — rent due day, grace days, fee kind (flat or percent), the
flat amount, and the percent rate. The org defaults are edited under **Settings → Late fees**, and a
lease may override any one of them from that tenant's ledger page (**Tenants → tenant → Late fees**);
a field left unset on the lease inherits the org default. The effective policy is therefore resolved
per lease field by field (`lease override ?? org default`), then clamped to the **NC G.S. §42-46
statutory ceiling** (the late fee may not exceed the greater of $15.00 or 5% of the monthly rent,
regardless of the policy configured). That ceiling is not a setting and is not stored anywhere: it is
computed from each lease's own rent when the run values the fee, so a configured fee above it is
charged at the cap. Operators review the preview and pick which delinquent ledgers to charge before
confirming; the run is never silent. Eligibility is calculated from the contractual rent due date,
not the rent journal date: the next calendar day is late day one, and charging begins on late day
five or the later configured threshold. Preview and run confirmation each use the organization's
today when they run ([Which day it is](#which-day-it-is)), the confirmation posts on that assessment
date, and no operator-supplied future assessment date exists. The fee entry's
`assesses_entry_id` points to the exact `RentCharged` entry, with a unique org-scoped constraint that
permits only one fee for that rent obligation. Receivable reductions apply oldest-charge-first when
the run decides whether that rent remains open, so an unrelated open charge cannot revive settled
rent eligibility (ADR-033).

**Owner disbursement run (with folded management fee).** For each owner, posts two events
atomically: `ManagementFeeAssessed` (equity × the owner's bps, half-up — ADR-018) followed by
`OwnerDisbursed` (net equity after fee, subject to the configured reserve floor). The management fee
is assessed on **owner equity available at run time** on the cash basis — not on rent collected —
so it reflects real distributable cash, not accruals. If the net after fee would fall below the
owner's `ReserveAmount`, the owner is excluded with a stated reason and the posting is not
attempted. The owner-level `DefaultMgmtFeeBps` is the only fee rate: a property has no rate of its
own, and a per-property rate waits for per-property equity decomposition (ADR-018, #310).

### Source-ref idempotency convention (ADR-019)

Every posting made by a bulk run carries a deterministic `source_ref` key. Rent and disbursement
keys tie the journal entry to the run target and period:

```
{runType}:{year}-{month:00}:{targetKind}={targetId}
```

Examples: `rent:2026-05:lease=<leaseId>`, `disbursement:2026-05:owner=<ownerId>`.

Late fees are the obligation-keyed exception: `latefee:rent-entry=<rentEntryId>`. That key makes a
repeat run idempotent, while the separate unique `assesses_entry_id` relationship prevents a second
fee for the same rental payment even if another caller supplies a different source reference.

The `source_ref` is checked by the existing `(org_id, source_ref)` partial unique index on
`journal_entries` before and after posting. A second run for the same target and period raises
`DuplicateSourceRefException`, which the run engine catches per-item and records as `Skipped` (not
an error). This guarantees no double-posting even under concurrent run confirmations.

### Cross-module boundary (ADR-019)

Operations reads preview inputs from Directory and Accounting through **consumer-owned ports +
host adapters**, exactly mirroring M5's read-direction ADR-016. The host adapter for writes
(`BatchPostingAdapter`) loops the existing public `IAccountingEvents.PostAsync` for each intent;
there is no new batch command in Accounting. Operations never references Accounting's event types —
the adapter translates Operations primitives (target id, amount, date, period, kind, and the assessed
rent-obligation entry id for a late fee) into the correct Accounting events (`RentCharged`,
`FeeCharged`, `ManagementFeeAssessed`, `OwnerDisbursed`).

### Run history

Every confirmed run writes an auditable `bulk_runs` row (period, run type, summary counts; who ran
it is in the audit trail, not on the row) and one `bulk_run_items` row per target (its run
outcome — `Posted` / `Skipped` / `Excluded` — and snapshot JSON with the amounts and entry id). A
skipped or excluded item also records its reason, one code from a fixed list in which each reason
decides the outcome: a repeat run or rent already charged is a skip, a locked period or a balance
below the reserve floor is an exclusion (ADR-019, the addendum under §4b). The run history view
lists all completed runs for the organization, most recent first, and
`GET /api/operations/runs/{id}` returns one run's items with each outcome, its reason and the
tenant or owner it names as Directory reads them today — excluded first, then skipped, then posted.
Each run in the history, and the result shown after a run is confirmed, opens that run's page,
which lists every target in that order with its outcome, amount and reason, and narrows the list
by outcome.

### Period locking

A locked accounting period (from a finalized bank reconciliation) surfaces as `Excluded` items in
the run preview and the run confirmation, not as a run-level failure. The run posts what it can and records the
locked-period targets as excluded with a reason, so a partially locked month is handled gracefully.

See also: **ADR-017** (rent proration method), **ADR-018** (management-fee rounding), **ADR-019**
(bulk-run engine and cross-module batch posting), **ADR-033** (late-fee eligibility and rent-obligation
linkage).

## Migration / balance-forward cutover (M7)

A new PM cuts over from AppFolio (or another system) by importing the **closing positions** from
their last month-end in the old system. LeaseBook starts clean from that boundary — no fake history,
no re-keying. Historical ledgers stay in AppFolio; everything before the cutover date is simply not
in LeaseBook.

### The clearing account is the tie-out

Each imported position — owner equity, security deposit held, trust bank book balance, tenant
receivable, PM fees held — posts as **one self-balancing journal entry**: one leg on the real
account and an equal-and-opposite leg on a transient `MigrationClearing` account. The clearing
account is what makes a non-tying import a detectable discrepancy rather than a posting failure or
a silent error.

After all rows are imported:

- If the import is internally consistent — bank balances equal owner equity plus deposit liabilities
  plus held PM fees (the trust equation) — then every clearing debit is offset by an equal clearing
  credit, and the **`MigrationClearing` balance nets to exactly $0.00** in both the cash and accrual
  bases.
- If the import does not tie, the residual in `MigrationClearing` is the exact dollar amount of the
  discrepancy, shown per-basis and per-account in the verification report.

Go-live is blocked until the verification report shows $0.00 in both bases and the PM clicks
**Approve**. That approval is recorded as an immutable, audited snapshot — the migration analogue
of the M4 reconcile-to-$0 finalize and the M5 statement tie-out.

### Deposits are liabilities, not income

Imported deposit liabilities post to `security_deposits_held` — a liability account — exactly as a
live deposit collection does. They do not hit income. This is the same rule that governs deposits
collected through the normal workflow: the money belongs to the tenant until it is applied at
move-out. Import resolves the tenant's imported lease effective on the cutover date and records its property and owner on
the opening position, so a later property sale can hand off the exact liability. Importing from
AppFolio does not change the classification.

### Opening entries, not fake history

The engine posts one journal entry per imported row, dated at the cutover boundary. There are no
synthetic per-month historical entries, no reconstructed ledger activity. Every owner statement,
tenant ledger, and bank register for dates after the cutover is a projection of real LeaseBook
activity, starting from these opening positions. Dates before the cutover are in AppFolio.

Every opening position in an organization shares one cutover date. The first position that posts
establishes it from the immutable journal; later balance kinds, corrected imports, and verification
must use that same date. Until a position posts the field is blank and required — never silently
today — and afterward the onboarding wizard shows the journal-derived value as read-only.

### Idempotency and re-import

Each opening entry carries a deterministic `source_ref`
(`opening:{cutover}:{type}={subledgerId}`), keyed to the same `(org_id, source_ref)` partial
unique index that bulk runs use. Re-uploading the same CSV is a no-op. The `source_ref` is
**figure-blind** — it identifies the subledger position, not the amount — so re-importing a balance
with a **changed figure does NOT overwrite** the already-posted opening entry (the duplicate
`source_ref` is detected and the row is recorded as already-posted; the corrected figure never
posts). To correct an already-posted opening figure **before sign-off**, the operator submits a
**supersede** request: a corrected file for that balance kind. Only the positions present in the
file are affected — a position **omitted** from the file is left untouched, not removed; a position
resubmitted at a genuinely different figure is corrected with an ordinary linked reversal (dated at
the cutover boundary) plus a corrected revision entry, both ordinary journal postings visible in the
audit trail like any other correction; a position resubmitted at **$0.00** is removed outright —
only the reversal posts, with no replacement revision. Supersede only works **before sign-off** —
once the batch is signed off, corrections become ordinary ledger reversals instead.

Held PM fees — the un-swept management-fee cash sitting in a trust bank — now import as a fifth
balance kind, posting the two-leg entry defined in **ADR-020 §5**. The verification report carries a
dedicated **Held PM Fees (Cash)** line, and sign-off is refused until the operator attests to that figure
whenever the journal holds a non-zero held-fee position.

See also: **ADR-020** (opening-balance posting model and clearing-account design),
**ADR-021** (migration toolkit architecture, verification gate, and AppFolio parser seam).
