import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '@/test/mocks/server';
import { StatementPage } from './ReportsPage';

const REFERENCE = 'e1e2e3e4e1e2e3e4e1e2e3e4e1e2e3e4';

function renderStatement() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '/owners/:id', element: <StatementPage /> }], {
    initialEntries: ['/owners/owner-1'],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('StatementPage when the statement cannot load', () => {
  it('carries the support reference and offers a retry', async () => {
    server.use(
      http.get('/api/statements/:ownerId', () =>
        HttpResponse.json(
          { detail: 'The statement period is still closing.', correlationId: REFERENCE },
          { status: 503 },
        ),
      ),
    );
    renderStatement();

    expect(await screen.findByText("Couldn't load the statement")).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('The statement period is still closing.');

    // An owner statement is the NCREC-facing artefact; "please retry in a moment" gave the operator
    // nothing to quote when it was actually the period lock talking.
    expect(screen.getByText(`Reference: ${REFERENCE}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
  });

  it('keeps the plain empty state for a missing owner id, which has no read to retry', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([{ path: '/owners', element: <StatementPage /> }], {
      initialEntries: ['/owners'],
    });
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(screen.getByText('Invalid statement URL')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});

// #1037: the page used to swap its whole view for a skeleton while another period loaded, which
// unmounted the period picker and closed it before a month could be chosen.
describe('StatementPage when another period is chosen', () => {
  const ENDING = { opening: 111.11, other: 222.22 };

  /** Serves January 2027 on a cash basis at once, and every other statement once `release` is called. */
  function serveStatements() {
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      http.get('/api/statements/:ownerId/internal-notes', () => HttpResponse.json({ notes: [] })),
      http.get('/api/statements/:ownerId', async ({ request }) => {
        const query = new URL(request.url).searchParams;
        const [year, month] = [Number(query.get('year')), Number(query.get('month'))];
        const basis = query.get('basis');
        const opening = year === 2027 && month === 1 && basis === 'cash';
        if (!opening) await released;
        return HttpResponse.json({
          ownerId: 'owner-1',
          ownerName: 'Helen Ford',
          propertyAddress: null,
          year,
          month,
          basis,
          beginning: 0,
          ending: opening ? ENDING.opening : ENDING.other,
          carryForward: null,
          sections: [],
          fiduciary: {
            pmIncomeExcluded: true,
            depositsRecognizedOnApplication: true,
            balanced: true,
            variance: 0,
            latestReconciledBank: null,
          },
        });
      }),
    );
    return { release };
  }

  const picker = () => screen.getByRole('dialog', { name: 'Select period' });
  const choose = (name: string) => userEvent.click(within(picker()).getByRole('button', { name }));

  /** Opens the page on January 2027, whatever today is, with its statement shown and the picker open. */
  async function openPicker() {
    vi.setSystemTime(new Date(2027, 0, 15, 12));
    const router = renderStatement();
    expect(await screen.findByText('$111.11')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'January 2027' }));
    return router;
  }

  it.each([
    { choice: '2026', label: 'January 2026', then: 'May 2026' },
    { choice: 'Accrual', label: 'January 2027', then: 'May 2027' },
  ])(
    'keeps the picker open on $choice, so a month can be chosen while it loads',
    async ({ choice, label, then }) => {
      const { release } = serveStatements();
      await openPicker();
      const opened = picker();

      await choose(choice);

      // Nothing of the old statement stays under the new period's label, and nothing acts on it.
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
      expect(screen.queryByText('$111.11')).toBeNull();
      expect(screen.queryByText('Ending balance')).toBeNull();
      expect(screen.getByRole('button', { name: 'PDF' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Deliver to owner' })).toBeNull();

      // The same open dialog, not a new one: a remount would also drop keyboard focus.
      expect(picker()).toBe(opened);
      expect(within(opened).getByRole('button', { name: choice })).toHaveFocus();
      await choose('May');
      expect(screen.queryByRole('dialog', { name: 'Select period' })).toBeNull();
      expect(screen.getByRole('button', { name: then })).toBeInTheDocument();

      release();
      expect(await screen.findByText('$222.22')).toBeInTheDocument();
      expect(screen.getByText(new RegExp(`Statement period ${then}`))).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'PDF' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Export CSV' })).toBeEnabled();
    },
  );

  it('keeps the picker when the chosen period cannot load, so another can be chosen', async () => {
    serveStatements();
    await openPicker();
    server.use(
      http.get('/api/statements/:ownerId', ({ request }) =>
        new URL(request.url).searchParams.get('year') === '2026'
          ? HttpResponse.json(
              { detail: 'The statement period is still closing.', correlationId: REFERENCE },
              { status: 503 },
            )
          : undefined,
      ),
    );

    await choose('2026');

    expect(await screen.findByText(`Reference: ${REFERENCE}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'PDF' })).toBeDisabled();
    await choose('2027');
    expect(await screen.findByText('$111.11')).toBeInTheDocument();
  });

  it('remembers a delivery for its own period, so the statement is not issued twice', async () => {
    const { release } = serveStatements();
    release();
    let deliveries = 0;
    let fail = () => {};
    const failed = new Promise<void>((resolve) => {
      fail = resolve;
    });
    server.use(
      http.post('/api/statements/:ownerId/deliver', async ({ request }) => {
        deliveries += 1;
        if (new URL(request.url).searchParams.get('basis') === 'cash') {
          return new HttpResponse(null, { status: 200 });
        }
        await failed;
        return HttpResponse.json({ detail: 'The mail queue is unavailable.' }, { status: 503 });
      }),
    );
    await openPicker();
    await userEvent.click(screen.getByRole('button', { name: 'Deliver to owner' }));
    expect(await screen.findByText('Queued for delivery')).toBeInTheDocument();

    // Another period starts clean, and its own delivery is still being sent when the user leaves it.
    await choose('Accrual');
    const deliverAccrual = await screen.findByRole('button', { name: 'Deliver to owner' });
    expect(deliverAccrual).toBeEnabled();
    expect(screen.queryByText('Queued for delivery')).toBeNull();
    await userEvent.click(deliverAccrual);
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();

    await choose('Cash');
    expect(screen.getByText('Queued for delivery')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deliver to owner' })).toBeDisabled();

    await choose('Accrual');
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    fail();
    expect(await screen.findByText('The mail queue is unavailable.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deliver to owner' })).toBeEnabled();
    expect(deliveries).toBe(2);
  });

  it.each([
    { part: 'year', choice: '2026' },
    { part: 'month', choice: 'May' },
  ])('offers delivery again once another $part is chosen', async ({ choice }) => {
    const { release } = serveStatements();
    release();
    server.use(
      http.post('/api/statements/:ownerId/deliver', () => new HttpResponse(null, { status: 200 })),
    );
    await openPicker();
    await userEvent.click(screen.getByRole('button', { name: 'Deliver to owner' }));
    expect(await screen.findByText('Queued for delivery')).toBeInTheDocument();

    await choose(choice);

    expect(await screen.findByText('$222.22')).toBeInTheDocument();
    expect(screen.queryByText('Queued for delivery')).toBeNull();
    expect(screen.getByRole('button', { name: 'Deliver to owner' })).toBeEnabled();
  });

  it('keeps a failed export until another period is chosen', async () => {
    const { release } = serveStatements();
    release();
    server.use(
      http.get('/api/statements/:ownerId/csv', () =>
        HttpResponse.json({ detail: 'The export is unavailable.' }, { status: 503 }),
      ),
    );
    await openPicker();
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByText('The export is unavailable.')).toBeInTheDocument();

    // Cash is already chosen, so this changes nothing.
    await choose('Cash');
    expect(screen.getByText('The export is unavailable.')).toBeInTheDocument();

    await choose('Accrual');
    expect(screen.queryByText('The export is unavailable.')).toBeNull();
  });

  it('names the period of an export that fails after another one is chosen', async () => {
    const { release } = serveStatements();
    release();
    let fail = () => {};
    const failed = new Promise<void>((resolve) => {
      fail = resolve;
    });
    server.use(
      http.get('/api/statements/:ownerId/csv', async () => {
        await failed;
        return HttpResponse.json({ detail: 'The export is unavailable.' }, { status: 503 });
      }),
    );
    await openPicker();
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await choose('Accrual');
    expect(await screen.findByText('$222.22')).toBeInTheDocument();

    fail();

    expect(await screen.findByText('The export is unavailable.')).toBeInTheDocument();
    expect(
      screen.getByText('This export was for January 2027 · cash basis, not the statement shown.'),
    ).toBeInTheDocument();
  });

  // The command palette goes straight from one owner's statement to another's.
  it('leaves a failed export with the owner it belongs to', async () => {
    serveStatements();
    server.use(
      http.get('/api/statements/:ownerId/csv', () =>
        HttpResponse.json({ detail: 'The export is unavailable.' }, { status: 503 }),
      ),
    );
    const router = await openPicker();
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByText('The export is unavailable.')).toBeInTheDocument();

    await act(() => router.navigate('/owners/owner-2'));

    expect(await screen.findByText('$111.11')).toBeInTheDocument();
    expect(screen.queryByText('The export is unavailable.')).toBeNull();
  });
});
