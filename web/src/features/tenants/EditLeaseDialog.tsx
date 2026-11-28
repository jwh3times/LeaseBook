import { useRef, useState } from 'react';
import { Button, Input, Money, Select } from '@/design';
import { ApiErrorNotice } from '@/components/ApiErrorNotice';
import { ErrorAction } from '@/components/ErrorAction';
import { InfoNotice } from '@/components/InfoNotice';
import { Modal } from '@/components/Modal';
import { type TenantDetail, useUpdateLease } from '@/lib/directory';
import { reportFirstInvalidField } from '@/lib/fieldConstraints';
import { useTenantLedger } from './ledger';
import { monthOf, rentPostedFromEnd } from './leaseEnd';

const ENDED_NEEDS_END_DATE =
  'An ended lease needs an end date. Without one its term stays open and rent keeps charging.';

/**
 * Edits the lease in effect today (#784): its end date, lifecycle status, lease rent and deposit
 * required. Tenant, unit and start date are shown but not editable here — moving a lease with
 * posted charges to another tenant or unit, or another start, would re-attribute its history.
 *
 * Ending a lease means setting its end date: its term, not its status, decides which dates it
 * applies to, so `ended` with no end date is refused here and by the server. Rent already posted
 * from the end date's month on is listed for the operator to void or credit; nothing is reversed
 * automatically. A changed lease rent overwrites the old one and applies to every month not yet
 * charged, which the dialog says before it saves.
 *
 * The lease rent decides what the rent run charges, so like the other money dialogs it has no form
 * and saves only from its button, never from Enter, and the button runs the fields' own
 * constraints first (#711).
 */
export function EditLeaseDialog({
  tenantId,
  detail,
  onClose,
}: {
  tenantId: string;
  detail: TenantDetail;
  onClose: () => void;
}) {
  const lease = detail.lease;
  const update = useUpdateLease(tenantId, detail.ownerId);
  const ledger = useTenantLedger(tenantId);
  const bodyRef = useRef<HTMLDivElement>(null);

  const [endDate, setEndDate] = useState(lease?.endDate ?? '');
  const [status, setStatus] = useState(lease?.status ?? 'active');
  const [rent, setRent] = useState(lease ? String(Number(lease.rent)) : '');
  const [deposit, setDeposit] = useState(lease ? String(Number(lease.depositRequired)) : '');

  if (!lease) return null;

  const endChanged = endDate !== '' && endDate !== (lease.endDate ?? '');
  const rentChanged = rent !== '' && Number(rent) !== Number(lease.rent);
  const endMissing = status === 'ended' && endDate === '';
  // The posted-rent check is the reason to look before ending a lease; saving a new end date
  // without it would skip the one warning the operator needs.
  const blockedOnLedger = endChanged && !ledger.isSuccess;

  async function save() {
    if (!lease) return;
    if (!reportFirstInvalidField(bodyRef.current)) return;
    try {
      await update.mutateAsync({
        id: lease.id,
        // UpdateLease replaces the whole lease, so the fields this dialog does not edit ride along
        // exactly as stored.
        tenantId: detail.id,
        unitId: lease.unitId,
        startDate: lease.startDate ?? null,
        endDate: endDate === '' ? null : endDate,
        rent: Number(rent),
        depositRequired: Number(deposit),
        status,
        lateFeeRentDueDayOverride: lease.lateFeeRentDueDayOverride,
        lateFeeGraceDaysOverride: lease.lateFeeGraceDaysOverride,
        lateFeeKindOverride: lease.lateFeeKindOverride,
        lateFeeAmountOverride: lease.lateFeeAmountOverride,
        lateFeeRateBpsOverride: lease.lateFeeRateBpsOverride,
      });
      onClose();
    } catch {
      // Rendered from the mutation's own `error`; caught so the discarded handler promise never
      // rejects unhandled.
    }
  }

  return (
    <Modal title="Edit lease" onClose={onClose}>
      <div ref={bodyRef} className="col gap14 pf-pad">
        <dl className="col gap6 fs13">
          <div className="row gap12">
            <dt className="t3">Tenant</dt>
            <dd>{detail.displayName}</dd>
          </div>
          <div className="row gap12">
            <dt className="t3">Unit</dt>
            <dd>
              {detail.unitLabel ?? '—'}
              {detail.propertyAddress ? ` · ${detail.propertyAddress}` : ''}
            </dd>
          </div>
          <div className="row gap12">
            <dt className="t3">Start date</dt>
            <dd>{lease.startDate ?? '—'}</dd>
          </div>
        </dl>

        <div className="row gap12 wrap">
          <div className="pf-formrow grow">
            <label htmlFor="el-end">End date</label>
            <Input
              id="el-end"
              type="date"
              min={lease.startDate ?? undefined}
              required={status === 'ended'}
              aria-describedby={endMissing ? 'el-end-hint' : undefined}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
          <div className="pf-formrow grow">
            <label htmlFor="el-status">Lifecycle</label>
            <Select id="el-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="active">Active</option>
              <option value="pending">Pending</option>
              <option value="ended">Ended</option>
            </Select>
          </div>
        </div>
        {endMissing && (
          <p id="el-end-hint" className="t3 fs12">
            {ENDED_NEEDS_END_DATE}
          </p>
        )}

        <div className="row gap12 wrap">
          <div className="pf-formrow grow">
            <label htmlFor="el-rent">Lease rent</label>
            <Input
              id="el-rent"
              type="number"
              min={0}
              step={0.01}
              required
              className="pf-num"
              value={rent}
              onChange={(e) => setRent(e.target.value)}
            />
          </div>
          <div className="pf-formrow grow">
            <label htmlFor="el-deposit">Deposit required</label>
            <Input
              id="el-deposit"
              type="number"
              min={0}
              step={0.01}
              required
              className="pf-num"
              value={deposit}
              onChange={(e) => setDeposit(e.target.value)}
            />
          </div>
        </div>

        {rentChanged && (
          <InfoNotice>
            The new rent applies to every month not yet charged, including earlier months if you run
            rent for them. Months already charged keep their amount: record a charge or credit for
            any difference, including a change partway through a month.
          </InfoNotice>
        )}

        {endChanged && <PostedRentCheck ledger={ledger} endDate={endDate} />}

        <div className="row gap12">
          <Button
            variant="primary"
            size="sm"
            onClick={save}
            disabled={update.isPending || blockedOnLedger}
          >
            {update.isPending ? 'Saving…' : 'Save lease'}
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <ApiErrorNotice error={update.error} fallback="Couldn’t save the lease." />
        </div>
      </div>
    </Modal>
  );
}

/**
 * What a new end date leaves posted, read from the tenant ledger the page already holds. While that
 * read is pending or failed the dialog says so and withholds Save: an empty list would claim no
 * rent is posted when nobody checked.
 */
function PostedRentCheck({
  ledger,
  endDate,
}: {
  ledger: ReturnType<typeof useTenantLedger>;
  endDate: string;
}) {
  if (ledger.isError) {
    return (
      <div className="col gap6">
        <ApiErrorNotice
          error={ledger.error}
          fallback="Couldn’t check the rent already posted."
          kind="read"
        />
        <p className="t3 fs12">
          A new end date can’t be saved until the ledger loads, so rent posted after it isn’t
          missed.
        </p>
        <div className="row gap12">
          <ErrorAction
            error={ledger.error}
            onRetry={() => void ledger.refetch()}
            retrying={ledger.isFetching}
          />
        </div>
      </div>
    );
  }
  if (!ledger.isSuccess) {
    return (
      <div role="status" aria-label="Checking the rent already posted" className="col gap6">
        <div className="pf-skeleton" style={{ height: 20 }} />
      </div>
    );
  }

  const posted = rentPostedFromEnd(ledger.data.rows, endDate);
  const month = monthOf(endDate);
  if (posted.length === 0) {
    return <p className="t3 fs12">No rent is posted for {month} or later.</p>;
  }

  return (
    <InfoNotice>
      <div className="col gap6">
        <strong>Rent already posted for {month} or later</strong>
        <ul className="col gap6" aria-label="Rent posted after the end date">
          {posted.map(({ row, inEndMonth }) => (
            <li key={row.entryId} className="row gap12 wrap">
              <span className="pf-num">{row.date}</span>
              <span className="grow">{row.description ?? 'Rent'}</span>
              <Money value={Number(row.charge)} />
              <span className="t3 fs12">
                {inEndMonth ? 'May need a partial credit' : 'Void this charge'}
              </span>
            </li>
          ))}
        </ul>
        <span className="fs12">
          Nothing is reversed automatically. Void each charge after the lease ends, and credit the
          days after {endDate} if {month} was charged in full.
        </span>
      </div>
    </InfoNotice>
  );
}
