import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Avatar, Button, Card, Icon, Money } from '@/design';
import { ApiErrorNotice } from '@/components/ApiErrorNotice';
import { ErrorAction } from '@/components/ErrorAction';
import { InternalNoteText } from '@/components/InternalNote';
import { asApiError } from '@/api';
import {
  deliverStatement,
  downloadStatement,
  monthLabel,
  num,
  type CarryForwardView,
  type FiduciaryPanel,
  type ReportsError,
  type StatementFilters,
  type StatementSectionView,
  type StatementView,
  useStatementInternalNotes,
} from './reports';

/** Staff-only notes by entry id (#468). Empty while the overlay read is pending or failed. */
type InternalNotes = ReadonlyMap<string, string>;

const NO_NOTES: InternalNotes = new Map();

/** The marker on a staff annotation: this view otherwise looks like the owner's copy. */
const INTERNAL_LABEL = 'Internal — not on the owner’s copy';

// ---- StatementSection -------------------------------------------------------

interface StatementSectionProps {
  section: StatementSectionView;
  notes: InternalNotes;
}

function StatementSection({ section, notes }: StatementSectionProps) {
  return (
    <div className="pf-stmt-section" role="region" aria-label={section.title}>
      <div className="pf-stmt-sectionhd">
        <span>{section.title}</span>
        <Money value={num(section.subtotal)} colorize />
      </div>
      {section.lines.map((line) => (
        <div key={line.entryId} className="pf-stmt-line">
          <div className="col" style={{ gap: 2 }}>
            <span>{line.description}</span>
            {line.propertyAddress && <span className="t3 fs12">{line.propertyAddress}</span>}
            <StaffNote note={notes.get(line.entryId)} />
          </div>
          <Money value={num(line.amount)} colorize />
        </div>
      ))}
    </div>
  );
}

/**
 * A line's staff-only internal note, annotated onto the staff view only. The owner's copy — the PDF,
 * the CSV and what gets issued — is built from `StatementView`, which never carries one.
 */
function StaffNote({ note }: { note: string | undefined }) {
  return note ? <InternalNoteText note={note} label={INTERNAL_LABEL} /> : null;
}

// ---- CarryForward -----------------------------------------------------------

/**
 * `YYYY-MM-DD…` → `Apr 28, 2026`, read from the string itself. A date-only value parsed through
 * `Date` lands on UTC midnight and renders as the previous day west of Greenwich; the server's
 * instants are UTC, and the PDF prints their UTC date, so both surfaces agree.
 */
function shortDate(iso: string): string {
  const [year = 0, month = 0, day = 0] = iso.slice(0, 10).split('-').map(Number);
  return `${MONTHS_SHORT[month - 1] ?? ''} ${day}, ${year}`;
}

interface CarryForwardProps {
  carryForward: CarryForwardView;
  beginning: number;
  notes: InternalNotes;
}

/**
 * ADR-045: the statement opens from the ending balance the owner's previous statement presented,
 * itemizes what was posted into that period after it was issued (each entry's booked date and its
 * posted date), and lands on the beginning balance the sections build on. Meaning is carried by labels
 * and signs, never by colour alone.
 */
function CarryForward({ carryForward: cf, beginning, notes }: CarryForwardProps) {
  const unitemized = num(cf.unitemized);

  return (
    <>
      <div className="pf-stmt-begin">
        <span>
          Beginning balance, as issued for {monthLabel(num(cf.issuedYear), num(cf.issuedMonth))}{' '}
          (issued {shortDate(cf.issuedAt)})
        </span>
        <Money value={num(cf.issuedEnding)} />
      </div>
      <div className="pf-stmt-section" role="region" aria-label="Prior-period adjustments">
        <div className="pf-stmt-sectionhd">
          <span>Prior-period adjustments</span>
          <Money value={num(cf.total)} colorize />
        </div>
        {cf.lines.map((line, i) => (
          // One row per (entry, property): an entry split across properties repeats its id.
          <div key={`${line.entryId}:${i}`} className="pf-stmt-line">
            <div className="col" style={{ gap: 2 }}>
              <span>
                {shortDate(line.date)} · {line.description}
              </span>
              <span className="t3 fs12">
                Posted {shortDate(line.postedAt)}
                {line.propertyAddress ? ` · ${line.propertyAddress}` : ''}
              </span>
              <StaffNote note={notes.get(line.entryId)} />
            </div>
            <Money value={num(line.amount)} colorize />
          </div>
        ))}
        {unitemized !== 0 && (
          <div className="pf-stmt-line">
            <div className="col" style={{ gap: 2 }}>
              <span>Unitemized adjustments</span>
              <span className="t3 fs12">
                Not attributable to a single entry posted after the prior statement
              </span>
            </div>
            <Money value={unitemized} colorize />
          </div>
        )}
      </div>
      <div className="pf-stmt-begin">
        <span>Adjusted beginning balance</span>
        <Money value={beginning} />
      </div>
    </>
  );
}

// ---- FiduciaryChecks --------------------------------------------------------

interface FiduciaryChecksProps {
  panel: FiduciaryPanel;
}

type FidCheck =
  | { pass: boolean; label: string; detail: string }
  | { pass: boolean; label: string; detail: string; varianceAmt: number };

function FiduciaryChecks({ panel }: FiduciaryChecksProps) {
  const checks: FidCheck[] = [
    {
      pass: panel.pmIncomeExcluded,
      label: 'PM income excluded',
      detail:
        'Management fees and PM-sourced income are never included as owner income on this statement.',
    },
    {
      pass: panel.depositsRecognizedOnApplication,
      label: 'Deposits recognized on application',
      detail:
        'Applied security deposits appear as income in the period applied, not when collected.',
    },
    {
      pass: panel.balanced,
      varianceAmt: Math.abs(num(panel.variance)),
      label: 'variance',
      detail: panel.balanced
        ? 'Ledger and statement match — no unexplained difference.'
        : `Unexplained variance detected. Review journal entries.`,
    },
  ];

  return (
    <div className="pf-fiduciary pf-card">
      <div className="pf-fid-hd">
        <Icon name="check" size={16} aria-hidden="true" />
        <b>Fiduciary integrity</b>
      </div>
      <div className="pf-fid-checks" role="list">
        {checks.map((c) => (
          <div key={c.label} className="pf-fid-check" role="listitem">
            <div
              className={`pf-fid-check-icon ${c.pass ? 'pass' : 'fail'}`}
              aria-label={c.pass ? 'Pass' : 'Warning'}
            >
              <Icon name={c.pass ? 'check' : 'alert'} size={10} />
            </div>
            <div>
              {'varianceAmt' in c ? (
                <>
                  <b>
                    <Money value={c.varianceAmt} plain /> {c.label}.
                  </b>{' '}
                  {c.detail}
                </>
              ) : (
                <>
                  <b>{c.label}.</b> {c.detail}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---- PeriodPicker -----------------------------------------------------------

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

interface PeriodPickerProps {
  filters: StatementFilters;
  onChange: (next: StatementFilters) => void;
}

function PeriodPicker({ filters, onChange }: PeriodPickerProps) {
  const [open, setOpen] = useState(false);
  const currentYear = new Date().getFullYear();
  const yearOptions = [currentYear, currentYear - 1, currentYear - 2];

  return (
    <div className="pf-filter-wrap">
      <Button
        icon="filter"
        variant="default"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        {monthLabel(filters.year, filters.month)}
      </Button>
      {open && (
        <div className="pf-filter-popover" role="dialog" aria-label="Select period">
          <div className="pf-period-label">Year</div>
          <div className="row gap6">
            {yearOptions.map((y) => (
              <button
                key={y}
                className={`pf-basis-btn${filters.year === y ? ' active' : ''}`}
                onClick={() => onChange({ ...filters, year: y })}
                aria-pressed={filters.year === y}
              >
                {y}
              </button>
            ))}
          </div>
          <div className="pf-period-label" style={{ marginTop: 10 }}>
            Month
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
            {MONTHS_SHORT.map((m, i) => (
              <button
                key={m}
                className={`pf-basis-btn${filters.month === i + 1 ? ' active' : ''}`}
                onClick={() => {
                  onChange({ ...filters, month: i + 1 });
                  setOpen(false);
                }}
                aria-pressed={filters.month === i + 1}
              >
                {m}
              </button>
            ))}
          </div>
          <div className="pf-period-label" style={{ marginTop: 10 }}>
            Basis
          </div>
          <div className="row gap6">
            {(['cash', 'accrual'] as const).map((b) => (
              <button
                key={b}
                className={`pf-basis-btn${filters.basis === b ? ' active' : ''}`}
                onClick={() => onChange({ ...filters, basis: b })}
                aria-pressed={filters.basis === b}
              >
                {b === 'cash' ? 'Cash' : 'Accrual'}
              </button>
            ))}
          </div>
          <div style={{ marginTop: 10, textAlign: 'right' }}>
            <Button variant="primary" onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- OwnerStatementView -----------------------------------------------------

export interface OwnerStatementViewProps {
  ownerId: string;
  /** The statement for `filters`, or undefined while it is loading or could not be loaded. */
  statement: StatementView | undefined;
  filters: StatementFilters;
  onFiltersChange: (next: StatementFilters) => void;
  /** What stands in the statement's place while there is none: its loading or error state. */
  fallback?: ReactNode;
}

/** Where one period's delivery has got to. A period with no entry has not been delivered from here. */
type Delivery =
  { status: 'pending' } | { status: 'queued' } | { status: 'error'; error: ReportsError };

/** A period's identity by value: every choice in the picker makes a new filters object. */
const periodKey = (f: StatementFilters) => [f.year, f.month, f.basis, f.propertyId ?? ''].join('|');

const periodLabel = (f: StatementFilters) => `${monthLabel(f.year, f.month)} · ${f.basis} basis`;

/**
 * The page header stays mounted whatever the statement read is doing, because it holds the period
 * picker: swapping the whole view for a loading state closed the picker on the first choice (#1037).
 * Only the body waits for the statement, so no other period's figures ever stand in for it.
 */
export function OwnerStatementView({
  ownerId,
  statement,
  filters,
  onFiltersChange,
  fallback,
}: OwnerStatementViewProps) {
  const period = periodKey(filters);

  // By period, and held here rather than in the body, which unmounts while another period loads:
  // forgetting a delivery would offer it again, and every delivery issues the statement anew.
  const [deliveries, setDeliveries] = useState<Record<string, Delivery>>({});
  const setDelivery = (f: StatementFilters, delivery: Delivery) =>
    setDeliveries((all) => ({ ...all, [periodKey(f)]: delivery }));

  const deliver = useMutation<void, ReportsError, StatementFilters>({
    mutationFn: (f) => deliverStatement(ownerId, f),
    onMutate: (f) => setDelivery(f, { status: 'pending' }),
    onSuccess: (_, f) => setDelivery(f, { status: 'queued' }),
    onError: (error, f) => setDelivery(f, { status: 'error', error }),
  });

  // Kept with the period it was for: it can arrive once another is on screen.
  const [failedDownload, setFailedDownload] = useState<{
    filters: StatementFilters;
    error: ReportsError;
  } | null>(null);

  const handleDownload = async (format: 'pdf' | 'csv') => {
    setFailedDownload(null);
    try {
      await downloadStatement(ownerId, filters, format);
    } catch (e) {
      setFailedDownload({ filters, error: asApiError(e, 'Download failed') });
    }
  };

  const handleFiltersChange = (next: StatementFilters) => {
    if (periodKey(next) !== period) setFailedDownload(null);
    onFiltersChange(next);
  };

  return (
    <div className="pf-fade">
      <div className="pf-pagehd">
        <div>
          <h2>Owner statement</h2>
          <p>
            {statement ? (
              <>
                {statement.ownerName}
                {statement.propertyAddress ? ` · ${statement.propertyAddress}` : ''} ·{' '}
                {monthLabel(num(statement.year), num(statement.month))} · {statement.basis} basis
              </>
            ) : (
              periodLabel(filters)
            )}
          </p>
        </div>
        <div className="row gap10" style={{ flexWrap: 'wrap' }}>
          <PeriodPicker filters={filters} onChange={handleFiltersChange} />
          <Button
            icon="doc"
            variant="default"
            disabled={!statement}
            onClick={() => void handleDownload('pdf')}
          >
            PDF
          </Button>
          <Button
            icon="download"
            variant="primary"
            disabled={!statement}
            onClick={() => void handleDownload('csv')}
          >
            Export CSV
          </Button>
        </div>
      </div>

      {failedDownload && (
        <div className="col gap6" style={{ marginBottom: 'var(--gap)' }}>
          {periodKey(failedDownload.filters) !== period && (
            <span className="t3 fs13">
              This export was for {periodLabel(failedDownload.filters)}, not the statement shown.
            </span>
          )}
          <ApiErrorNotice error={failedDownload.error} kind="read" />
        </div>
      )}

      {statement ? (
        <StatementBody
          ownerId={ownerId}
          statement={statement}
          filters={filters}
          delivery={deliveries[period]}
          onDeliver={() => deliver.mutate(filters)}
        />
      ) : (
        fallback
      )}
    </div>
  );
}

// ---- StatementBody ----------------------------------------------------------

interface StatementBodyProps {
  ownerId: string;
  statement: StatementView;
  filters: StatementFilters;
  delivery: Delivery | undefined;
  onDeliver: () => void;
}

function StatementBody({ ownerId, statement, filters, delivery, onDeliver }: StatementBodyProps) {
  const beginning = num(statement.beginning);
  const ending = num(statement.ending);

  // A secondary read that annotates, never gates: the statement renders whatever this does. While it
  // is pending nothing is annotated and nothing claims a line has no note; a failure says so above
  // the statement, with its reference and a retry, rather than passing for "no notes".
  const internalNotes = useStatementInternalNotes(ownerId, filters);
  const notes = internalNotes.isSuccess ? internalNotes.data : NO_NOTES;

  const initials =
    statement.ownerName
      .split(' ')
      .map((w) => w[0] ?? '')
      .slice(0, 2)
      .join('')
      .toUpperCase() || '?';

  const bank = statement.fiduciary.latestReconciledBank;

  return (
    <>
      {internalNotes.isError && (
        <div className="col gap6" style={{ marginBottom: 'var(--gap)' }}>
          <span className="t3 fs13">
            Staff internal notes couldn’t be loaded, so none are shown. The statement itself is
            complete.
          </span>
          <ApiErrorNotice
            error={internalNotes.error}
            fallback="Failed to load the internal notes for this statement."
            kind="read"
          />
          <ErrorAction
            error={internalNotes.error}
            onRetry={() => void internalNotes.refetch()}
            retrying={internalNotes.isFetching}
          />
        </div>
      )}

      <div className="pf-stmt-layout">
        {/* Statement document */}
        <Card className="pf-stmt-doc">
          {/* Header strip */}
          <div className="pf-stmt-top">
            <div className="row gap12">
              <Avatar initials={initials} size={46} />
              <div className="col">
                <span className="fw7" style={{ fontSize: 17, letterSpacing: '-0.01em' }}>
                  {statement.ownerName}
                </span>
                <span className="t3 fs13">
                  {statement.propertyAddress ?? 'All properties'} · Statement period{' '}
                  {monthLabel(num(statement.year), num(statement.month))}
                </span>
              </div>
            </div>
          </div>

          {/* Beginning — carried forward from the issued prior statement when one exists */}
          {statement.carryForward ? (
            <CarryForward
              carryForward={statement.carryForward}
              beginning={beginning}
              notes={notes}
            />
          ) : (
            <div className="pf-stmt-begin">
              <span>Beginning balance</span>
              <Money value={beginning} />
            </div>
          )}

          {/* Sections */}
          {statement.sections.map((section) => (
            <StatementSection key={section.key} section={section} notes={notes} />
          ))}

          {/* Ending */}
          <div className="pf-stmt-end">
            <span>Ending balance</span>
            <Money value={ending} big />
          </div>
        </Card>

        {/* Sidebar */}
        <div className="col" style={{ gap: 'var(--gap)' }}>
          {/* Fiduciary integrity */}
          <FiduciaryChecks panel={statement.fiduciary} />

          {/* Reconciles-to card */}
          <Card pad>
            <div className="col gap12">
              <span className="pf-eyebrow">This statement reconciles to</span>
              {bank ? (
                <div className="pf-bankrow" aria-label="Bank account reconciled">
                  <div className="pf-bankic">
                    <Icon name="bank" size={16} />
                  </div>
                  <div className="col" style={{ flex: 1, alignItems: 'flex-start' }}>
                    <span className="fw6 fs13">
                      {bank.bankName ?? 'Trust account'}
                      {bank.accountMask ? ` ••${bank.accountMask}` : ''}
                    </span>
                    <span className="t3 fs12">
                      Reconciled through {monthLabel(num(bank.year), num(bank.month))}
                    </span>
                  </div>
                  <Icon name="chevronRight" size={16} style={{ color: 'var(--text-3)' }} />
                </div>
              ) : (
                <p className="t3 fs13">No reconciled bank account on record for this period.</p>
              )}
              {statement.fiduciary.balanced ? (
                <div className="pf-recon-check" role="status">
                  <Icon name="check" size={15} aria-hidden="true" />
                  <span>
                    Ledger and statement match —{' '}
                    <b>
                      <Money value={Math.abs(num(statement.fiduciary.variance))} plain /> variance
                    </b>
                  </span>
                </div>
              ) : (
                <div className="pf-recon-warn" role="alert">
                  <Icon name="alert" size={15} aria-hidden="true" />
                  <span>
                    Unexplained variance:{' '}
                    <b>
                      <Money value={Math.abs(num(statement.fiduciary.variance))} plain />
                    </b>
                  </span>
                </div>
              )}
            </div>
          </Card>

          {/* Deliver */}
          <Card pad>
            <div className="col gap10">
              <span className="pf-eyebrow">Deliver statement</span>
              <div className="pf-deliver-row">
                <Button
                  icon="doc"
                  variant="default"
                  onClick={onDeliver}
                  disabled={delivery?.status === 'pending' || delivery?.status === 'queued'}
                >
                  {delivery?.status === 'pending' ? 'Sending…' : 'Deliver to owner'}
                </Button>
                {delivery?.status === 'queued' && (
                  <span className="pf-deliver-status ok" role="status">
                    <Icon name="check" size={13} /> Queued for delivery
                  </span>
                )}
                <ApiErrorNotice
                  error={delivery?.status === 'error' ? delivery.error : null}
                  className="pf-deliver-status error"
                />
              </div>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
