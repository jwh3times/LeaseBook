import { monthLabel } from '@/features/reports/reports';
import type { TenantLedgerEntry } from './ledger';

/** `YYYY-MM-01` of the month an ISO date falls in: rent is dated the 1st of its month. */
function firstOfMonth(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}

/** "March 2026" for the month an ISO date falls in, read from its parts so no time zone moves it. */
export function monthOf(isoDate: string): string {
  return monthLabel(Number(isoDate.slice(0, 4)), Number(isoDate.slice(5, 7)));
}

/**
 * The rent charges a new end date leaves standing (#784): every rent charge still in force dated on
 * or after the 1st of the end date's month. A month after the end should not have been charged at
 * all; the end month itself may have been charged in full before the end date existed. A voided
 * charge and the reversal that voided it are both excluded: together they already net to nothing.
 */
export function rentPostedFromEnd(rows: readonly TenantLedgerEntry[], endDate: string) {
  const from = firstOfMonth(endDate);
  const endMonth = endDate.slice(0, 7);
  return rows
    .filter(
      (row) =>
        row.eventType === 'RentCharged' &&
        !row.isVoided &&
        row.reversesEntryId === null &&
        row.date >= from,
    )
    .map((row) => ({ row, inEndMonth: row.date.slice(0, 7) === endMonth }));
}
