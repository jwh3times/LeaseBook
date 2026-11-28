import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { server } from '@/test/mocks/server';
import type { TenantDetail } from '@/lib/directory';
import { EditLeaseDialog } from './EditLeaseDialog';
import { rentPostedFromEnd } from './leaseEnd';
import type { TenantLedgerEntry } from './ledger';

const DETAIL: TenantDetail = {
  id: 't1',
  displayName: 'Jasmine Carter',
  contact: { email: null, phone: null },
  lifecycleStatus: 'current',
  financialStanding: { delinquentBalance: 0, unappliedCredit: 0 },
  lease: {
    id: 'l1',
    unitId: 'u1',
    startDate: '2025-06-01',
    endDate: null,
    rent: 1450,
    depositRequired: 1450,
    status: 'active',
    lateFeeRentDueDayOverride: null,
    lateFeeGraceDaysOverride: 3,
    lateFeeKindOverride: 'percent',
    lateFeeAmountOverride: null,
    lateFeeRateBpsOverride: 500,
  },
  unitLabel: '#2B',
  propertyAddress: '412 Oakmont Ave',
  ownerId: 'o1',
  ownerName: 'Hargrove',
  balance: 0,
  depositHeld: 1450,
};

function entry(overrides: Partial<TenantLedgerEntry> & { entryId: string; date: string }) {
  return {
    eventType: 'RentCharged',
    eventSubtype: null,
    category: 'Rent',
    description: `Rent ${overrides.date.slice(0, 7)} — Jasmine Carter #2B`,
    charge: 1450,
    payment: 0,
    balance: 0,
    isVoided: false,
    reversesEntryId: null,
    internalNote: null,
    ...overrides,
  } satisfies TenantLedgerEntry;
}

// Rent on both sides of a 15 March end date, a voided May charge with its reversal, and a payment.
const ROWS: TenantLedgerEntry[] = [
  entry({ entryId: 'feb', date: '2026-02-01' }),
  entry({ entryId: 'mar', date: '2026-03-01' }),
  entry({
    entryId: 'pay',
    date: '2026-03-05',
    eventType: 'PaymentReceived',
    category: 'Payment',
    description: 'Rent payment',
    charge: 0,
    payment: 1450,
  }),
  entry({ entryId: 'apr', date: '2026-04-01' }),
  entry({ entryId: 'may', date: '2026-05-01', isVoided: true }),
  entry({ entryId: 'may-void', date: '2026-05-02', charge: -1450, reversesEntryId: 'may' }),
];

function ledgerHandler(rows: TenantLedgerEntry[] = ROWS) {
  return http.get('/api/accounting/tenants/:tenantId/ledger', () =>
    HttpResponse.json({ tenantId: 't1', balance: 0, rows, owed: 0 }),
  );
}

function captureSave() {
  const saved: Record<string, unknown>[] = [];
  server.use(
    http.put('/api/directory/leases/:id', async ({ request }) => {
      saved.push((await request.json()) as Record<string, unknown>);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return saved;
}

function renderDialog(detail: TenantDetail = DETAIL, onClose = vi.fn()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <EditLeaseDialog tenantId="t1" detail={detail} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onClose };
}

const saveButton = () => screen.getByRole('button', { name: 'Save lease' });

describe('rentPostedFromEnd', () => {
  it('keeps rent still in force from the end date’s month on, and marks the end month', () => {
    expect(rentPostedFromEnd(ROWS, '2026-03-15').map((r) => [r.row.entryId, r.inEndMonth])).toEqual(
      [
        ['mar', true],
        ['apr', false],
      ],
    );
  });
});

describe('EditLeaseDialog', () => {
  it('shows tenant, unit and start date read-only and sends them back unchanged with the late fees', async () => {
    server.use(ledgerHandler());
    const saved = captureSave();
    const { onClose } = renderDialog();

    const dialog = screen.getByRole('dialog', { name: 'Edit lease' });
    expect(within(dialog).getByText('Jasmine Carter')).toBeVisible();
    expect(within(dialog).getByText('#2B · 412 Oakmont Ave')).toBeVisible();
    expect(within(dialog).getByText('2025-06-01')).toBeVisible();
    // Only the four editable fields are controls.
    expect(within(dialog).getAllByRole('spinbutton')).toHaveLength(2);
    expect(within(dialog).getAllByRole('combobox')).toHaveLength(1);
    expect(within(dialog).queryByLabelText(/start date/i)).toBeNull();

    await userEvent.clear(screen.getByLabelText('Deposit required'));
    await userEvent.type(screen.getByLabelText('Deposit required'), '1500');
    await userEvent.click(saveButton());

    await vi.waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({
      tenantId: 't1',
      unitId: 'u1',
      startDate: '2025-06-01',
      endDate: null,
      rent: 1450,
      depositRequired: 1500,
      status: 'active',
      lateFeeRentDueDayOverride: null,
      lateFeeGraceDaysOverride: 3,
      lateFeeKindOverride: 'percent',
      lateFeeAmountOverride: null,
      lateFeeRateBpsOverride: 500,
    });
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('refuses to save an ended lease with no end date, and says why', async () => {
    server.use(ledgerHandler());
    const saved = captureSave();
    const { onClose } = renderDialog();

    await userEvent.selectOptions(screen.getByLabelText('Lifecycle'), 'ended');

    expect(
      screen.getByText(/An ended lease needs an end date\. Without one its term stays open/),
    ).toBeVisible();
    expect(screen.getByLabelText('End date')).toBeRequired();

    await userEvent.click(saveButton());

    expect(screen.getByLabelText('End date')).toHaveFocus();
    expect(saved).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('saves a future end date with the status the operator chose', async () => {
    server.use(ledgerHandler([]));
    const saved = captureSave();
    renderDialog();

    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2099-06-30' } });
    expect(await screen.findByText('No rent is posted for June 2099 or later.')).toBeVisible();
    await userEvent.click(saveButton());

    await vi.waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({ endDate: '2099-06-30', status: 'active' });
  });

  it('lists rent posted from the end month on, to void or credit, and posts nothing', async () => {
    let accountingWrites = 0;
    server.use(
      ledgerHandler(),
      http.post('/api/accounting/*', () => {
        accountingWrites += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const saved = captureSave();
    renderDialog();

    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-03-15' } });

    const list = await screen.findByRole('list', { name: 'Rent posted after the end date' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('2026-03-01');
    expect(items[0]).toHaveTextContent('May need a partial credit');
    expect(items[1]).toHaveTextContent('2026-04-01');
    expect(items[1]).toHaveTextContent('Void this charge');
    // February is before the end month; May was voided, and its reversal nets it out.
    expect(list).not.toHaveTextContent('2026-02-01');
    expect(list).not.toHaveTextContent('2026-05-0');
    expect(screen.getByText(/Nothing is reversed automatically/)).toBeVisible();

    // Saving sends the lease alone: no void, credit or other posting goes with it.
    await userEvent.click(saveButton());
    await vi.waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({ endDate: '2026-03-15' });
    expect(accountingWrites).toBe(0);
  });

  it('states how a rent change applies only while the rent differs from the stored one', async () => {
    server.use(ledgerHandler());
    renderDialog();

    expect(screen.queryByText(/The new rent applies to every month not yet charged/)).toBeNull();

    const rent = screen.getByLabelText('Lease rent');
    await userEvent.clear(rent);
    await userEvent.type(rent, '1500');
    expect(screen.getByText(/The new rent applies to every month not yet charged/)).toBeVisible();

    await userEvent.clear(rent);
    await userEvent.type(rent, '1450');
    expect(screen.queryByText(/The new rent applies to every month not yet charged/)).toBeNull();
  });

  it('withholds Save for a new end date while the posted rent is still loading', () => {
    server.use(
      http.get('/api/accounting/tenants/:tenantId/ledger', async () => {
        await delay('infinite');
        return HttpResponse.json({});
      }),
    );
    renderDialog();

    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-03-15' } });

    expect(screen.getByRole('status', { name: 'Checking the rent already posted' })).toBeVisible();
    expect(saveButton()).toBeDisabled();
  });

  it('reports a failed posted-rent read with its reference and withholds Save for a new end date', async () => {
    const reference = '7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a';
    server.use(
      http.get('/api/accounting/tenants/:tenantId/ledger', () =>
        HttpResponse.json(
          { detail: 'The ledger is temporarily unavailable.', correlationId: reference },
          { status: 503 },
        ),
      ),
    );
    const saved = captureSave();
    renderDialog();

    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-03-15' } });

    expect(await screen.findByText('The ledger is temporarily unavailable.')).toBeVisible();
    expect(screen.getByText(`Reference: ${reference}`)).toBeVisible();
    expect(screen.getByRole('button', { name: /retry/i })).toBeVisible();
    expect(saveButton()).toBeDisabled();
    expect(saved).toHaveLength(0);
  });

  it('shows the server’s refusal and reference when the save fails, and stays open', async () => {
    const reference = '3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c';
    server.use(
      ledgerHandler(),
      http.put('/api/directory/leases/:id', () =>
        HttpResponse.json(
          {
            code: 'validation_failed',
            errors: { TenantId: ['A tenant cannot have overlapping non-pending lease terms.'] },
            correlationId: reference,
          },
          { status: 400 },
        ),
      ),
    );
    const { onClose } = renderDialog();

    const rent = screen.getByLabelText('Lease rent');
    await userEvent.clear(rent);
    await userEvent.type(rent, '1500');
    await userEvent.click(saveButton());

    expect(
      await screen.findByText('A tenant cannot have overlapping non-pending lease terms.'),
    ).toBeVisible();
    expect(screen.getByText(`Reference: ${reference}`)).toBeVisible();
    expect(saveButton()).toHaveTextContent('Save lease');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows the save in progress and accepts no second click until it answers', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let puts = 0;
    server.use(
      ledgerHandler(),
      http.put('/api/directory/leases/:id', async () => {
        puts += 1;
        await held;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { onClose } = renderDialog();

    await userEvent.click(saveButton());

    const saving = await screen.findByRole('button', { name: 'Saving…' });
    expect(saving).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(saving);

    release();
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(puts).toBe(1);
  });

  it('reports a server failure with its reference, never as saved', async () => {
    const reference = '9d9d9d9d9d9d9d9d9d9d9d9d9d9d9d9d';
    server.use(
      ledgerHandler(),
      http.put('/api/directory/leases/:id', () =>
        HttpResponse.json(
          {
            code: 'internal_error',
            detail: 'The lease could not be saved.',
            correlationId: reference,
          },
          { status: 500 },
        ),
      ),
    );
    const { onClose } = renderDialog();

    await userEvent.click(saveButton());

    expect(await screen.findByText(`Reference: ${reference}`)).toBeVisible();
    expect(screen.getByRole('alert')).toBeVisible();
    expect(saveButton()).toBeEnabled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('works by keyboard, and Enter in a field never saves', async () => {
    server.use(ledgerHandler());
    const saved = captureSave();
    renderDialog();

    // Focus starts in the first field.
    expect(screen.getByLabelText('End date')).toHaveFocus();

    await userEvent.tab(); // Lifecycle
    await userEvent.tab(); // Lease rent
    expect(screen.getByLabelText('Lease rent')).toHaveFocus();
    await userEvent.keyboard('{Control>}a{/Control}1500{Enter}');
    expect(saved).toHaveLength(0);

    await userEvent.tab(); // Deposit required
    await userEvent.tab(); // Save lease
    expect(saveButton()).toHaveFocus();
    await userEvent.keyboard('{Enter}');

    await vi.waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({ rent: 1500 });
  });
});
