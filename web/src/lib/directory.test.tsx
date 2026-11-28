import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { server } from '@/test/mocks/server';
import { useRunPreview, useRunPreviewIssuedCoverage } from '@/features/operations/useRuns';
import { useReportPreview, useStatement } from '@/features/reports/reports';
import { useDashboard } from './dashboard';
import { useSearch } from './search';
import {
  useCreateLease,
  useCreateOwner,
  useCreateProperty,
  useCreateTenant,
  useCreateUnit,
  useOwnerDetail,
  useOwners,
  useProperties,
  usePropertyDetail,
  useTenantDetail,
  useTenants,
  useUnits,
  useUpdateLease,
  useUpdateOwner,
  useUpdateProperty,
  useUpdateTenant,
  useUpdateUnit,
} from './directory';

/** How many times each read was fetched, by path. */
let reads: Record<string, number>;

const page = { items: [], total: 0, page: 1, pageSize: 200 };

/** Answers a read at `url` with `body`, counting each fetch under `name`. */
function countedRead(name: string, url: string, body: JsonBodyType) {
  return http.get(url, () => {
    reads[name] = (reads[name] ?? 0) + 1;
    return HttpResponse.json(body);
  });
}

beforeEach(() => {
  reads = {};
  server.use(
    countedRead('owners', '/api/directory/owners', page),
    countedRead('owner o1', '/api/directory/owners/o1', {
      id: 'o1',
      name: 'Hargrove Family Trust',
    }),
    countedRead('owner o2', '/api/directory/owners/o2', { id: 'o2', name: 'Pryor Holdings' }),
    countedRead('properties', '/api/directory/properties', page),
    countedRead('property p1', '/api/directory/properties/p1', { id: 'p1', ownerId: 'o1' }),
    countedRead('property p2', '/api/directory/properties/p2', { id: 'p2', ownerId: 'o2' }),
    countedRead('tenants', '/api/directory/tenants', page),
    countedRead('tenant t1', '/api/directory/tenants/t1', { id: 't1', displayName: 'Ana Ruiz' }),
    countedRead('tenant t2', '/api/directory/tenants/t2', { id: 't2', displayName: 'Ben Ode' }),
    countedRead('search', '/api/search', []),
    countedRead('dashboard', '/api/dashboard', {}),
    // The units read names its property in the query string, so one handler counts each property's.
    http.get('/api/directory/units', ({ request }) => {
      const propertyId = new URL(request.url).searchParams.get('propertyId');
      reads[`units ${propertyId}`] = (reads[`units ${propertyId}`] ?? 0) + 1;
      return HttpResponse.json([]);
    }),
    countedRead('rent roll', '/api/reports/rent-roll/preview', { columns: [], rows: [] }),
    countedRead('statement o1', '/api/statements/o1', {}),
    countedRead('disbursement preview', '/api/operations/runs/disbursement/preview', {}),
    countedRead('rent preview', '/api/operations/runs/rent/preview', {}),
    countedRead('late-fee preview', '/api/operations/runs/latefee/preview', {}),
    countedRead('rent coverage', '/api/operations/runs/rent/preview/issued-coverage', {
      rows: [],
    }),
    http.post('/api/directory/properties', () => HttpResponse.json({ id: 'pNew' })),
    http.post('/api/directory/owners', () => HttpResponse.json({ id: 'oNew' })),
    http.post('/api/directory/tenants', () => HttpResponse.json({ id: 'tNew' })),
    http.post('/api/directory/units', () => HttpResponse.json({ id: 'uNew' })),
    http.put('/api/directory/units/:id', () => new HttpResponse(null, { status: 204 })),
    http.post('/api/directory/leases', () => HttpResponse.json({ id: 'lNew' })),
    http.put('/api/directory/owners/:id', () => new HttpResponse(null, { status: 204 })),
    http.put('/api/directory/properties/:id', () => new HttpResponse(null, { status: 204 })),
    http.put('/api/directory/tenants/:id', () => new HttpResponse(null, { status: 204 })),
  );
});

/**
 * Mounts every directory read a create can change, plus `create`, on one client, and waits for the
 * first fetch of each. The reads stay mounted, so an invalidated one refetches at once, as it would
 * on a page that shows it.
 */
async function mountWithReads<T>(mutate: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () => ({
      owners: useOwners(),
      owner: useOwnerDetail('o1'),
      otherOwner: useOwnerDetail('o2'),
      properties: useProperties(),
      property: usePropertyDetail('p1'),
      otherProperty: usePropertyDetail('p2'),
      tenants: useTenants(),
      tenant: useTenantDetail('t1'),
      otherTenant: useTenantDetail('t2'),
      search: useSearch('Har'),
      dashboard: useDashboard(),
      units: useUnits('p1'),
      otherUnits: useUnits('p2'),
      rentRoll: useReportPreview('rent-roll', {}),
      statement: useStatement('o1', { basis: 'cash', year: 2026, month: 10 }),
      disbursements: useRunPreview('disbursement', 2026, 10),
      rentRun: useRunPreview('rent', 2026, 10),
      lateFeeRun: useRunPreview('latefee', 2026, 10),
      rentCoverage: useRunPreviewIssuedCoverage('rent', 2026, 10),
      mutation: mutate(),
    }),
    { wrapper },
  );
  await waitFor(() =>
    expect(reads).toEqual({
      owners: 1,
      'owner o1': 1,
      'owner o2': 1,
      properties: 1,
      'property p1': 1,
      'property p2': 1,
      tenants: 1,
      'tenant t1': 1,
      'tenant t2': 1,
      search: 1,
      dashboard: 1,
      'units p1': 1,
      'units p2': 1,
      'rent roll': 1,
      'statement o1': 1,
      'disbursement preview': 1,
      'rent preview': 1,
      'late-fee preview': 1,
      'rent coverage': 1,
    }),
  );
  return result;
}

// #559: a create refreshes every read whose result it changes, so nothing waits out the stale time.
describe('directory creates', () => {
  it("creating a property refetches its owner's list row and page, the properties and search", async () => {
    const result = await mountWithReads(useCreateProperty);
    await result.current.mutation.mutateAsync({
      ownerId: 'o1',
      address: '9 Cardinal Ct',
      city: null,
      state: null,
      zip: null,
      mgmtFeeBps: null,
    });

    await waitFor(() =>
      expect(reads).toMatchObject({ owners: 2, 'owner o1': 2, properties: 2, search: 2 }),
    );
    // Only the owner the property was created for has changed.
    expect(reads).toMatchObject({ 'owner o2': 1, tenants: 1 });
  });

  it('creating an owner refetches the owners and search', async () => {
    const result = await mountWithReads(useCreateOwner);
    await result.current.mutation.mutateAsync({
      name: 'New Owner',
      initials: null,
      contactEmail: null,
      contactPhone: null,
      defaultMgmtFeeBps: null,
      reserveAmount: 0,
    });

    await waitFor(() => expect(reads).toMatchObject({ owners: 2, search: 2 }));
    expect(reads).toMatchObject({ 'owner o1': 1, properties: 1, tenants: 1 });
  });

  it('creating a tenant refetches the tenants and search', async () => {
    const result = await mountWithReads(useCreateTenant);
    await result.current.mutation.mutateAsync({
      displayName: 'New Renter',
      contactEmail: null,
      contactPhone: null,
      lifecycleStatus: 'current',
    });

    await waitFor(() => expect(reads).toMatchObject({ tenants: 2, search: 2 }));
    expect(reads).toMatchObject({ owners: 1, 'owner o1': 1, properties: 1 });
  });
});

describe('unit writes', () => {
  const property = { id: 'p1', ownerId: 'o1' };

  it("adding a unit refetches its property, the property and owner unit counts, its owner's page and search", async () => {
    const result = await mountWithReads(() => useCreateUnit(property));
    await result.current.mutation.mutateAsync({
      propertyId: 'p1',
      label: '#3C',
      rent: 1525,
      availability: 'available',
    });

    await waitFor(() =>
      expect(reads).toMatchObject({
        'property p1': 2,
        // The add-lease picker lists the property's units.
        'units p1': 2,
        properties: 2,
        owners: 2,
        'owner o1': 2,
        search: 2,
        // A new unit has no lease in effect, so the dashboard's vacancy counts it.
        dashboard: 2,
      }),
    );
    // No other property or owner gained a unit, and no tenant's lease changed.
    expect(reads).toMatchObject({
      'property p2': 1,
      'units p2': 1,
      'owner o2': 1,
      tenants: 1,
      'tenant t1': 1,
    });
  });

  it('editing a unit refetches its property, every tenant read that shows its label, and search', async () => {
    const result = await mountWithReads(() => useUpdateUnit(property));
    await result.current.mutation.mutateAsync({
      id: 'u1',
      label: '#3C',
      rent: 1525,
      availability: 'unavailable',
    });

    await waitFor(() =>
      expect(reads).toMatchObject({
        'property p1': 2,
        'units p1': 2,
        tenants: 2,
        'tenant t1': 2,
        search: 2,
      }),
    );
    // A label, asking rent or availability change moves no unit count, and vacancy ignores
    // availability.
    expect(reads).toMatchObject({
      dashboard: 1,
      'property p2': 1,
      properties: 1,
      owners: 1,
      'owner o1': 1,
      'owner o2': 1,
    });
  });
});

describe('units read', () => {
  it('reads nothing until a property is chosen', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => ({ none: useUnits(''), chosen: useUnits('p1') }), {
      wrapper,
    });

    // By the time the chosen property's units have arrived, the unchosen read has sent nothing.
    await waitFor(() => expect(result.current.chosen.isSuccess).toBe(true));
    expect(result.current.none.fetchStatus).toBe('idle');
    expect(reads).toEqual({ 'units p1': 1 });
  });
});

describe('lease writes', () => {
  const property = { id: 'p1', ownerId: 'o1' };

  it("adding a lease refetches the tenant, its unit's occupancy everywhere it shows, the dashboard, search and the rent roll", async () => {
    const result = await mountWithReads(() => useCreateLease('t1'));
    await result.current.mutation.mutateAsync({
      property,
      lease: {
        tenantId: 't1',
        unitId: 'u1',
        startDate: '2026-11-15',
        endDate: null,
        rent: 1450,
        depositRequired: 1450,
        status: 'active',
      },
    });

    await waitFor(() =>
      expect(reads).toMatchObject({
        // The ledger header shows the lease, its unit and property.
        'tenant t1': 2,
        // The tenant row shows the unit label and lease rent.
        tenants: 2,
        // The unit is now occupied: on its property, in the picker, in the occupied count and on
        // its owner's property rows.
        'property p1': 2,
        'units p1': 2,
        properties: 2,
        'owner o1': 2,
        // Vacancy and scheduled rent.
        dashboard: 2,
        // A tenant's search sublabel is the unit of their lease.
        search: 2,
        'rent roll': 2,
      }),
    );
    // No other property or owner changed, and the owners list counts units, not leases.
    expect(reads).toMatchObject({
      'property p2': 1,
      'units p2': 1,
      'owner o2': 1,
      owners: 1,
    });
  });
});

describe('owner writes', () => {
  // Owner o1 holds property p1; p2 is another owner's.
  const owner = { id: 'o1', properties: [{ id: 'p1' }] };

  it("editing an owner refetches every read that shows its name, fee rate or reserve, and no other owner's", async () => {
    const result = await mountWithReads(() => useUpdateOwner(owner));
    await result.current.mutation.mutateAsync({
      id: 'o1',
      name: 'Hargrove Family Trust II',
      initials: 'HFT',
      contactEmail: null,
      contactPhone: null,
      defaultMgmtFeeBps: 825,
      reserveAmount: 500,
    });

    await waitFor(() =>
      expect(reads).toMatchObject({
        // The owner's own page and its list row.
        'owner o1': 2,
        owners: 2,
        // The owner's name on its properties' rows and pages, and on every tenant page it reaches.
        properties: 2,
        'property p1': 2,
        'tenant t1': 2,
        search: 2,
        // The dashboard names owners in its balances and counts what is above each reserve.
        dashboard: 2,
        // The next disbursement run uses the new fee rate and reserve.
        'disbursement preview': 2,
        // The owner's statement and report previews name the owner.
        'statement o1': 2,
        'rent roll': 2,
      }),
    );
    // Another owner, another owner's property, the tenant list and the units are untouched.
    expect(reads).toMatchObject({
      'owner o2': 1,
      'property p2': 1,
      tenants: 1,
      'units p1': 1,
    });
  });
});

describe('property writes', () => {
  // Property p1 belongs to owner o1, and t1 is its tenant today; t2 lives elsewhere.
  const property = { id: 'p1', ownerId: 'o1', tenants: [{ id: 't1' }] };

  it("editing a property's address refetches every read that shows it, and no other property's", async () => {
    const result = await mountWithReads(() => useUpdateProperty(property));
    await result.current.mutation.mutateAsync({
      id: 'p1',
      address: '14 Oak Street',
      city: 'Durham',
      state: 'NC',
      zip: '27701',
      mgmtFeeBps: null,
    });

    await waitFor(() =>
      expect(reads).toMatchObject({
        // The property's own page and its list row.
        'property p1': 2,
        properties: 2,
        // Its owner's page lists it by address.
        'owner o1': 2,
        // Its tenants' pages show the address under their unit.
        'tenant t1': 2,
        search: 2,
        // Statements print the address, the owner's and (after a transfer) a former owner's, as
        // does the rent roll.
        'statement o1': 2,
        'rent roll': 2,
        // A run's issued-statement check names each affected property by its address.
        'rent coverage': 2,
      }),
    );
    // Another property, its owner, another tenant, the lists that show no address, and the reads
    // that name no property are untouched.
    expect(reads).toMatchObject({
      'property p2': 1,
      'owner o2': 1,
      'tenant t2': 1,
      owners: 1,
      tenants: 1,
      'units p1': 1,
      dashboard: 1,
      'disbursement preview': 1,
      'rent preview': 1,
    });
  });
});

describe('lease edits', () => {
  it('editing a lease refetches occupancy, rent and run reads, and leaves other tenants and owners alone', async () => {
    server.use(
      http.put('/api/directory/leases/:id', () => new HttpResponse(null, { status: 204 })),
    );
    const result = await mountWithReads(() => useUpdateLease('t1', 'o1'));
    await result.current.mutation.mutateAsync({
      id: 'l1',
      tenantId: 't1',
      unitId: 'u1',
      startDate: '2025-06-01',
      endDate: '2026-03-15',
      rent: 1500,
      depositRequired: 1450,
      status: 'ended',
    });

    await waitFor(() =>
      expect(reads).toMatchObject({
        // The tenant's header and list row show the lease.
        'tenant t1': 2,
        tenants: 2,
        // Ending a lease moves occupancy and vacancy; the tenant read names no property, so every
        // property page and unit list refetches.
        'property p1': 2,
        'property p2': 2,
        'units p1': 2,
        'units p2': 2,
        properties: 2,
        'owner o1': 2,
        dashboard: 2,
        search: 2,
        'rent roll': 2,
        // The rent and late-fee runs value the lease rent, its term and its late-fee overrides.
        'rent preview': 2,
        'late-fee preview': 2,
      }),
    );
    expect(reads).toMatchObject({
      'tenant t2': 1,
      'owner o2': 1,
      owners: 1,
      'statement o1': 1,
      'disbursement preview': 1,
      'rent coverage': 1,
    });
  });
});

describe('tenant writes', () => {
  it("editing a tenant refetches every read that shows its name or lifecycle, and no other tenant's", async () => {
    const result = await mountWithReads(() => useUpdateTenant('t1'));
    await result.current.mutation.mutateAsync({
      id: 't1',
      displayName: 'Ana Ruiz-Ode',
      contactEmail: 'ana@example.test',
      contactPhone: null,
      lifecycleStatus: 'evicting',
    });

    await waitFor(() =>
      expect(reads).toMatchObject({
        // The tenant's own ledger header and its list row.
        'tenant t1': 2,
        tenants: 2,
        // Property pages list their tenants by name and lifecycle; the tenant read names no
        // property, so every property page refetches.
        'property p1': 2,
        'property p2': 2,
        search: 2,
        // The rent and late-fee runs label each row with the tenant's name, as the rent roll does.
        'rent preview': 2,
        'late-fee preview': 2,
        'rent roll': 2,
      }),
    );
    // Another tenant, the owner reads, the dashboard and the owner-level run are untouched.
    expect(reads).toMatchObject({
      'tenant t2': 1,
      owners: 1,
      'owner o1': 1,
      properties: 1,
      dashboard: 1,
      'statement o1': 1,
      'disbursement preview': 1,
      // A run's issued-statement check names owners and properties, never tenants.
      'rent coverage': 1,
    });
  });
});
