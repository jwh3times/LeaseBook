import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '@/test/mocks/server';
import { SettingsPage } from './SettingsPage';

const ORG = {
  accountingBasis: 'cash',
  moneyNegativeDisplay: 'minus',
  legalName: 'Tarheel Property Group',
  address: null,
  city: 'Asheville',
  state: 'NC',
  zip: null,
  phone: null,
  logoBlobRef: null,
  rentDueDay: 1,
  lateFeeGraceDays: 5,
  lateFeeKind: 'flat',
  lateFeeAmount: 50,
  lateFeeRateBps: 500,
  timeZone: 'America/New_York',
};

const ACTIVE_BANK = {
  id: 'b1',
  name: 'Operating Trust',
  institution: 'First Citizens',
  mask: '4021',
  purpose: 'trust',
  isActive: true,
};

function renderSettings() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

describe('SettingsPage', () => {
  it('loads the org profile and persists a basis change', async () => {
    let saved: { accountingBasis?: string; moneyNegativeDisplay?: string } | null = null;
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/settings/banks', () => HttpResponse.json([])),
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      http.put('/api/settings/org', async ({ request }) => {
        saved = (await request.json()) as { accountingBasis: string; moneyNegativeDisplay: string };
        return HttpResponse.json({ ...ORG, ...saved });
      }),
    );

    renderSettings();
    expect(await screen.findByDisplayValue('Tarheel Property Group')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Accounting basis'), 'accrual');
    await userEvent.selectOptions(screen.getByLabelText('Negative amounts'), 'parens');
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(saved).toEqual(
      expect.objectContaining({ accountingBasis: 'accrual', moneyNegativeDisplay: 'parens' }),
    );
  });

  // #642: the calendar the books keep. Seven US zones, named for the reader, stored as IANA ids.
  it('offers the seven US time zones and saves the one chosen', async () => {
    let saved: Record<string, unknown> | null = null;
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/settings/banks', () => HttpResponse.json([])),
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      http.put('/api/settings/org', async ({ request }) => {
        saved = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...ORG, ...saved });
      }),
    );

    renderSettings();
    const zone = await screen.findByLabelText('Time zone');
    expect(zone).toHaveValue('America/New_York');
    expect(
      within(zone)
        .getAllByRole('option')
        .map((o) => [o.getAttribute('value'), o.textContent]),
    ).toEqual([
      ['America/New_York', 'Eastern'],
      ['America/Chicago', 'Central'],
      ['America/Denver', 'Mountain'],
      ['America/Phoenix', 'Arizona'],
      ['America/Los_Angeles', 'Pacific'],
      ['America/Anchorage', 'Alaska'],
      ['Pacific/Honolulu', 'Hawaii'],
    ]);

    await userEvent.selectOptions(zone, 'America/Chicago');
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(saved).toMatchObject({ timeZone: 'America/Chicago' });
  });

  it('leaves the stored time zone alone when the late-fee policy is saved', async () => {
    let saved: Record<string, unknown> | null = null;
    server.use(
      http.get('/api/settings/org', () =>
        HttpResponse.json({ ...ORG, timeZone: 'Pacific/Honolulu' }),
      ),
      http.get('/api/settings/banks', () => HttpResponse.json([])),
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      http.put('/api/settings/org', async ({ request }) => {
        saved = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...ORG, timeZone: 'Pacific/Honolulu', ...saved });
      }),
    );

    renderSettings();
    expect(await screen.findByLabelText('Time zone')).toHaveValue('Pacific/Honolulu');
    await userEvent.click(screen.getByRole('button', { name: /save late-fee policy/i }));

    expect(await screen.findAllByText('Saved')).not.toHaveLength(0);
    // The server keeps a zone a save does not name; the late-fee card does not own it.
    expect(saved).not.toHaveProperty('timeZone');
  });

  it('shows the server reason and reference when the org settings read fails', async () => {
    const reference = '0f0e0d0c0f0e0d0c0f0e0d0c0f0e0d0c';
    server.use(
      http.get('/api/settings/org', () =>
        HttpResponse.json(
          { detail: 'The settings service is unavailable.', correlationId: reference },
          { status: 503 },
        ),
      ),
      http.get('/api/settings/banks', () => HttpResponse.json([ACTIVE_BANK])),
    );
    renderSettings();

    // This branch was a bare string in a Card, so neither the `icon="alert"` sweep nor an
    // EmptyState-shaped audit could see it.
    expect(await screen.findByText('Couldn’t load settings')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('The settings service is unavailable.');
    expect(screen.getByText(`Reference: ${reference}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
  });

  it('does not claim nothing was saved when a read hits an unhandled server error', async () => {
    server.use(
      http.get('/api/settings/org', () =>
        HttpResponse.json(
          { code: 'internal_error', title: 'internal_error', correlationId: 'abcdefabcdefabcd' },
          { status: 500 },
        ),
      ),
      http.get('/api/settings/banks', () => HttpResponse.json([ACTIVE_BANK])),
    );
    renderSettings();

    expect(await screen.findByText('Couldn’t load settings')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong on our end.');
    expect(screen.queryByText(/nothing was saved/i)).toBeNull();
    expect(screen.getByText('Reference: abcdefabcdefabcd')).toBeInTheDocument();
  });

  it('reports the server reason and reference when creating a bank account fails', async () => {
    const reference = '6262626262626262626262626262beef';
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/settings/banks', () => HttpResponse.json([ACTIVE_BANK])),
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      http.post('/api/settings/banks', () =>
        HttpResponse.json(
          { detail: 'An account with that mask already exists.', correlationId: reference },
          { status: 409 },
        ),
      ),
    );
    renderSettings();

    await userEvent.click(await screen.findByRole('button', { name: 'New account' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Reserve Trust');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    // A bank account defines a trust boundary, so "check the fields" is the wrong answer to a
    // conflict — and it threw away the reference.
    expect(
      await screen.findByText('An account with that mask already exists.'),
    ).toBeInTheDocument();
    expect(screen.getByText(`Reference: ${reference}`)).toBeInTheDocument();
    expect(screen.queryByText(/check the fields and try again/i)).toBeNull();
  });

  it('lists trust bank accounts with status badge', async () => {
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/settings/banks', () => HttpResponse.json([ACTIVE_BANK])),
    );
    renderSettings();
    expect(await screen.findByText('Operating Trust')).toBeInTheDocument();
    expect(screen.getByText('••4021')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deactivate' })).toBeInTheDocument();
  });

  it('shows a bank-account load error instead of the empty state', async () => {
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/settings/banks', () =>
        HttpResponse.json(
          { detail: 'service unavailable', correlationId: 'c0ffee00c0ffee00c0ffee00c0ffee00' },
          { status: 503 },
        ),
      ),
    );

    renderSettings();

    // The heading still says what failed, and the alert now carries the server's own message plus
    // the support reference the operator has to quote (ADR-025) — not a handwritten description.
    expect(await screen.findByText("Couldn't load bank accounts")).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('service unavailable');
    expect(screen.getByText('Reference: c0ffee00c0ffee00c0ffee00c0ffee00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
    expect(screen.queryByText('No bank accounts yet.')).not.toBeInTheDocument();
  });

  it('recovers the bank-account list when the retry succeeds', async () => {
    let attempt = 0;
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/settings/banks', () => {
        attempt += 1;
        return attempt === 1
          ? HttpResponse.json({ detail: 'service unavailable' }, { status: 503 })
          : HttpResponse.json([ACTIVE_BANK]);
      }),
    );

    renderSettings();

    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Operating Trust')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('distinguishes the PM operating account from the operating trust account', async () => {
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/settings/banks', () =>
        HttpResponse.json([
          ACTIVE_BANK,
          {
            ...ACTIVE_BANK,
            id: 'b2',
            name: 'Management Checking',
            purpose: 'operating',
          },
        ]),
      ),
    );

    renderSettings();

    expect(await screen.findByText('Operating trust account')).toBeInTheDocument();
    expect(screen.getByText('PM operating account')).toBeInTheDocument();
    expect(screen.getByText('Bank accounts')).toBeInTheDocument();
    expect(screen.getAllByText('Inside the trust equation.')).not.toHaveLength(0);
    expect(screen.getByText('Outside the trust equation.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'New account' }));

    expect(
      screen.getByRole('option', {
        name: 'Operating trust account — Inside the trust equation.',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', {
        name: 'PM operating account — Outside the trust equation.',
      }),
    ).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Purpose'), 'operating');
    expect(screen.getByText(/management company's own non-trust bank account/i)).toHaveTextContent(
      /outside the trust equation.*cannot be changed after creation/i,
    );
  });

  it('edits an existing account’s name, institution and mask, keeping its purpose', async () => {
    // #474: a blank-stock check prints the bank's name, so an account created without an institution
    // must be able to gain one here — the print refusal (blank_stock_incomplete) points at this form.
    let body: unknown;
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      http.get('/api/settings/banks', () =>
        HttpResponse.json([{ ...ACTIVE_BANK, institution: null }]),
      ),
      http.put('/api/settings/banks/:id', async ({ request, params }) => {
        body = { id: params.id, ...((await request.json()) as object) };
        return HttpResponse.json({ ...ACTIVE_BANK, institution: 'First Mountain Bank' });
      }),
    );

    renderSettings();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Operating Trust' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit bank account' });
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Operating Trust');
    expect(within(dialog).getByLabelText('Mask (last 4)')).toHaveValue('4021');
    expect(within(dialog).queryByLabelText('Purpose')).toBeNull();

    server.use(
      http.get('/api/settings/banks', () =>
        HttpResponse.json([{ ...ACTIVE_BANK, institution: 'First Mountain Bank' }]),
      ),
    );
    await userEvent.type(within(dialog).getByLabelText('Institution'), 'First Mountain Bank');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await vi.waitFor(() =>
      expect(body).toEqual({
        id: 'b1',
        name: 'Operating Trust',
        institution: 'First Mountain Bank',
        mask: '4021',
      }),
    );
    expect(await screen.findByText('First Mountain Bank')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Edit bank account' })).toBeNull();
  });

  it('a rename marks the cached Banking tabs and dashboard bank rows stale, so they show the new name', async () => {
    // #568: Banking and the dashboard name banks from their own queries, cached for 30 seconds.
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      http.get('/api/settings/banks', () => HttpResponse.json([ACTIVE_BANK])),
      http.put('/api/settings/banks/:id', () =>
        HttpResponse.json({ ...ACTIVE_BANK, name: 'Main Trust' }),
      ),
    );

    const queryClient = renderSettings();
    const named = [['bank-balances'], ['dashboard'], ['statement'], ['search']];
    for (const key of named) queryClient.setQueryData(key, {});
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Operating Trust' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit bank account' });
    await userEvent.clear(within(dialog).getByLabelText('Name'));
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Main Trust');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await vi.waitFor(() =>
      expect(named.map((key) => [key[0], queryClient.getQueryState(key)?.isInvalidated])).toEqual(
        named.map((key) => [key[0], true]),
      ),
    );
  });

  it('deactivates a bank account and flips the badge to Inactive', async () => {
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      http.get('/api/settings/banks', () => HttpResponse.json([ACTIVE_BANK])),
      http.put('/api/settings/banks/:id/active', () =>
        HttpResponse.json({ ...ACTIVE_BANK, isActive: false }),
      ),
    );

    renderSettings();
    await screen.findByText('Operating Trust');

    // After clicking Deactivate the cache is invalidated — return inactive bank on refetch
    server.use(
      http.get('/api/settings/banks', () =>
        HttpResponse.json([{ ...ACTIVE_BANK, isActive: false }]),
      ),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText('Inactive')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reactivate' })).toBeInTheDocument();
  });

  it('shows inline 409 error when deactivation is blocked', async () => {
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      http.get('/api/settings/banks', () => HttpResponse.json([ACTIVE_BANK])),
      // The real `bank_account_has_uncleared` shape (SettingsEndpoints.cs). The page used to
      // hardcode a copy of this detail and render it for *any* failure of this mutation, so the
      // body was never read and a 500 here claimed the account had uncleared items (#360).
      http.put('/api/settings/banks/:id/active', () =>
        HttpResponse.json(
          {
            code: 'bank_account_has_uncleared',
            detail: 'Clear or reconcile outstanding items before deactivating.',
            correlationId: 'bank409ref',
          },
          { status: 409 },
        ),
      ),
    );

    renderSettings();
    await screen.findByText('Operating Trust');
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/clear or reconcile outstanding items/i);
    expect(alert).toHaveTextContent(/Reference: bank409ref/);
    // Badge stays Active
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it('does not blame uncleared items for a failure that was not about them', async () => {
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      http.get('/api/settings/banks', () => HttpResponse.json([ACTIVE_BANK])),
      http.put('/api/settings/banks/:id/active', () =>
        HttpResponse.json(
          { code: 'internal_error', detail: 'Boom.', correlationId: 'bank500ref' },
          { status: 500 },
        ),
      ),
    );

    renderSettings();
    await screen.findByText('Operating Trust');
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate' }));

    const alert = await screen.findByRole('alert');
    expect(alert).not.toHaveTextContent(/uncleared|clear or reconcile/i);
    expect(alert).toHaveTextContent(/Reference: bank500ref/);
  });

  it('shows the rate as a percentage, stores it in basis points, and keeps the org profile', async () => {
    let saved: Record<string, unknown> | null = null;
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/settings/banks', () => HttpResponse.json([])),
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      http.put('/api/settings/org', async ({ request }) => {
        saved = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...ORG, ...saved });
      }),
    );

    renderSettings();

    // Flat is the seeded kind, so the rate input is not on screen until the kind changes.
    expect(await screen.findByLabelText('Flat fee')).toHaveValue(50);
    expect(screen.queryByLabelText('Rate')).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Fee type'), 'percent');

    // 500 bps must render as 5, not 500 — the bps/percent boundary is the easiest thing to get
    // wrong here, and getting it wrong overstates every late fee by 100x.
    expect(screen.getByLabelText('Rate')).toHaveValue(5);

    await userEvent.clear(screen.getByLabelText('Rate'));
    await userEvent.type(screen.getByLabelText('Rate'), '7.5');
    await userEvent.click(screen.getByRole('button', { name: /save late-fee policy/i }));

    expect(await screen.findAllByText('Saved')).not.toHaveLength(0);
    expect(saved).toMatchObject({ lateFeeKind: 'percent', lateFeeRateBps: 750 });

    // The handler replaces the profile fields unconditionally, so a late-fee save that omitted them
    // would blank the org's legal name and city. They must ride along untouched.
    expect(saved).toMatchObject({ legalName: 'Tarheel Property Group', city: 'Asheville' });
  });

  it('keeps unsaved edits in the other cards when one card is saved', async () => {
    const stored = { ...ORG, cardFeeRateBps: 290, cardFeeFixed: 0.3, achFeeRateBps: 80 };
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(stored)),
      http.get('/api/settings/banks', () => HttpResponse.json([])),
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      http.get('/api/auth/me', () => HttpResponse.json({ email: 'a@b.test', role: 'PMAdmin' })),
      http.get('/api/payments', () => HttpResponse.json({ enabled: true, items: [] })),
      http.put('/api/settings/org', async ({ request }) =>
        HttpResponse.json({ ...stored, ...((await request.json()) as object) }),
      ),
    );
    renderSettings();

    const grace = await screen.findByLabelText('Grace days');
    await userEvent.clear(grace);
    await userEvent.type(grace, '9');
    const cardRate = (await screen.findAllByLabelText('Rate (%)'))[0]!;
    await userEvent.clear(cardRate);
    await userEvent.type(cardRate, '3.1');

    await userEvent.clear(screen.getByLabelText('Legal name'));
    await userEvent.type(screen.getByLabelText('Legal name'), 'Blue Ridge PM');
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();

    // Saving the profile replaces the settings every card was given; the other cards' edits were
    // unsaved, so they stay (#511).
    expect(screen.getByLabelText('Grace days')).toHaveValue(9);
    expect(screen.getAllByLabelText('Rate (%)')[0]).toHaveValue(3.1);
  });

  it('shows the stored values in a card after its own save', async () => {
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/settings/banks', () => HttpResponse.json([])),
      http.get('/api/auth/csrf', () => new HttpResponse(null, { status: 204 })),
      // The server answers with what it stored, which is not always what was typed.
      http.put('/api/settings/org', async ({ request }) =>
        HttpResponse.json({ ...ORG, ...((await request.json()) as object), legalName: 'Stored' }),
      ),
    );
    renderSettings();

    const legalName = await screen.findByLabelText('Legal name');
    await userEvent.clear(legalName);
    await userEvent.type(legalName, 'Typed');
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.getByLabelText('Legal name')).toHaveValue('Stored');
  });

  beforeEach(() => {
    document.body.innerHTML = '';
  });
});

// #561: Enter in a field submits each Settings form, and the fields' own constraints run before any
// request.
describe('SettingsPage forms from the keyboard', () => {
  /** Answers the reads and records each write by method and path, with its body. */
  function serveSettings() {
    const writes: string[] = [];
    const orgBodies: Record<string, unknown>[] = [];
    server.use(
      http.get('/api/settings/org', () => HttpResponse.json(ORG)),
      http.get('/api/settings/banks', () => HttpResponse.json([ACTIVE_BANK])),
      http.put('/api/settings/org', async ({ request }) => {
        writes.push('PUT /api/settings/org');
        const body = (await request.json()) as Record<string, unknown>;
        orgBodies.push(body);
        return HttpResponse.json({ ...ORG, ...body });
      }),
      http.post('/api/settings/banks', () => {
        writes.push('POST /api/settings/banks');
        return HttpResponse.json({ ...ACTIVE_BANK, id: 'b2', name: 'Reserve Trust' });
      }),
      http.put('/api/settings/banks/:id', () => {
        writes.push('PUT /api/settings/banks/b1');
        return HttpResponse.json(ACTIVE_BANK);
      }),
    );
    const queryClient = renderSettings();
    return { writes, orgBodies, queryClient };
  }

  it('creates a bank account once when Enter is pressed in a field', async () => {
    const { writes } = serveSettings();
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }));
    const dialog = screen.getByRole('dialog', { name: 'New bank account' });
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Reserve Trust{Enter}');

    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes).toEqual(['POST /api/settings/banks']);
  });

  it('a new account marks the cached Banking tabs and dashboard bank rows stale, so it appears there', async () => {
    // #568: Banking and the dashboard list banks from their own queries, cached for 30 seconds.
    const { queryClient } = serveSettings();
    const lists = [['bank-balances'], ['dashboard']];
    for (const key of lists) queryClient.setQueryData(key, {});
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }));
    const dialog = screen.getByRole('dialog', { name: 'New bank account' });
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Reserve Trust{Enter}');

    await vi.waitFor(() =>
      expect(lists.map((key) => [key[0], queryClient.getQueryState(key)?.isInvalidated])).toEqual(
        lists.map((key) => [key[0], true]),
      ),
    );
  });

  it('saves a bank account once when Enter is pressed in a field', async () => {
    const { writes } = serveSettings();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Operating Trust' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit bank account' });
    await userEvent.type(within(dialog).getByLabelText('Mask (last 4)'), '{Enter}');

    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes).toEqual(['PUT /api/settings/banks/b1']);
  });

  it('saves the organization profile once when Enter is pressed in a field', async () => {
    const { writes } = serveSettings();
    await userEvent.type(await screen.findByLabelText('Phone'), '828-555-0100{Enter}');

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(writes).toEqual(['PUT /api/settings/org']);
  });

  it('saves the late-fee policy once when Enter is pressed in a field', async () => {
    const { writes } = serveSettings();
    const grace = await screen.findByLabelText('Grace days');
    await userEvent.clear(grace);
    await userEvent.type(grace, '7{Enter}');

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(writes).toEqual(['PUT /api/settings/org']);
  });

  it('sends nothing for a rent due day past the 28th, from Enter or the button, and marks the field', async () => {
    const { writes, orgBodies } = serveSettings();
    const dueDay = await screen.findByLabelText('Rent due day');
    await userEvent.clear(dueDay);
    await userEvent.type(dueDay, '30{Enter}');
    await userEvent.click(screen.getByRole('button', { name: /save late-fee policy/i }));

    expect(dueDay).toBeInvalid();
    expect(screen.queryByText('Saved')).toBeNull();

    // Corrected and saved: the one write must carry the correction, because a write the refusal let
    // through would have been sent first.
    await userEvent.clear(dueDay);
    await userEvent.type(dueDay, '15{Enter}');
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(writes).toEqual(['PUT /api/settings/org']);
    expect(orgBodies).toEqual([expect.objectContaining({ rentDueDay: 15 })]);
  });
});
