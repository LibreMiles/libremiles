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

const MAX_BALANCE = 50_000_000;
const MEMBER_ID_RE = /^\d{9}$/;
const MEMBER_KEY_RE = /^[a-f0-9]{64}$/;

export type MarriottTier =
  | 'Member'
  | 'Silver Elite'
  | 'Gold Elite'
  | 'Platinum Elite'
  | 'Titanium Elite'
  | 'Ambassador Elite';

export interface MarriottSummary {
  memberId: string;
  balance: number;
  tier?: MarriottTier;
  pointsExpiry?: PointsExpiryMonthYear;
}

const MARRIOTT_TIERS: Record<string, MarriottTier> = {
  member: 'Member',
  silver: 'Silver Elite',
  'silver elite': 'Silver Elite',
  gold: 'Gold Elite',
  'gold elite': 'Gold Elite',
  platinum: 'Platinum Elite',
  'platinum elite': 'Platinum Elite',
  titanium: 'Titanium Elite',
  'titanium elite': 'Titanium Elite',
  ambassador: 'Ambassador Elite',
  'ambassador elite': 'Ambassador Elite',
};

export function normalizeMarriottTier(raw: unknown): MarriottTier | undefined {
  if (typeof raw !== 'string') return undefined;
  let normalized = raw.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!normalized) return undefined;

  let stripped = true;
  while (stripped) {
    stripped = false;
    const withoutPrefix = normalized.replace(
      /^(?:marriott bonvoy|lifetime)\s+/,
      '',
    );
    if (withoutPrefix !== normalized) {
      normalized = withoutPrefix;
      stripped = true;
    }
  }

  normalized = normalized.replace(/\s+(?:member|status|tier)$/, '');
  return MARRIOTT_TIERS[normalized];
}

export function readMarriottSummary(data: string): MarriottSummary | null {
  if (data.length > 512) return null;
  try {
    const value = JSON.parse(data);
    if (
      value?.type !== 'marriott-summary' ||
      typeof value.memberId !== 'string' ||
      !MEMBER_ID_RE.test(value.memberId) ||
      !Number.isSafeInteger(value.balance) ||
      value.balance < 0 ||
      value.balance > MAX_BALANCE
    ) {
      return null;
    }

    const summary: MarriottSummary = {
      memberId: value.memberId,
      balance: value.balance,
    };

    const tier = normalizeMarriottTier(value.tier);
    if (tier) summary.tier = tier;

    const pointsExpiry = sanitizePointsExpiry(value.pointsExpiry);
    if (pointsExpiry) summary.pointsExpiry = pointsExpiry;

    return summary;
  } catch {
    return null;
  }
}

export interface ApplyMarriottSyncOptions {
  preserveSyncTimestamp?: boolean;
}

export function applyMarriottSync(
  state: PersistedWalletState,
  memberKey: string,
  summary: Pick<MarriottSummary, 'balance' | 'tier' | 'pointsExpiry'> & {
    memberId?: string;
  },
  accountId?: string,
  syncedAt = new Date().toISOString(),
  options?: ApplyMarriottSyncOptions,
): { state: PersistedWalletState; account: RewardAccount } | null {
  if (!MEMBER_KEY_RE.test(memberKey)) return null;
  if (
    !Number.isSafeInteger(summary.balance) ||
    summary.balance < 0 ||
    summary.balance > MAX_BALANCE
  ) {
    return null;
  }

  const linked = state.personalAccounts.find(
    (entry) =>
      entry.providerId === 'marriott' && entry.syncMemberKey === memberKey,
  );
  if (accountId && linked?.id !== accountId) return null;
  if (
    !linked &&
    state.personalAccounts.some(
      (entry) => entry.providerId === 'marriott' && entry.source === 'synced',
    )
  ) {
    return null;
  }
  if (linked && linked.source !== 'synced') return null;

  const prevHistory =
    linked?.history && linked.history.length > 0 ? linked.history : undefined;
  const validSyncedAt = isValidIsoTimestamp(syncedAt)
    ? syncedAt
    : new Date().toISOString();
  const preserveSyncTimestamp = Boolean(
    options?.preserveSyncTimestamp && linked,
  );
  const history = prevHistory
    ? preserveSyncTimestamp &&
      prevHistory[prevHistory.length - 1] === summary.balance
      ? prevHistory
      : [
          ...prevHistory.slice(-(MAX_BALANCE_HISTORY_ENTRIES - 1)),
          summary.balance,
        ]
    : [summary.balance];
  const lastSyncedAt = preserveSyncTimestamp
    ? (linked?.lastSyncedAt ??
      (isValidIsoTimestamp(linked?.updatedAt) ? linked.updatedAt : undefined))
    : validSyncedAt;
  const updatedAt = preserveSyncTimestamp
    ? (linked?.updatedAt ?? validSyncedAt)
    : validSyncedAt;
  const historyEntries = appendBalanceHistoryEntry(
    linked?.historyEntries,
    summary.balance,
    lastSyncedAt ?? updatedAt,
    { alwaysAppend: !preserveSyncTimestamp },
  );

  const normalizedTier = normalizeMarriottTier(summary.tier);

  const account: RewardAccount = {
    ...linked,
    id: linked?.id ?? `marriott-${memberKey}`,
    programName: 'Marriott Bonvoy',
    providerId: 'marriott',
    category: 'hotel',
    balance: summary.balance,
    unit: 'points',
    expiryDate: null,
    expiryConfirmed: false,
    pointsExpiry:
      sanitizePointsExpiry(summary.pointsExpiry) ?? linked?.pointsExpiry,
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced from Marriott Bonvoy',
    updatedAt,
    lastSyncedAt,
    syncMemberKey: memberKey,
    membershipId:
      typeof summary.memberId === 'string' &&
      MEMBER_ID_RE.test(summary.memberId.trim())
        ? summary.memberId.trim()
        : linked?.membershipId,
    membershipTier: normalizedTier ?? linked?.membershipTier,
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
