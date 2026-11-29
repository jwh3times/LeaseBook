import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  NavigationType,
  useLocation,
  useNavigationType,
  useParams,
  useSearchParams,
} from 'react-router';
import { isNotFound } from '@/api';
import { Avatar, Button, Card, EmptyState, Icon, IconButton, Input, Money, Select } from '@/design';
import { num, useTenantDetail } from '@/lib/directory';
import { readSpentInteractions } from '@/lib/telemetry';
import { IssuedStatementNotice } from '@/components/IssuedStatementNotice';
import { QueryErrorState } from '@/components/QueryErrorState';
import { useSession } from '@/features/auth/useSession';
import { PortalAccessPanel } from '@/features/portal/PortalAccessPanel';
import { RefundCheckModal } from '@/features/refundChecks/RefundCheckModal';
import {
  invalidateAfterRefundCheck,
  useRefundCheckOptions,
} from '@/features/refundChecks/refundChecks';
import { RecordQuickSwitch } from '@/components/RecordQuickSwitch';
import { TenantFinancialStandingBadges, TenantLifecycleBadge } from '@/components/StatusBadge';
import { AddLeaseDialog } from './AddLeaseDialog';
import { ApplyModal } from './ApplyModal';
import { AuditDrawer } from './AuditDrawer';
import { EditTenantDialog } from './EditTenantDialog';
import { EditLeaseDialog } from './EditLeaseDialog';
import { LeaseLateFeeBadge, LeaseLateFeeModal } from './LeaseLateFeeModal';
import { LedgerComposer } from './LedgerComposer';
import { LedgerTable } from './LedgerTable';
import { VoidDialog } from './VoidDialog';
import {
  downloadLedgerCsv,
  type TenantLedgerEntry,
  tenantLedgerKey,
  useTenantLedger,
} from './ledger';

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '·';
}

function balanceCaption(balance: number): string {
  if (balance > 0) return 'Tenant owes';
  if (balance < 0) return 'Credit on file';
  return 'Paid in full';
}

/**
 * The tenant ledger hub (M3 / screen-ledger). Header (identity/unit/lease/lifecycle + derived financial
 * standing + balance + deposit held "Liability · not income"), the inline-composer slot (WP-05 fills
 * it), and the ledger table — a virtualized, filterable running-balance view with a CSV export and the
 * WP-06 row-action seam.
 */
export function LedgerPage() {
  const { id = '' } = useParams();
  const [searchParams] = useSearchParams();
  const composeParam = searchParams.get('compose');
  const initialMode =
    composeParam === 'payment' || composeParam === 'charge' ? composeParam : undefined;
  // #408: a palette contextual action hands over the interactions it already spent, in history state
  // rather than the URL. That state is durable — the browser replays it on reload and on back/forward
  // — so the count applies only on the PUSH that carried it. On a replayed entry the operator spent a
  // reload or a Back, not ⌘K plus a pick, and re-seeding would over-report a flow the palette had no
  // part in (and could push a one-choice payment past its ≤ 3 budget).
  const location = useLocation();
  const arrivedByNavigation = useNavigationType() === NavigationType.Push;
  const initialInteractions = arrivedByNavigation
    ? readSpentInteractions(location.state)
    : undefined;

  const queryClient = useQueryClient();
  const detail = useTenantDetail(id);
  const ledger = useTenantLedger(id);
  const { data: session } = useSession();

  const [lateFeeOpen, setLateFeeOpen] = useState(false);
  const [editLeaseOpen, setEditLeaseOpen] = useState(false);
  const [addLeaseOpen, setAddLeaseOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [flash, setFlash] = useState<{ entryId: string } | null>(null);
  // #377: the most recent post, whose issued-statement coverage the notice reports. The composer and
  // dialogs close on success, so the notice lives here; it persists until dismissed or navigation.
  const [noticeEntryId, setNoticeEntryId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // WP-06 row-action targets: which entry to void / show history for, and which held funds to apply.
  const [voidEntryId, setVoidEntryId] = useState<string | null>(null);
  const [auditEntryId, setAuditEntryId] = useState<string | null>(null);
  const [applyKind, setApplyKind] = useState<'deposit' | 'prepayment' | null>(null);
  const [refundOpen, setRefundOpen] = useState(false);
  // What a refund check could draw on (#473). Read here so the action can say "nothing to refund"
  // before it is opened, and so the dialog opens on loaded funds.
  const refundOptions = useRefundCheckOptions(id);
  const nothingToRefund = refundOptions.isSuccess && refundOptions.data.funds.length === 0;

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(
      () => setFlash((current) => (current === flash ? null : current)),
      1600,
    );
    return () => window.clearTimeout(timer);
  }, [flash]);

  // A successful post refetches the ledger (and the header balance/deposit) and flashes the new row —
  // the "appears without navigation" contract (P59).
  const handlePosted = useCallback(
    (entryId: string) => {
      void queryClient.invalidateQueries({ queryKey: tenantLedgerKey(id) });
      void queryClient.invalidateQueries({ queryKey: ['tenant', id] });
      // A repeated response for the same entry starts a fresh highlight.
      setFlash({ entryId });
      setNoticeEntryId(entryId);
    },
    [id, queryClient],
  );

  const allRows = useMemo(() => ledger.data?.rows ?? [], [ledger.data]);
  const categories = useMemo(
    () => ['all', ...Array.from(new Set(allRows.map((row) => row.category)))],
    [allRows],
  );

  // Client-side filter over the loaded ledger (P42), then newest-first for display (each row carries
  // its own running balance, so reversing the order keeps every balance correct).
  const display = useMemo(() => {
    const filtered = allRows.filter((row) => {
      if (typeFilter !== 'all' && row.category !== typeFilter) return false;
      if (fromDate && row.date < fromDate) return false;
      if (toDate && row.date > toDate) return false;
      return true;
    });
    return filtered.reverse();
  }, [allRows, typeFilter, fromDate, toDate]);

  const filtersActive = typeFilter !== 'all' || fromDate !== '' || toDate !== '';
  const clearFilters = () => {
    setTypeFilter('all');
    setFromDate('');
    setToDate('');
  };

  const onExport = () => {
    void downloadLedgerCsv(id);
  };

  // The row-action menu (fills WP-04's seam): void on posted not-yet-reversed rows, history on every
  // row. Applying held funds is a tenant-level action (deposits aren't ledger rows) → the header button.
  const rowActions = (entry: TenantLedgerEntry) => (
    <div className="row gap2">
      {!entry.isVoided && !entry.reversesEntryId && (
        <IconButton name="x" label="Void entry" onClick={() => setVoidEntryId(entry.entryId)} />
      )}
      <IconButton name="clock" label="History" onClick={() => setAuditEntryId(entry.entryId)} />
    </div>
  );

  return (
    <div className="pf-fade">
      <div className="row gap8 mb16">
        <RecordQuickSwitch
          kind="tenants"
          currentId={id}
          toPath={(tenantId) => `/tenants/${tenantId}`}
        />
      </div>

      {/* Header */}
      {detail.isPending ? (
        <Card pad>
          <div className="pf-skeleton" style={{ maxWidth: 280, height: 26 }} />
        </Card>
      ) : detail.isError && !isNotFound(detail.error) ? (
        <Card pad>
          <QueryErrorState
            query={detail}
            title="Couldn't load this tenant"
            fallback="Failed to load the tenant."
          />
        </Card>
      ) : !detail.data ? (
        <Card pad>
          <EmptyState
            icon="alert"
            title="Tenant not found"
            description="It may have been removed, or the link is wrong."
          />
        </Card>
      ) : (
        <Card className="pf-tenant-hd">
          <div className="pf-pad row gap16" style={{ flexWrap: 'wrap' }}>
            <Avatar initials={initialsOf(detail.data.displayName)} size={54} />
            <div className="col gap4" style={{ flex: 1, minWidth: 200 }}>
              <div className="row gap10">
                <h2 style={{ margin: 0, fontSize: 22, letterSpacing: '-.02em', fontWeight: 750 }}>
                  {detail.data.displayName}
                </h2>
                <TenantLifecycleBadge status={detail.data.lifecycleStatus} />
                <TenantFinancialStandingBadges
                  delinquentBalance={num(detail.data.financialStanding.delinquentBalance)}
                  unappliedCredit={num(detail.data.financialStanding.unappliedCredit)}
                />
              </div>
              <div className="row gap12 t3 fs13" style={{ flexWrap: 'wrap' }}>
                <span className="row gap6">
                  <Icon name="building" size={14} />
                  {detail.data.unitLabel ?? 'No unit'}
                </span>
                {detail.data.lease && (
                  <span className="row gap6">
                    <Icon name="clock" size={14} />
                    Lease {detail.data.lease.startDate ?? '—'} – {detail.data.lease.endDate ?? '—'}
                  </span>
                )}
                {detail.data.lease && (
                  <span className="row gap6">
                    <LeaseLateFeeBadge lease={detail.data.lease} />
                    <Button variant="ghost" size="sm" onClick={() => setLateFeeOpen(true)}>
                      Late fees
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setEditLeaseOpen(true)}>
                      Edit lease
                    </Button>
                  </span>
                )}
                <Button variant="ghost" size="sm" onClick={() => setEditOpen(true)}>
                  Edit
                </Button>
                {/*
                  Always offered: a tenant with a lease may be given the next one, and the server's
                  overlap check refuses a term that collides with it (#781).
                */}
                <Button variant="ghost" size="sm" icon="plus" onClick={() => setAddLeaseOpen(true)}>
                  Add lease
                </Button>
                {detail.data.contact.phone && <span>{detail.data.contact.phone}</span>}
              </div>
            </div>
            <div className="pf-tenant-stats">
              <div className="pf-tstat">
                <span className="pf-eyebrow">Current balance</span>
                <Money value={num(detail.data.balance)} big colorize />
                <span className="t3 fs12">{balanceCaption(num(detail.data.balance))}</span>
              </div>
              <div className="pf-tstat-div" />
              <div className="pf-tstat">
                <span className="pf-eyebrow">Deposit held</span>
                <span style={{ fontSize: '1.5em', fontWeight: 720 }}>
                  <Money value={num(detail.data.depositHeld)} plain />
                </span>
                <span className="fs12" style={{ color: 'var(--accent-strong)' }}>
                  Liability · not income
                </span>
                <span className="row gap4">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon="arrowUpRight"
                    onClick={() => setApplyKind('deposit')}
                  >
                    Apply…
                  </Button>
                  {/*
                    Disabled only on a confirmed "nothing held": while the funds are loading, or the
                    read failed, the dialog opens and says which — a failed read is not a fact.
                  */}
                  <Button
                    variant="ghost"
                    size="sm"
                    icon="doc"
                    disabled={nothingToRefund}
                    aria-describedby={nothingToRefund ? 'ledger-refund-why' : undefined}
                    onClick={() => setRefundOpen(true)}
                  >
                    Refund…
                  </Button>
                </span>
                {nothingToRefund && (
                  <span id="ledger-refund-why" className="t3 fs12">
                    No held deposit or prepaid credit to refund
                  </span>
                )}
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Non-blocking: which issued owner statements the last post will be carried forward into. */}
      {noticeEntryId && (
        <IssuedStatementNotice
          key={noticeEntryId}
          target={{ entryIds: [noticeEntryId] }}
          onDismiss={() => setNoticeEntryId(null)}
          style={{ marginTop: 'var(--gap)' }}
        />
      )}

      {/* Composer slot (WP-05 fills it). */}
      {/*
        Keyed on the history entry, because `initialMode` is mount-time state inside the composer and
        React Router reuses this element across `/tenants/t1` → `/tenants/t1?compose=payment` and
        across one tenant and the next. Without the key the palette's "Record payment" action does
        nothing whenever the operator is already on a ledger page, and re-running it from the composed
        URL — same URL, new entry — would not reopen it either (#408). A fresh arrival is also a fresh
        composer: it re-mints the idempotency key rather than carrying one tenant's over to another.
      */}
      <LedgerComposer
        key={location.key}
        tenantId={id}
        onPosted={handlePosted}
        initialMode={initialMode}
        initialInteractions={initialInteractions}
        owed={ledger.isSuccess ? num(ledger.data.owed) : undefined}
        canAllowUnappliedCredit={session?.role === 'PMAdmin'}
      />

      {/* Ledger */}
      <Card className="pf-ledger-card">
        <div className="pf-card-hd">
          <div>
            <h3>Ledger</h3>
            <div className="sub">{display.length} entries · running balance</div>
          </div>
          <div className="pf-ledger-filters">
            <Select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter by type"
            >
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category === 'all' ? 'All types' : category}
                </option>
              ))}
            </Select>
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="From date"
            />
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              aria-label="To date"
            />
            {filtersActive && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Clear
              </Button>
            )}
            <Button icon="download" variant="ghost" size="sm" onClick={onExport}>
              Export
            </Button>
          </div>
        </div>

        {ledger.isPending ? (
          <div className="pf-pad col gap8">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="pf-skeleton" style={{ height: 20 }} />
            ))}
          </div>
        ) : ledger.isError ? (
          <div className="pf-pad">
            <QueryErrorState
              query={ledger}
              title="Couldn't load the ledger"
              fallback="Failed to load the ledger."
            />
          </div>
        ) : allRows.length === 0 ? (
          <div className="pf-pad">
            <EmptyState
              icon="doc"
              title="No ledger activity yet"
              description="Charges and payments will appear here."
            />
          </div>
        ) : display.length === 0 ? (
          <div className="pf-pad">
            <EmptyState
              icon="search"
              title="No entries match the filter"
              description="Adjust the type or date range."
            />
          </div>
        ) : (
          <LedgerTable rows={display} flashId={flash?.entryId} rowActions={rowActions} />
        )}
      </Card>

      {detail.isSuccess && detail.data && (
        <PortalAccessPanel key={id} persona="tenant" targetId={id} />
      )}

      {voidEntryId && (
        <VoidDialog
          entryId={voidEntryId}
          description={allRows.find((row) => row.entryId === voidEntryId)?.description}
          onClose={() => setVoidEntryId(null)}
          onVoided={(reversalId) => {
            setVoidEntryId(null);
            handlePosted(reversalId);
          }}
        />
      )}
      {applyKind && (
        <ApplyModal
          tenantId={id}
          initialKind={applyKind}
          onClose={() => setApplyKind(null)}
          onApplied={(entryId) => {
            setApplyKind(null);
            handlePosted(entryId);
          }}
        />
      )}
      {refundOpen && detail.data && (
        <RefundCheckModal
          tenantId={id}
          tenant={detail.data}
          onClose={() => setRefundOpen(false)}
          onIssued={(check) => {
            // The dialog stays open on its print step; the page refreshes behind it.
            invalidateAfterRefundCheck(queryClient, {
              tenantId: id,
              bankAccountId: check.bankAccountId,
            });
            handlePosted(check.entryId);
          }}
        />
      )}
      {auditEntryId && <AuditDrawer entryId={auditEntryId} onClose={() => setAuditEntryId(null)} />}
      {addLeaseOpen && detail.data && (
        <AddLeaseDialog
          tenantId={id}
          tenantName={detail.data.displayName}
          onClose={() => setAddLeaseOpen(false)}
        />
      )}
      {editOpen && detail.data && (
        <EditTenantDialog tenant={detail.data} onClose={() => setEditOpen(false)} />
      )}
      {editLeaseOpen && detail.data?.lease && (
        <EditLeaseDialog
          tenantId={id}
          detail={detail.data}
          onClose={() => setEditLeaseOpen(false)}
        />
      )}
      {lateFeeOpen && detail.data?.lease && (
        <LeaseLateFeeModal
          tenantId={id}
          detail={detail.data}
          onClose={() => setLateFeeOpen(false)}
        />
      )}
    </div>
  );
}
