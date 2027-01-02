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

export type IndiGoTier = 'Blu 3' | 'Blu 2' | 'Blu 1';

export interface IndiGoSummary {
  memberId: string;
  balance: number;
  tier?: IndiGoTier;
  pointsExpiry?: PointsExpiryMonthYear;
}

export function normalizeIndiGoTier(raw: unknown): IndiGoTier | undefined {
  if (typeof raw !== 'string') return undefined;
  const normalized = raw.replace(/\s+/g, ' ').trim().toLowerCase();
  if (normalized === 'blu 3' || normalized === 'blu3') return 'Blu 3';
  if (normalized === 'blu 2' || normalized === 'blu2') return 'Blu 2';
  if (normalized === 'blu 1' || normalized === 'blu1') return 'Blu 1';
  return undefined;
}

export function readIndiGoSummary(data: string): IndiGoSummary | null {
  if (data.length > 512) return null;
  try {
    const value = JSON.parse(data);
    if (
      value?.type !== 'indigo-summary' ||
      typeof value.memberId !== 'string' ||
      !MEMBER_ID_RE.test(value.memberId) ||
      !Number.isSafeInteger(value.balance) ||
      value.balance < 0 ||
      value.balance > MAX_BALANCE
    ) {
      return null;
    }

    const summary: IndiGoSummary = {
      memberId: value.memberId,
      balance: value.balance,
    };

    const tier = normalizeIndiGoTier(value.tier);
    if (tier) summary.tier = tier;

    const pointsExpiry = sanitizePointsExpiry(value.pointsExpiry);
    if (pointsExpiry) summary.pointsExpiry = pointsExpiry;

    return summary;
  } catch {
    return null;
  }
}

export interface ApplyIndiGoSyncOptions {
  preserveSyncTimestamp?: boolean;
}

export function applyIndiGoSync(
  state: PersistedWalletState,
  memberKey: string,
  summary: Pick<IndiGoSummary, 'balance' | 'tier' | 'pointsExpiry'> & {
    memberId?: string;
  },
  accountId?: string,
  syncedAt = new Date().toISOString(),
  options?: ApplyIndiGoSyncOptions,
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
      entry.providerId === 'indigo' && entry.syncMemberKey === memberKey,
  );
  if (accountId && linked?.id !== accountId) return null;
  if (
    !linked &&
    state.personalAccounts.some(
      (entry) => entry.providerId === 'indigo' && entry.source === 'synced',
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

  const normalizedTier = normalizeIndiGoTier(summary.tier);

  const account: RewardAccount = {
    ...linked,
    id: linked?.id ?? `indigo-${memberKey}`,
    programName: 'IndiGo BluChip',
    providerId: 'indigo',
    category: 'airline',
    balance: summary.balance,
    unit: 'BluChips',
    expiryDate: null,
    expiryConfirmed: false,
    pointsExpiry:
      sanitizePointsExpiry(summary.pointsExpiry) ?? linked?.pointsExpiry,
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced from IndiGo',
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
