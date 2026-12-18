import type { PersistedWalletState, RewardAccount } from '../../types/wallet';

const TIERS = ['Red', 'Silver', 'Gold', 'Platinum'] as const;
type AirIndiaTier = (typeof TIERS)[number];

export interface AirIndiaSummary {
  memberId: string;
  balance: number;
  tier?: AirIndiaTier;
}

export function readAirIndiaSummary(data: string): AirIndiaSummary | null {
  if (data.length > 256) return null;
  try {
    const value = JSON.parse(data);
    if (value?.type !== 'air-india-summary' || typeof value.memberId !== 'string' ||
        !/^\d{9}$/.test(value.memberId) || !Number.isSafeInteger(value.balance) ||
        value.balance < 0) return null;
    return {
      memberId: value.memberId,
      balance: value.balance,
      tier: TIERS.find((tier) => tier === value.tier),
    };
  } catch {
    return null;
  }
}

export function applyAirIndiaSync(
  state: PersistedWalletState,
  memberKey: string,
  summary: Pick<AirIndiaSummary, 'balance' | 'tier'>,
  accountId?: string,
  syncedAt = new Date().toISOString()
): { state: PersistedWalletState; account: RewardAccount } | null {
  const linked = state.personalAccounts.find((entry) =>
    entry.providerId === 'air-india' && entry.syncMemberKey === memberKey
  );
  if (accountId && linked?.id !== accountId) return null;
  if (!linked && state.personalAccounts.some((entry) =>
    entry.providerId === 'air-india' && entry.source === 'synced'
  )) return null;
  if (linked && linked.source !== 'synced') return null;

  const account: RewardAccount = {
    ...linked,
    id: linked?.id ?? `air-india-${memberKey}`,
    programName: 'Air India Maharaja Club',
    providerId: 'air-india',
    category: 'airline',
    balance: summary.balance,
    unit: 'Points',
    expiryDate: linked?.expiryDate ?? null,
    expiryConfirmed: linked?.expiryConfirmed ?? false,
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced from Air India',
    updatedAt: syncedAt,
    syncMemberKey: memberKey,
    membershipTier: summary.tier ?? linked?.membershipTier,
  };
  return {
    account,
    state: {
      ...state,
      personalAccounts: linked
        ? state.personalAccounts.map((entry) => entry.id === linked.id ? account : entry)
        : [account, ...state.personalAccounts],
    },
  };
}
