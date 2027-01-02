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
const MEMBER_ID_RE = /^\d{10}$/;
const MEMBER_KEY_RE = /^[a-f0-9]{64}$/;

export type KrisFlyerTier =
  | 'KrisFlyer'
  | 'Elite Silver'
  | 'Elite Gold'
  | 'PPS Club'
  | 'Solitaire PPS Club';

export interface KrisFlyerSummary {
  memberId: string;
  balance: number;
  tier?: KrisFlyerTier;
  pointsExpiry?: PointsExpiryMonthYear;
}

const KRISFLYER_TIERS: Record<string, KrisFlyerTier> = {
  krisflyer: 'KrisFlyer',
  'elite silver': 'Elite Silver',
  'elite gold': 'Elite Gold',
  'pps club': 'PPS Club',
  'solitaire pps club': 'Solitaire PPS Club',
};

export function normalizeKrisFlyerTier(
  raw: unknown,
): KrisFlyerTier | undefined {
  if (typeof raw !== 'string') return undefined;
  let normalized = raw.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!normalized) return undefined;

  let stripped = true;
  while (stripped) {
    stripped = false;
    const withoutSuffix = normalized.replace(/\s+(?:member|status|tier)$/, '');
    if (withoutSuffix !== normalized) {
      normalized = withoutSuffix;
      stripped = true;
    }
  }

  if (normalized.startsWith('krisflyer ')) {
    normalized = normalized.slice('krisflyer '.length).trim();
  }

  return KRISFLYER_TIERS[normalized];
}

export function readKrisFlyerSummary(data: string): KrisFlyerSummary | null {
  if (data.length > 512) return null;
  try {
    const value = JSON.parse(data);
    if (
      value?.type !== 'krisflyer-summary' ||
      typeof value.memberId !== 'string' ||
      !MEMBER_ID_RE.test(value.memberId) ||
      !Number.isSafeInteger(value.balance) ||
      value.balance < 0 ||
      value.balance > MAX_BALANCE
    ) {
      return null;
    }

    const summary: KrisFlyerSummary = {
      memberId: value.memberId,
      balance: value.balance,
    };

    const tier = normalizeKrisFlyerTier(value.tier);
    if (tier) summary.tier = tier;

    const pointsExpiry = sanitizePointsExpiry(value.pointsExpiry);
    if (pointsExpiry) summary.pointsExpiry = pointsExpiry;

    return summary;
  } catch {
    return null;
  }
}

export interface ApplyKrisFlyerSyncOptions {
  preserveSyncTimestamp?: boolean;
}

export function applyKrisFlyerSync(
  state: PersistedWalletState,
  memberKey: string,
  summary: Pick<KrisFlyerSummary, 'balance' | 'tier' | 'pointsExpiry'> & {
    memberId?: string;
  },
  accountId?: string,
  syncedAt = new Date().toISOString(),
  options?: ApplyKrisFlyerSyncOptions,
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
      entry.providerId === 'singapore-airlines' &&
      entry.syncMemberKey === memberKey,
  );
  if (accountId && linked?.id !== accountId) return null;
  if (
    !linked &&
    state.personalAccounts.some(
      (entry) =>
        entry.providerId === 'singapore-airlines' && entry.source === 'synced',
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

  const normalizedTier = normalizeKrisFlyerTier(summary.tier);
  const membershipId =
    typeof summary.memberId === 'string' &&
    MEMBER_ID_RE.test(summary.memberId.trim())
      ? summary.memberId.trim()
      : linked?.membershipId;

  const account: RewardAccount = {
    ...linked,
    id: linked?.id ?? `singapore-airlines-${memberKey}`,
    programName: 'Singapore KrisFlyer',
    providerId: 'singapore-airlines',
    category: 'airline',
    balance: summary.balance,
    unit: 'miles',
    expiryDate: null,
    expiryConfirmed: false,
    pointsExpiry:
      sanitizePointsExpiry(summary.pointsExpiry) ?? linked?.pointsExpiry,
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced from Singapore KrisFlyer',
    updatedAt,
    lastSyncedAt,
    syncMemberKey: memberKey,
    membershipId,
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
