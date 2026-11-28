# LeaseBook

Property-management software for small residential property managers, built around correct trust
accounting. This glossary fixes the language the codebase, ADRs and tests all use for the same
concepts, so that a term never means two things in two places.

It is a glossary and nothing else — no design, no decisions. Architectural decisions live in
[`docs/adr/`](docs/adr/). Terms are added when they are actually settled, not in anticipation, so
this file grows one resolved ambiguity at a time.

## Language

### Organizations and tenants

**Organization**:
The property-management company whose data and configuration form one isolation boundary.
_Avoid_: tenant, account, company, customer (when naming the isolation boundary)

**Tenant**:
A person or named party responsible under a residential lease.
_Avoid_: renter, resident, leaseholder

**Lease lifecycle status**:
The operational state of a lease as pending, active, or ended. It does not by itself determine whether
the lease applies to a date.
_Avoid_: lease effectiveness, current lease

**Lease effective on a date**:
A non-pending lease whose inclusive term contains the stated date. An ended lease remains effective
historically within its term, while a future or expired active lease is not effective on that date.
_Avoid_: active lease, current lease

**Lease effective during a period**:
A non-pending lease whose inclusive term overlaps the inclusive period.
_Avoid_: active lease, lease active in the period

**Lease end date**:
The last day of a lease's term. Ending a lease means setting its end date; setting its lifecycle
status to ended without one leaves the term open, so the lease still applies to later dates.
_Avoid_: move-out date, ended lease (when only the status is meant)

**Tenant lifecycle status**:
The operational relationship with a tenant party as current, evicting, or past. It is independent of
the party's leases and financial standing.
_Avoid_: tenant status, payment status, lease status

**Tenant financial standing**:
A ledger-derived view as of a stated date containing delinquent balance and unapplied credit as
independent amounts. Both may be positive at once; financial standing is never manually maintained.
_Avoid_: tenant status, late status, prepaid status

**Unit occupancy**:
Whether a unit is occupied or vacant on a stated date, determined only by whether a lease is effective
for that unit on that date.
_Avoid_: unit status, manually occupied, manually vacant

**Unit availability**:
Whether a unit is operationally available or unavailable, independent of occupancy. A leased unit may
be unavailable, and an available unit may be vacant.
_Avoid_: unit status, occupancy

**Asking rent**:
The rent a unit is offered at. It charges nothing; what a tenant owes is the lease rent of the lease
effective for that unit.
_Avoid_: unit rent, scheduled rent, market rent

**Lease rent**:
The periodic rent a lease obliges its tenant to pay, and the amount rent charges are made from. It may
differ from the unit's asking rent. A change to it applies to every rent charge not yet made; charges
already made keep their amount.
_Avoid_: unit rent, rent (when the asking rent could be meant)

### Access planes

Every piece of work in the system runs in exactly one access plane, and which one it is determines
the authority and organization boundary the work carries. The planes are mutually exclusive ways
of acting, not disjoint sets of readable facts: explicitly global, read-only operating state can be
visible from either plane.

**Organization plane**:
The access mode in which work can act on exactly one organization's data. Every ordinary read and
write happens here, including everything a customer can reach; globally readable operating facts do
not widen that organization boundary.
_Avoid_: tenant plane, org plane, tenant scope, tenant context

**Organization context**:
The identity of the one organization carried by organization-plane work.
_Avoid_: tenant context, org context

**Platform plane**:
The access mode in which work can act on state used to operate the product across organizations.
Reserved for running the business itself; it does not grant access to ordinary customer data, and
nothing a customer does reaches it.
_Avoid_: admin plane, superuser mode, god mode

**Unit of work**:
A single atomic piece of work that carries one access plane for its entire duration. The plane is
established when the unit of work begins and ceases to exist when it ends — it is never ambient, and
never outlives the work it was established for.
_Avoid_: scope, session, request (each of these is a thing that _has_ a unit of work, not the unit
of work itself)

### Accountability

**Actor**:
Who is accountable for a unit of work — either a named person, or the system acting as a named
process. There is no third case: work no person is accountable for must still name the process that
did it. "Unknown" is not an answer the language admits — and since ADR-039 not one the data admits
either, because the process name is persisted rather than living only at the call site. A process
name is a stable identifier (`seed:demo`, `invariant-sweep`), not a description of the occasion.
_Avoid_: user (a person is a person; an actor is the role a person **or** the system fills),
author, created-by

### Journal text

**Description**:
The owner-facing text of a journal entry — what the owner statement prints for it. On a credit or a
deposit application it is supplied as the _reason_. A void's description names what it corrects
(`Void — {original description}`), never why (ADR-047).
_Avoid_: memo (it reads as internal; `journal_lines.memo` is a different, line-level field)

**Internal note**:
Staff-only text on a journal entry, written once when the entry posts and never shown to an owner or
resident. A void's reason is stored as the reversal's internal note.
_Avoid_: memo, comment, remark

### Bank accounts

**Bank account**:
A real-world financial account held by the property manager. This is the generic category for both
fiduciary trust accounts and the property manager's own non-trust account.
_Avoid_: trust bank account (as the umbrella term), trust and operating account

**Bank purpose**:
The immutable classification of a bank account as operating trust, security-deposit trust, or PM
operating. It fixes whether the account holds fiduciary funds and belongs inside the trust equation.
_Avoid_: account type, bank type

**Operating trust account**:
A fiduciary bank account used for rent receipts, owner funds, and owner disbursements. It is inside
the trust equation.
_Avoid_: trust account, operating account

**Security-deposit trust account**:
A fiduciary bank account used to hold security deposits. It is inside the trust equation.
_Avoid_: deposit account, deposit bank

**PM operating account**:
The property management company's own non-trust bank account. It is outside the trust equation.
_Avoid_: operating account, management operating account

**Held PM fees**:
The property manager's own money inside one trust bank account: fees it has earned and not yet swept
out, plus any PM contribution. It is one balance per bank account, and the PM's charges in that bank
(a bank fee, a fee difference's shortfall, a transfer out) are paid from it and only from it.
_Avoid_: PM income (that names only the fees earned), PM balance, PM float

**PM contribution**:
Money the property manager deposits from its own funds into a trust bank account so that charges
against its held PM fees can be paid. It joins the held PM fees in that account and is never earned
income.
_Avoid_: owner contribution (an owner's own money), PM deposit, top-up

**Owner contribution**:
Money an owner deposits from their own funds into an operating trust account for one of their
properties, raising that owner's balance there. It is owner money, never the property manager's.
_Avoid_: PM contribution (the property manager's own money), owner deposit, owner payment

**Fee sweep**:
Moving held PM fees out of a trust bank account into the PM operating account. Only fees the property
manager has held there on every day since the sweep's date can be swept.
_Avoid_: transfer (a transfer moves held fees between two trust accounts), fee withdrawal, payout

**Vendor payment**:
A payment from one owner's funds in an operating trust account to a vendor, for one of that owner's
properties. It is charged to whoever owned the property on its date, and it may use the owner's reserve
but never take the owner below zero.
_Avoid_: disbursement (a disbursement pays the owner), vendor bill (the vendor's invoice, not the
payment)

**Refund check**:
A check that returns a tenant's held security deposit or prepaid credit. It posts when issued, draws on
the bank account that holds that liability, and is identified by its number on that bank account. It is
voided from the check, never with the generic void (ADR-050).
_Avoid_: refund payment, disbursement (a disbursement pays an owner)

**Returned payment**:
A tenant payment the bank took back after its receipt posted. It is posted only as a linked reversal
of that receipt, only for the full amount, and only when an administrator confirms it; nothing posts
on the bank's notice alone (ADR-052).
_Avoid_: refund (a refund pays held money out), bounced payment, chargeback

**Ledger amount**:
The part of a tenant's online payment that goes toward their ledger. It is the only amount the tenant
is credited, whatever the processor keeps (ADR-053).
_Avoid_: net amount (what the processor pays out), gross amount

**Convenience fee**:
The disclosed fee a tenant pays on top of the ledger amount to cover the processor's fee. It never
enters the trust account and is not in the trust journal (ADR-053).
_Avoid_: processing fee (the processor's own charge), surcharge, late fee

**Funds in transit**:
Ledger amounts a processor has collected that the trust bank has not yet received. A figure read from
payment records and shown beside a balance, never a journal balance and never part of the trust
equation (ADR-053).
_Avoid_: clearing balance, pending balance

**Payout**:
One deposit a payment processor makes to the trust bank for the payments it has collected, less what
it keeps and less any payment the bank took back. It posts completely or not at all, and its bank
lines clear together as the one statement line the bank shows (ADR-053).
A payout's lines are its _batch_: the word names what posts together, never a bulk run.
_Avoid_: settlement (the word names the processor's whole process), disbursement (a disbursement pays
an owner), deposit (a security deposit)

**Fee difference**:
What a processor kept from a payment, less the convenience fee the tenant paid. A shortfall is taken
from the PM fees held in the trust bank and a surplus is added to them; neither touches a tenant or
an owner (ADR-053).
_Avoid_: processing fee, bank fee (a charge the bank makes), fee adjustment

**Payment mode**:
Which processor a host's online payments go through: none, the payment simulation, or the Stripe
sandbox. A host runs exactly one, and no mode that exists can move real money (ADR-054).
_Avoid_: payment provider, environment, live mode (no mode reaches a live account)

**Stripe sandbox**:
The payment mode in which a real processor's test environment is charged, with its documented test
payment methods only. It proves the processor seam against a processor nobody here wrote; nothing in
it is money (ADR-054).
_Avoid_: test mode (Stripe's word for a kind of key), Stripe mode, staging

**Test payment**:
A tenant's online payment in the Stripe sandbox mode, as the screens name it. The same payment in the
payment simulation is a _simulated payment_.
_Avoid_: sandbox payment (in screen text), demo payment, real payment

**Bank evidence**:
What the bank says it received for a payment or a payout: an amount and a date. A receipt, a return
and a payout post only from it. A processor's word that it paid is never bank evidence (ADR-046,
ADR-054).
_Avoid_: payout confirmation, proof of payment, settlement notice

**Held payout**:
A payout the processor has reported and no bank has yet spoken for. It is kept with the processor's
own lines, reads "Waiting for the bank", and posts nothing until bank evidence arrives (ADR-054).
_Avoid_: pending payout (Stripe's word for one not yet paid), unconfirmed payout, funds in transit
(that is a tenant-side figure)

**Payout line**:
One entry in the processor's list of what a payout contains, of a named kind. A payment, a returned
payment and a processor fee can post. A card dispute, a refund, a failed bank debit and an
unrecognised line cannot, and any one of them sends the whole payout to a person (ADR-053, ADR-054).
_Avoid_: balance transaction (Stripe's object), transaction, entry (an entry is in the journal)

**Card dispute**:
A cardholder's challenge to a card payment, as the processor reports it. It sends the payment to
review and is never posted. What a processor calls a dispute on an ACH debit is not one: that is a
returned payment.
_Avoid_: chargeback, return (for a card), dispute (unqualified)

**Deferred callback**:
A processor's delivery that could not be read because the processor could not be asked what reading
it needs. Nothing is kept and the sender is told to send it again; it is not a fault in LeaseBook.
_Avoid_: failed callback, rejected callback (a rejected one did not prove where it came from), retry

**Outstanding check**:
An issued check whose bank line has not cleared. It is already out of the book balance and shows as an
uncleared withdrawal in the register until the bank pays it.
_Avoid_: pending check, open check

**Reconciliation**:
One bank account's month, matched to that month's bank statement: the statement ending balance against
the month's cleared balance. Finalizing it at a zero difference locks the account's month against bank
postings. An administrator can reopen it, with a reason, so that it can be corrected and finalized
again.
_Avoid_: bank rec, statement match, close (closing a period is a separate, organization-wide lock)

**Cleared balance** (of a month):
The total of the bank lines that a month's reconciliation, or an earlier month's, counted as paid by the
bank, plus the cleared lines assigned to that month while it is being finalized. A line's own date does
not decide its month: a check written on the 28th and paid on the 3rd belongs to the next month's
statement.
_Avoid_: reconciled balance, bank balance (the book balance includes uncleared lines)

**Undecided line**:
A stored bank statement line with no recorded decision: nobody has confirmed it, even as unmatched. A
later upload that repeats the line brings it back for review instead of skipping it as a duplicate
(ADR-015).
_Avoid_: pending line, unmatched line (a line confirmed as unmatched is decided)

**Check stock**:
The paper a bank account's checks print on, set per bank account. Pre-printed stock already carries the
bank, the organization and the MICR line; on blank stock LeaseBook prints the whole check, MICR line
included (ADR-051).
_Avoid_: check paper, check format

**On-Us field**:
The bank-defined MICR field that carries the account number, stored exactly as the bank's specification
sheet prints it, symbols and spacing included. It is not the bare account number and never includes the
check number (ADR-051).
_Avoid_: account number (when naming what the MICR line prints)

### Dashboard financial metrics

**Trust total**:
The sum of the current cash-basis book balances of operating trust and security-deposit trust
accounts. It is a fiduciary-cash total and never includes a PM operating account.
_Avoid_: total bank cash, all bank balances

**Owner operating balance**:
An owner's cash-basis owner-equity balance before a prospective management fee or reserve floor is
applied. It can be positive without all of it being available for disbursement. Owner equity read on
the accrual basis — offered by the all-owner balances report — is what the owner has earned, not this
figure, and no money is ever moved against it.
_Avoid_: owners payable, balance available for disbursement, accrual owner equity

**Available to disburse**:
For one owner, the positive remainder after the management fee computed on the current owner
operating balance is deducted and the configured reserve is retained. The dashboard total is the sum
of those positive per-owner remainders; it is a present-tense preview, not a payable account.
_Avoid_: owners payable, positive owner balance

**Tenant payments received**:
The net cash movement into trust accounts from `PaymentReceived` events during a calendar period,
including linked reversals in the period. Receipt date controls the period, so a payment against a
prior-period charge counts when received. Owner contributions and other owner-equity credits do not
count. This is not charge-attributed rent collected: one payment may settle rent, fees, or excess
prepayment.
_Avoid_: collected rent, owner income received

**Scheduled rent**:
The rent-run billing amount for leases effective during a calendar month, including the
same actual-days proration used by the rent run. It is a billing baseline, not a collection target or
a denominator for tenant payments received.
_Avoid_: collected target, expected collections

### Capabilities

Whether a behaviour is available is answered from two independent sources, and conflating them is the
failure the whole design exists to prevent: an operator turning something off during an incident must
never be indistinguishable from a customer never having been entitled to it.

**Capability**:
A named behaviour that can be switched on or off for a given organization. What exists is declared in
code; the database holds only its state.
_Avoid_: feature (too broad — a feature is what the product does; a capability is the switch),
toggle, permission (a permission is about a person, a capability is about an organization)

**Feature flag**:
The operations answer to "is this on for this deployment right now?" — temporary, applies to everyone
at once, and expected to end in deletion.
_Avoid_: kill switch (that is one use of a flag, not the thing itself), setting

**Entitlement**:
The commercial answer to "is this organization allowed to have this?" — durable, per-organization, and
the sort of fact a customer can be told. Recorded as an append-only history of grant and revoke
events, never as a mutable row.
_Avoid_: licence, subscription, plan, permission

**Cohort**:
Membership in a staged rollout, for an organization or one of its users. Widens availability; never
narrows it.
_Avoid_: beta group, segment, audience

### Receivables and delinquency

**Tenant financial account**:
The tenant-level receivable and liability relationship attributed through the lease effective on a
financial event's accounting date to one unit, property and owner. Pending leases never supply
financial attribution, and posted attribution remains historical.
_Avoid_: renter balance (a balance is one figure within the account), occupancy account

**Financial attribution**:
The owner, property and unit identity carried by a financial event. Posted attribution is a
historical fact: later lease or directory changes do not rewrite it.
_Avoid_: current lease lookup (that is how a new event obtains attribution, not the attribution)

**Property ownership transfer**:
The effective-dated handoff of a property from one owner to another. It determines the owner for new
financial events on and after that date and is a recorded transition, not an edit to past attribution.
_Avoid_: owner edit, property reassignment

**Deposit responsibility**:
The owner-attributed obligation for a security deposit held for a property. A property ownership
transfer hands this responsibility to the succeeding owner without moving cash or owner equity.
_Avoid_: deposit ownership (the deposit remains the tenant's liability until disposition)

**Open charge**:
The unpaid portion of a charge owed by a tenant. Allocating a payment or general credit reduces its
remaining amount; a linked reversal may cancel the charge or cancel an earlier reduction. A charge
stops being open when its remaining amount reaches zero.
_Avoid_: outstanding entry (the entry remains part of the record after the charge is paid), balance

**Rent obligation**:
The specific rent charge for one lease and rental period. A late-fee assessment names this charge
directly; tenant, lease and calendar month are not substitutes for the obligation's identity.
_Avoid_: rent balance, monthly tenant charge

**Rent due date**:
The calendar date on which a rent obligation is contractually due, derived from the effective lease
policy for that rental period. It is not the date on which the journal entry happened to be posted.
_Avoid_: charge date, posting date

**Late day**:
An elapsed calendar day after the rent due date. The calendar day immediately after the due date is
late day one.
_Avoid_: days since posting, grace day

**Late-fee eligibility date**:
The first date on which a late fee may be assessed for a rent obligation: late day five, or a later
day when the lease grants a longer contractual threshold.
_Avoid_: grace-period end, month end

**Assessment date**:
The date on which eligibility is evaluated and a resulting late fee is posted. An assessment is a
present-tense act; it is never dated in the future.
_Avoid_: as-of date (too broad), run period, posting month

**Payment allocation**:
The assignment of a tenant payment or general credit to open charges. Allocation satisfies the open
charge with the oldest due date first; when due dates tie, it satisfies the earlier charge first.
_Avoid_: payment aging (payments do not acquire an age), bucket netting

**Delinquent balance**:
The sum of the remaining amounts of open charges whose due dates have passed, measured as of a stated
date. It is a gross receivable figure; an unapplied credit is reported separately rather than used to
make an aging bucket negative.
_Avoid_: tenant balance (which may also include unapplied credit or prepayment), arrears total

**Aging bucket**:
A range of elapsed calendar days since an open charge's due date. Only the charge's remaining amount
belongs in a bucket; payments and unapplied credits do not have their own aging buckets.
_Avoid_: entry-date bucket

**Unapplied credit**:
A credit-side tenant amount that is not allocated to an open charge. It is shown separately from
delinquency aging; its kind determines whether and how it can be applied later.
_Avoid_: negative delinquency, negative aging

### Bulk runs

**Run confirmation**:
The operator's decision to execute a previewed run over a selection of targets, and the one
transaction that carries it out, recording every resulting outcome. It names the whole act — not a
step within it. Until 2026-08-09 the word also named the method each run type used to do its own
posting, so it meant two things one call apart; it now means only the first. The noun carries `run`
because the product confirms other things too — bank-statement matches (`Confirm & clear`) and MFA
enrollment — and those uses are correct: `confirm` is an ordinary verb qualified by its object, and
only the bulk-run act has a reserved noun.
_Avoid_: confirm as a bare noun (it does not say which act), commit (that is the transaction's own
word), submit, apply, execute

**Run plan**:
What a run intends to do for each selected target, decided before anything is posted: post this, or
record this target as skipped or excluded for this reason. It is per-run-type knowledge and nothing
else — it holds no loop, no posting and no persistence, and it is what a run type contributes beyond
its preview.
_Avoid_: batch (a plan is not sized or chunked), work list, queue, job

**Run outcome**:
What a confirmed run did for one target: _posted_ (its entries posted), _skipped_ (the work was
already done — a repeat run, or rent already charged for the period) or _excluded_ (the work could
not be done — a locked period, zero rent, a balance below the reserve floor). A skipped or excluded
outcome always carries its reason.
_Avoid_: status (too broad), result, failed (an exclusion is not a failure)

### Reports

**Report catalog**:
The fixed set of reports the product offers. Each entry names the report, the category it is filed
under and the filter controls its builder presents. It is authored in source, identical for every
organization, and never edited by a property manager.
_Avoid_: report list, report registry, saved reports (nothing is saved)

**Filter control**:
One control the report builder offers for a given report — an owner, a property, a bank account, a
period, or the accounting basis a report is read on (the one control that changes the reading rather
than narrowing it). A report offers only the controls its catalog entry declares, and each control is
named for the query parameter it sets. Declaring a control decides what a property manager can vary a
report by; it does not decide what the server will accept.
_Avoid_: accepted filter (nothing rejects one), filter key, query param

**Accounting basis**:
Cash or accrual — which of the two views of the same journal a figure is drawn from. Every figure the
product shows is on exactly one basis, and which one is always stated rather than implied, because
the same period reads differently under each. A figure is offered as a choice only where the two
readings actually differ; where they cannot differ — every line tagged both, or a figure that exists
under one basis only — the basis is fixed and naming it as a choice would claim a difference that
does not exist.
_Avoid_: mode, view, accounting method

### Migration

**Cutover date**:
The single accounting date shared by every opening position in one organization's migration. It is
not established until an opening position posts and cannot differ by balance kind, upload, or
verification.
_Avoid_: import date, upload date, default date

### Statement delivery

**Statement artifact**:
The immutable rendered statement for one owner, period and basis — the bytes an owner is entitled to
receive. Rendering the same owner and period again produces a different artifact, not a new version of
this one.
_Avoid_: statement (that is the assembled view), delivery record, PDF

**Delivery attempt**:
One request to send one statement artifact to one destination. A second send of the same artifact is a
second attempt, never a change to the first.
_Avoid_: delivery, send, delivery record

**Delivery event**:
One recorded fact about a delivery attempt — that it was queued, accepted, delivered, bounced or
failed. Events are appended and never corrected in place; an attempt's whole history is its events.
_Avoid_: state transition, status change, delivery status

**Delivery status**:
The kind of an attempt's latest recorded event, computed rather than stored. Ordering is by the
recorded sequence, not by the timestamp the reporter supplied.
_Avoid_: delivery state, current state (nothing stores one)

**Provider accepted**:
The email provider took the message for delivery. It says nothing about whether the recipient received
it, and it is never called _sent_ — that word claimed the recipient's side while meaning only this one.
_Avoid_: sent, delivered, successful

**Delivered**:
The recipient's mail server accepted the message. This is the only outcome that speaks for the
recipient's side.
_Avoid_: sent, received, read

**Retry**:
A new delivery attempt against an artifact that was already issued, sent to the owner's address on
file at the time — which may since have been corrected. The artifact is not re-rendered, so a retry
always carries the same figures as the attempt it follows.
_Avoid_: resend (ambiguous between this and re-issuing), redelivery, reattempt of an event
