import {
  useMutation,
  useQuery,
  useQueryClient,
  type Query,
  type UseQueryResult,
} from '@tanstack/react-query';
import {
  getApiDirectoryOwners,
  getApiDirectoryOwnersById,
  getApiDirectoryProperties,
  getApiDirectoryPropertiesById,
  getApiDirectoryTenants,
  getApiDirectoryTenantsById,
  getApiDirectoryUnits,
  postApiDirectoryLeases,
  postApiDirectoryOwners,
  postApiDirectoryProperties,
  postApiDirectoryPropertiesByIdOwnershipTransfers,
  postApiDirectoryTenants,
  postApiDirectoryUnits,
  putApiDirectoryLeasesById,
  putApiDirectoryOwnersById,
  putApiDirectoryPropertiesById,
  putApiDirectoryTenantsById,
  putApiDirectoryUnitsById,
  type CreateLease,
  type CreateOwner,
  type CreateProperty,
  type CreateTenant,
  type CreateUnit,
  type OwnerDetail,
  type OwnerListRow,
  type PagedResponseOfOwnerListRow,
  type PagedResponseOfPropertyListRow,
  type PagedResponseOfTenantListRow,
  type PropertyDetail,
  type PropertyListRow,
  type PropertyOwnershipTransferResult,
  type TenantDetail,
  type TenantListRow,
  type TransferPropertyOwnershipRequest,
  type UnitRow,
  type UpdateLease,
  type UpdateOwner,
  type UpdateProperty,
  type UpdateTenant,
  type UpdateUnit,
  unwrap,
} from '@/api';

export type {
  OwnerDetail,
  OwnerListRow,
  PropertyDetail,
  PropertyListRow,
  PropertyOwnershipTransferResult,
  TenantDetail,
  TenantListRow,
  UnitRow,
};

// .NET 10's OpenAPI types decimals as JSON-Schema ["number","string"], so the generated client widens
// numeric fields to `number | string` even though they arrive as JSON numbers. Coerce at the render
// boundary so money/quantities reach `<Money>` and arithmetic as real numbers.
export const num = (value: number | string | null | undefined): number =>
  value == null ? 0 : typeof value === 'number' ? value : Number(value);

/** A tenant's operational lifecycle, in the order the screens offer it (TenantLifecycleStatus). */
export const TENANT_LIFECYCLE_STATUSES = ['current', 'evicting', 'past'] as const;

// At demo/Pro scale (≤ 300 units) the UI loads one ample page and filters client-side instantly (P42),
// so the hooks fetch a large first page and the screens narrow it in memory.
const PAGE = 200;

export function useTenants(): UseQueryResult<PagedResponseOfTenantListRow> {
  return useQuery({
    queryKey: ['tenants'],
    queryFn: async () =>
      unwrap(
        getApiDirectoryTenants({ query: { pageSize: PAGE } }),
        'Failed to load the tenant list',
      ),
  });
}

export function useOwners(
  opts: { enabled?: boolean } = {},
): UseQueryResult<PagedResponseOfOwnerListRow> {
  return useQuery({
    queryKey: ['owners'],
    enabled: opts.enabled ?? true,
    queryFn: async () =>
      unwrap(getApiDirectoryOwners({ query: { pageSize: PAGE } }), 'Failed to load the owner list'),
  });
}

export function useProperties(
  opts: { enabled?: boolean } = {},
): UseQueryResult<PagedResponseOfPropertyListRow> {
  return useQuery({
    queryKey: ['properties'],
    enabled: opts.enabled ?? true,
    queryFn: async () =>
      unwrap(
        getApiDirectoryProperties({ query: { pageSize: PAGE } }),
        'Failed to load the property list',
      ),
  });
}

/** The key of a property's units read, which the unit and lease writes invalidate by. */
export const unitsKey = (propertyId: string) => ['units', propertyId] as const;

/**
 * A property's units, each with its occupancy today and its availability (#781): the add-lease
 * dialog's unit picker. Nothing is read until a property is chosen.
 */
export function useUnits(propertyId: string): UseQueryResult<UnitRow[]> {
  return useQuery({
    queryKey: unitsKey(propertyId),
    enabled: propertyId !== '',
    queryFn: async () =>
      unwrap(
        getApiDirectoryUnits({ query: { propertyId } }),
        "Failed to load the property's units",
      ),
  });
}

export function useTenantDetail(id: string): UseQueryResult<TenantDetail> {
  return useQuery({
    queryKey: ['tenant', id],
    queryFn: async () =>
      unwrap(getApiDirectoryTenantsById({ path: { id } }), 'Failed to load the tenant'),
  });
}

export function useOwnerDetail(id: string): UseQueryResult<OwnerDetail> {
  return useQuery({
    queryKey: ['owner', id],
    queryFn: async () =>
      unwrap(getApiDirectoryOwnersById({ path: { id } }), 'Failed to load the owner'),
  });
}

export function usePropertyDetail(id: string): UseQueryResult<PropertyDetail> {
  return useQuery({
    queryKey: ['property', id],
    queryFn: async () =>
      unwrap(getApiDirectoryPropertiesById({ path: { id } }), 'Failed to load the property'),
  });
}

type CreateTenantBody = CreateTenant;
type CreateOwnerBody = CreateOwner;
type CreatePropertyBody = CreateProperty;

type UpdateLeaseBody = UpdateLease;

/**
 * Updates a lease (WP-6). `UpdateLease` replaces every field rather than patching, so callers must
 * send the lease back whole — the tenant-detail read returns everything needed for that round trip.
 *
 * An edit can end the lease or change its rent (#784), and either changes more than the tenant
 * header: unit occupancy and vacancy on the property, unit and owner pages, the tenant list, the
 * dashboard's scheduled rent, the rent roll, the rent and late-fee run previews, and what search
 * finds. So it refreshes every one of those reads, as creating a lease does (#559). It changes no
 * ledger row, balance or amount owed, so the tenant ledger is left alone. The tenant detail does not name the property, so its
 * detail and unit lists are refreshed as a family.
 */
export function useUpdateLease(tenantId: string, ownerId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: UpdateLeaseBody & { id: string }) =>
      // Throwing the raw problem body skipped `toApiError`, so the rejection reached the UI with no
      // `message` and no `status` — the surface fell back to its own copy while the server's reason
      // sat unread in the object. The endpoint answers 204, hence `allowNoContent`.
      unwrap(
        putApiDirectoryLeasesById({ path: { id }, body: body as UpdateLeaseBody }),
        'Failed to save the lease.',
        { allowNoContent: true },
      ),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['tenant', tenantId] }),
        qc.invalidateQueries({ queryKey: ['tenants'] }),
        qc.invalidateQueries({ queryKey: ['property'] }),
        qc.invalidateQueries({ queryKey: ['units'] }),
        qc.invalidateQueries({ queryKey: ['properties'] }),
        ...(ownerId ? [qc.invalidateQueries({ queryKey: ['owner', ownerId] })] : []),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
        qc.invalidateQueries({ queryKey: ['search'] }),
        qc.invalidateQueries({ queryKey: ['report-preview'] }),
        // Lease rent, the term and the late-fee overrides are what the rent and late-fee runs value.
        qc.invalidateQueries({ predicate: runPreviewsOf(['rent', 'latefee']) }),
      ]),
  });
}

// A create refreshes every read whose result it changes, so none of them shows the old state until
// the 30-second stale time runs out (#559). Every create can change what the palette's search finds.
// The dashboard's owner balances are summed from journal lines, so a record with no postings has no
// row there and none of these touches it.

export function useCreateTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateTenantBody) => {
      return unwrap(postApiDirectoryTenants({ body }), 'Failed to create the tenant');
    },
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['tenants'] }),
        qc.invalidateQueries({ queryKey: ['search'] }),
      ]),
  });
}

export function useCreateOwner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateOwnerBody) => {
      return unwrap(postApiDirectoryOwners({ body }), 'Failed to create the owner');
    },
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['owners'] }),
        qc.invalidateQueries({ queryKey: ['search'] }),
      ]),
  });
}

/** The owner gains a property, so its row in the owners list and its own page change too. */
export function useCreateProperty() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreatePropertyBody) => {
      return unwrap(postApiDirectoryProperties({ body }), 'Failed to create the property');
    },
    onSuccess: (_created, body) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['properties'] }),
        qc.invalidateQueries({ queryKey: ['owners'] }),
        qc.invalidateQueries({ queryKey: ['owner', body.ownerId] }),
        qc.invalidateQueries({ queryKey: ['search'] }),
      ]),
  });
}

/**
 * Records an effective-dated ownership transfer (ADR-036): the property's owner changes and every
 * held security deposit moves to the buyer in one transaction. The owner reads refetch too, since
 * each side's "Deposits held" and property list change with it.
 */
export function useTransferPropertyOwnership(propertyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: TransferPropertyOwnershipRequest) =>
      unwrap(
        postApiDirectoryPropertiesByIdOwnershipTransfers({ path: { id: propertyId }, body }),
        'Failed to transfer the property.',
      ),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['property', propertyId] }),
        qc.invalidateQueries({ queryKey: ['properties'] }),
        qc.invalidateQueries({ queryKey: ['owners'] }),
        qc.invalidateQueries({ queryKey: ['owner'] }),
      ]),
  });
}

// The operations feature owns the run keys: `runPreviewKey` is ['operations', 'preview', type, year,
// month], and `runPreviewIssuedCoverageKey` adds 'issued-coverage'. A prefix cannot pick one without
// the other, so these predicates do.

/** The run previews of the named run types, without their issued-statement checks. */
const runPreviewsOf =
  (types: readonly string[]) =>
  ({ queryKey }: Query): boolean =>
    queryKey.length === 5 &&
    queryKey[0] === 'operations' &&
    queryKey[1] === 'preview' &&
    types.includes(String(queryKey[2]));

/** Every run's issued-statement check, which names each affected owner and property. */
const runIssuedCoverage = ({ queryKey }: Query): boolean =>
  queryKey[0] === 'operations' &&
  queryKey[1] === 'preview' &&
  queryKey.at(-1) === 'issued-coverage';

/** The property an edit belongs to: its owner, and the tenants whose pages show its address. */
export interface PropertyEditTarget {
  id: string;
  ownerId: string;
  tenants: readonly { id: string }[];
}

/**
 * Corrects a property's address (#783). `UpdateProperty` replaces every field, the management-fee
 * override included, so callers send the override back exactly as the read returned it.
 *
 * The address shows on the property's page and list row, its owner's page, the pages of its tenants
 * today (the property read lists exactly the tenants whose page names it), search, statements (a
 * former owner's too, for the months before a transfer), the rent roll and a run's issued-statement
 * check. No count, balance or run line changes.
 */
export function useUpdateProperty(property: PropertyEditTarget) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: UpdateProperty) =>
      unwrap(
        putApiDirectoryPropertiesById({ path: { id }, body: { id, ...body } }),
        'Failed to save the property.',
        { allowNoContent: true },
      ),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['property', property.id] }),
        qc.invalidateQueries({ queryKey: ['properties'] }),
        qc.invalidateQueries({ queryKey: ['owner', property.ownerId] }),
        ...property.tenants.map((tenant) =>
          qc.invalidateQueries({ queryKey: ['tenant', tenant.id] }),
        ),
        qc.invalidateQueries({ queryKey: ['search'] }),
        qc.invalidateQueries({ queryKey: ['statement'] }),
        qc.invalidateQueries({ queryKey: ['report-preview'] }),
        qc.invalidateQueries({ predicate: runIssuedCoverage }),
      ]),
  });
}

/**
 * Corrects a tenant (#783): display name, contact and lifecycle status. `UpdateTenant` replaces all
 * four, so callers send the tenant back whole. Lifecycle is operational only; nothing it changes
 * posts or moves money.
 *
 * The name and lifecycle show on the tenant's ledger header and list row and on the property page
 * listing it, which the tenant read does not name, so every property page refetches. The name also
 * shows in search, on the rent and late-fee run previews' rows and in the rent roll.
 */
export function useUpdateTenant(tenantId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: UpdateTenant) =>
      unwrap(
        putApiDirectoryTenantsById({ path: { id }, body: { id, ...body } }),
        'Failed to save the tenant.',
        { allowNoContent: true },
      ),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['tenant', tenantId] }),
        qc.invalidateQueries({ queryKey: ['tenants'] }),
        qc.invalidateQueries({ queryKey: ['property'] }),
        qc.invalidateQueries({ queryKey: ['search'] }),
        qc.invalidateQueries({ predicate: runPreviewsOf(['rent', 'latefee']) }),
        qc.invalidateQueries({ queryKey: ['report-preview'] }),
      ]),
  });
}

/** The property a unit write belongs to: its page, and the owner whose unit count it changes. */
export interface UnitParent {
  id: string;
  ownerId: string;
}

/**
 * Adds a unit to a property. The property's own page and its units (the add-lease picker), the
 * properties list's and the owners list's unit counts, the owner's page, search (units are
 * searchable) and the dashboard's vacancy — a new unit has no lease in effect — all change with it.
 */
export function useCreateUnit(property: UnitParent) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateUnit) =>
      unwrap(postApiDirectoryUnits({ body }), 'Failed to add the unit.'),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['property', property.id] }),
        qc.invalidateQueries({ queryKey: unitsKey(property.id) }),
        qc.invalidateQueries({ queryKey: ['properties'] }),
        qc.invalidateQueries({ queryKey: ['owners'] }),
        qc.invalidateQueries({ queryKey: ['owner', property.ownerId] }),
        qc.invalidateQueries({ queryKey: ['search'] }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
      ]),
  });
}

/**
 * Edits a unit's label, asking rent and availability. `UpdateUnit` replaces all three, so callers
 * send the unit back whole. No count moves, and vacancy ignores availability, but all three show in
 * the add-lease picker, and the label shows on every tenant row and tenant page of a lease on the
 * unit and in search, so those refetch with the property.
 */
export function useUpdateUnit(property: UnitParent) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: UpdateUnit) =>
      unwrap(
        putApiDirectoryUnitsById({ path: { id }, body: { id, ...body } }),
        'Failed to save the unit.',
        { allowNoContent: true },
      ),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['property', property.id] }),
        qc.invalidateQueries({ queryKey: unitsKey(property.id) }),
        qc.invalidateQueries({ queryKey: ['tenants'] }),
        qc.invalidateQueries({ queryKey: ['tenant'] }),
        qc.invalidateQueries({ queryKey: ['search'] }),
      ]),
  });
}

/**
 * Creates a lease for a tenant (#781). Creating one posts nothing, so no ledger or balance read
 * changes; what changes is which unit the tenant is in and whether that unit is occupied. Every read
 * showing either refetches: the tenant and the tenant list (unit label, lease rent), the unit's
 * property, its units and the occupied count, its owner's property rows, the dashboard's vacancy and
 * scheduled rent, the tenant's search sublabel, and any report preview, the rent roll among them.
 */
export function useCreateLease(tenantId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ lease }: { lease: CreateLease; property: UnitParent }) =>
      unwrap(postApiDirectoryLeases({ body: lease }), 'Failed to add the lease.'),
    onSuccess: (_created, { property }) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['tenant', tenantId] }),
        qc.invalidateQueries({ queryKey: ['tenants'] }),
        qc.invalidateQueries({ queryKey: ['property', property.id] }),
        qc.invalidateQueries({ queryKey: unitsKey(property.id) }),
        qc.invalidateQueries({ queryKey: ['properties'] }),
        qc.invalidateQueries({ queryKey: ['owner', property.ownerId] }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
        qc.invalidateQueries({ queryKey: ['search'] }),
        qc.invalidateQueries({ queryKey: ['report-preview'] }),
      ]),
  });
}

/** The owner an edit belongs to: its id, and the properties whose rows and pages show its name. */
export interface OwnerEditTarget {
  id: string;
  properties: readonly { id: string }[];
}

/**
 * Edits an owner (#782). `UpdateOwner` replaces every field, so callers send the owner back whole:
 * the owner read carries all six for that, initials included. The fee rate and reserve overwrite in
 * place, with the audit row as their history, and the next run uses them.
 *
 * The name shows on the owner's page and list row, its properties' rows and pages, every tenant page
 * the owner reaches (which this page cannot list, so all of them), search, the dashboard's owner
 * balances, the owner's statements and report previews. The reserve also moves the dashboard's
 * available-to-disburse, and the fee rate and reserve both move the run previews.
 */
export function useUpdateOwner(owner: OwnerEditTarget) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: UpdateOwner) =>
      unwrap(
        putApiDirectoryOwnersById({ path: { id }, body: { id, ...body } }),
        'Failed to save the owner.',
        { allowNoContent: true },
      ),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['owner', owner.id] }),
        qc.invalidateQueries({ queryKey: ['owners'] }),
        qc.invalidateQueries({ queryKey: ['properties'] }),
        ...owner.properties.map((property) =>
          qc.invalidateQueries({ queryKey: ['property', property.id] }),
        ),
        qc.invalidateQueries({ queryKey: ['tenant'] }),
        qc.invalidateQueries({ queryKey: ['search'] }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
        // `runPreviewKey`'s prefix; the operations feature owns the key, and a lib hook names it.
        qc.invalidateQueries({ queryKey: ['operations', 'preview'] }),
        qc.invalidateQueries({ queryKey: ['statement', owner.id] }),
        qc.invalidateQueries({ queryKey: ['report-preview'] }),
      ]),
  });
}
