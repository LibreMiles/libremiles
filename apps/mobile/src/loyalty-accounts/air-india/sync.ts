import type {
  PersistedWalletState,
  PointsExpiryMonthYear,
  RewardAccount,
} from '../../types/wallet';
import { isValidIsoTimestamp, sanitizePointsExpiry } from '../../utils/dates';
import {
  appendBalanceHistoryEntry,
  MAX_BALANCE_HISTORY_ENTRIES,
} from '../../utils/format';

const TIERS = ['Red', 'Silver', 'Gold', 'Platinum'] as const;
export type AirIndiaTier = (typeof TIERS)[number];

export interface AirIndiaSummary {
  memberId: string;
  balance: number;
  tier?: AirIndiaTier;
  pointsExpiry?: PointsExpiryMonthYear;
}

export interface AirIndiaEnrichment {
  memberId?: string;
  tier?: AirIndiaTier;
  pointsExpiry?: PointsExpiryMonthYear;
  page?: 'points' | 'tier' | 'summary';
  done?: boolean;
}

export function readAirIndiaSummary(data: string): AirIndiaSummary | null {
  if (data.length > 512) return null;
  try {
    const value = JSON.parse(data);
    if (
      value?.type !== 'air-india-summary' ||
      typeof value.memberId !== 'string' ||
      !/^\d{9}$/.test(value.memberId) ||
      !Number.isSafeInteger(value.balance) ||
      value.balance < 0 ||
      value.balance > 50_000_000
    )
      return null;
    const summary: AirIndiaSummary = {
      memberId: value.memberId,
      balance: value.balance,
      tier: TIERS.find((tier) => tier === value.tier),
    };
    const pointsExpiry = sanitizePointsExpiry(value.pointsExpiry);
    if (pointsExpiry) summary.pointsExpiry = pointsExpiry;
    return summary;
  } catch {
    return null;
  }
}

export function readAirIndiaEnrichment(
  data: string,
): AirIndiaEnrichment | null {
  if (data.length > 512) return null;
  try {
    const value = JSON.parse(data);
    if (value?.type !== 'air-india-enrichment') return null;
    let memberId: string | undefined;
    if (value.memberId !== undefined) {
      if (typeof value.memberId !== 'string' || !/^\d{9}$/.test(value.memberId))
        return null;
      memberId = value.memberId;
    }
    const page =
      value.page === 'points' ||
      value.page === 'tier' ||
      value.page === 'summary'
        ? value.page
        : undefined;
    const enrichment: AirIndiaEnrichment = {};
    if (memberId !== undefined) enrichment.memberId = memberId;
    const tier = TIERS.find((t) => t === value.tier);
    if (tier !== undefined) enrichment.tier = tier;
    const pointsExpiry = sanitizePointsExpiry(value.pointsExpiry);
    if (pointsExpiry !== undefined) enrichment.pointsExpiry = pointsExpiry;
    if (page !== undefined) enrichment.page = page;
    if (typeof value.done === 'boolean') enrichment.done = value.done;
    return enrichment;
  } catch {
    return null;
  }
}

export interface ApplyAirIndiaSyncOptions {
  preserveSyncTimestamp?: boolean;
  expectedLastSyncedAt?: string;
  observedAt?: string;
}

export function applyAirIndiaSync(
  state: PersistedWalletState,
  memberKey: string,
  summary: Pick<AirIndiaSummary, 'balance' | 'tier' | 'pointsExpiry'> & {
    memberId?: string;
  },
  accountId?: string,
  syncedAt = new Date().toISOString(),
  options?: ApplyAirIndiaSyncOptions,
): { state: PersistedWalletState; account: RewardAccount } | null {
  const linked = state.personalAccounts.find(
    (entry) =>
      entry.providerId === 'air-india' && entry.syncMemberKey === memberKey,
  );
  if (accountId && linked?.id !== accountId) return null;
  if (
    !linked &&
    state.personalAccounts.some(
      (entry) => entry.providerId === 'air-india' && entry.source === 'synced',
    )
  )
    return null;
  if (linked && linked.source !== 'synced') return null;

  if (options?.preserveSyncTimestamp) {
    const expected = Date.parse(options.expectedLastSyncedAt ?? '');
    if (
      !linked ||
      !Number.isFinite(expected) ||
      Date.parse(linked.lastSyncedAt ?? '') !== expected ||
      linked.balance !== summary.balance
    )
      return null;
    const account: RewardAccount = {
      ...linked,
      pointsExpiry:
        sanitizePointsExpiry(summary.pointsExpiry) ?? linked.pointsExpiry,
      membershipTier: summary.tier ?? linked.membershipTier,
    };
    return {
      account,
      state: {
        ...state,
        personalAccounts: state.personalAccounts.map((entry) =>
          entry.id === account.id ? account : entry,
        ),
      },
    };
  }

  const prevHistory = linked?.history ?? [];
  const validSyncedAt = isValidIsoTimestamp(syncedAt)
    ? syncedAt
    : new Date().toISOString();
  const history = [
    ...prevHistory.slice(-(MAX_BALANCE_HISTORY_ENTRIES - 1)),
    summary.balance,
  ];
  const lastSyncedAt = validSyncedAt;
  const updatedAt = validSyncedAt;
  const historyEntries = appendBalanceHistoryEntry(
    linked?.historyEntries,
    summary.balance,
    validSyncedAt,
    { alwaysAppend: true },
  );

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
    pointsExpiry:
      sanitizePointsExpiry(summary.pointsExpiry) ?? linked?.pointsExpiry,
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced from Air India',
    updatedAt,
    lastSyncedAt,
    syncMemberKey: memberKey,
    membershipId:
      typeof summary.memberId === 'string' &&
      /^\d{9}$/.test(summary.memberId.trim())
        ? summary.memberId.trim()
        : linked?.membershipId,
    membershipTier: summary.tier ?? linked?.membershipTier,
    history,
    historyEntries,
  };
  return {
    account,
    state: {
      ...state,
      personalAccounts: linked
        ? state.personalAccounts.map((entry) =>
            entry.id === linked.id ? account : entry,
          )
        : [account, ...state.personalAccounts],
    },
  };
}
