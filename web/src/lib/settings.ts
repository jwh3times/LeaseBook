import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import {
  getApiSettingsBanks,
  getApiSettingsOrg,
  postApiSettingsBanks,
  putApiSettingsBanksById,
  putApiSettingsBanksByIdActive,
  putApiSettingsOrg,
  unwrap,
  type BankAccountResponse,
  type CreateBankAccount,
  type OrgSettingsResponse,
  type UpdateBankAccountRequest,
  type UpdateOrgSettings,
} from '@/api';

export type OrgSettings = OrgSettingsResponse;
export type BankAccount = BankAccountResponse;
type UpdateOrgBody = UpdateOrgSettings;
type CreateBankBody = CreateBankAccount;

export const orgSettingsKey = ['org-settings'] as const;

export function useOrgSettings(): UseQueryResult<OrgSettings> {
  return useQuery({
    queryKey: orgSettingsKey,
    queryFn: () => unwrap(getApiSettingsOrg(), 'Failed to load settings'),
    staleTime: 60_000,
  });
}

export function useUpdateOrgSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: UpdateOrgBody) => {
      return unwrap(putApiSettingsOrg({ body }), 'Failed to save settings');
    },
    onSuccess: (data) => qc.setQueryData(orgSettingsKey, data),
  });
}

export function useBankAccounts(
  activeOnly = false,
  opts: { enabled?: boolean } = {},
): UseQueryResult<BankAccount[]> {
  return useQuery({
    queryKey: ['bank-accounts', { activeOnly }],
    enabled: opts.enabled ?? true,
    queryFn: () =>
      unwrap(
        getApiSettingsBanks({ query: activeOnly ? { activeOnly: true } : {} }),
        'Failed to load bank accounts',
      ),
  });
}

export function useSetBankAccountActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      return unwrap(
        putApiSettingsBanksByIdActive({ path: { id }, body: { isActive } }),
        'Failed to update the bank account',
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['bank-accounts'] }),
  });
}

/** Renames an account or corrects its institution or mask; its purpose never changes (#474). */
export function useUpdateBankAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: UpdateBankAccountRequest & { id: string }) => {
      return unwrap(
        putApiSettingsBanksById({ path: { id }, body }),
        'Failed to update the bank account',
      );
    },
    // Banking's tabs, the dashboard's bank rows, the owner statement's bank and the palette's results
    // carry the name too (#568).
    onSuccess: () =>
      Promise.all([
        invalidateBankLists(qc),
        qc.invalidateQueries({ queryKey: ['statement'] }),
        qc.invalidateQueries({ queryKey: ['search'] }),
      ]),
  });
}

/** The reads that list the organization's banks: a created or renamed account changes all of them. */
function invalidateBankLists(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ['bank-accounts'] }),
    qc.invalidateQueries({ queryKey: ['bank-balances'] }),
    qc.invalidateQueries({ queryKey: ['dashboard'] }),
  ]);
}

export function useCreateBankAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateBankBody) => {
      return unwrap(postApiSettingsBanks({ body }), 'Failed to create the bank account');
    },
    onSuccess: () => invalidateBankLists(qc),
  });
}
