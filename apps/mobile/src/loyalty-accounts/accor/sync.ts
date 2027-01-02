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
const MEMBER_ID_RE = /^[A-Z0-9]{10,16}$/;
const MEMBER_KEY_RE = /^[a-f0-9]{64}$/;

export type AccorTier =
  'Classic' | 'Silver' | 'Gold' | 'Platinum' | 'Diamond' | 'Limitless';

export interface AccorSummary {
  memberId: string;
  balance: number;
  tier?: AccorTier;
  pointsExpiry?: PointsExpiryMonthYear;
}

export function normalizeAccorTier(raw: unknown): AccorTier | undefined {
  if (typeof raw !== 'string') return undefined;
  const normalized = raw
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^all\s+/, '')
    .replace(/\s+(?:member|status|tier)$/, '');
  if (normalized === 'classic') return 'Classic';
  if (normalized === 'silver') return 'Silver';
  if (normalized === 'gold') return 'Gold';
  if (normalized === 'platinum') return 'Platinum';
  if (normalized === 'diamond') return 'Diamond';
  if (normalized === 'limitless') return 'Limitless';
  return undefined;
}

export interface AccorEnrichment {
  page?: 'loyalty';
  memberId?: string;
  balance?: number;
  tier?: AccorTier;
  pointsExpiry?: PointsExpiryMonthYear;
  done?: boolean;
}

export function readAccorEnrichment(data: string): AccorEnrichment | null {
  if (data.length > 512) return null;
  try {
    const value = JSON.parse(data);
    if (value?.type !== 'accor-enrichment') return null;
    const enrichment: AccorEnrichment = {};
    if (value.page === 'loyalty') enrichment.page = 'loyalty';
    if (value.memberId !== undefined) {
      if (
        typeof value.memberId !== 'string' ||
        !MEMBER_ID_RE.test(value.memberId)
      )
        return null;
      enrichment.memberId = value.memberId;
    }
    if (value.balance !== undefined) {
      if (
        !Number.isSafeInteger(value.balance) ||
        value.balance < 0 ||
        value.balance > MAX_BALANCE
      ) {
        return null;
      }
      enrichment.balance = value.balance;
    }
    const tier = normalizeAccorTier(value.tier);
    if (tier) enrichment.tier = tier;
    const pointsExpiry = sanitizePointsExpiry(value.pointsExpiry);
    if (pointsExpiry) enrichment.pointsExpiry = pointsExpiry;
    if (typeof value.done === 'boolean') enrichment.done = value.done;
    return enrichment;
  } catch {
    return null;
  }
}

export function readAccorSummary(data: string): AccorSummary | null {
  if (data.length > 512) return null;
  try {
    const value = JSON.parse(data);
    if (
      value?.type !== 'accor-summary' ||
      typeof value.memberId !== 'string' ||
      !MEMBER_ID_RE.test(value.memberId) ||
      !Number.isSafeInteger(value.balance) ||
      value.balance < 0 ||
      value.balance > MAX_BALANCE
    ) {
      return null;
    }

    const summary: AccorSummary = {
      memberId: value.memberId,
      balance: value.balance,
    };

    const tier = normalizeAccorTier(value.tier);
    if (tier) summary.tier = tier;

    const pointsExpiry = sanitizePointsExpiry(value.pointsExpiry);
    if (pointsExpiry) summary.pointsExpiry = pointsExpiry;

    return summary;
  } catch {
    return null;
  }
}

export interface ApplyAccorSyncOptions {
  preserveSyncTimestamp?: boolean;
  observedAt?: string;
  expectedLastSyncedAt?: string;
}

export function applyAccorSync(
  state: PersistedWalletState,
  memberKey: string,
  summary: Pick<AccorSummary, 'balance' | 'tier' | 'pointsExpiry'> & {
    memberId?: string;
  },
  accountId?: string,
  syncedAt = new Date().toISOString(),
  options?: ApplyAccorSyncOptions,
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
      entry.providerId === 'accor' && entry.syncMemberKey === memberKey,
  );
  if (accountId && linked?.id !== accountId) return null;
  if (
    !linked &&
    state.personalAccounts.some(
      (entry) => entry.providerId === 'accor' && entry.source === 'synced',
    )
  ) {
    return null;
  }
  if (linked && linked.source !== 'synced') return null;
  if (
    options?.preserveSyncTimestamp &&
    (!linked ||
      linked.balance !== summary.balance ||
      (options.expectedLastSyncedAt !== undefined &&
        Date.parse(linked.lastSyncedAt ?? '') !==
          Date.parse(options.expectedLastSyncedAt)))
  )
    return null;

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

  const normalizedTier = normalizeAccorTier(summary.tier);

  const account: RewardAccount = {
    ...linked,
    id: linked?.id ?? `accor-${memberKey}`,
    programName: 'ALL - Accor Live Limitless',
    providerId: 'accor',
    category: 'hotel',
    balance: summary.balance,
    unit: 'points',
    expiryDate: null,
    expiryConfirmed: false,
    pointsExpiry:
      sanitizePointsExpiry(summary.pointsExpiry) ?? linked?.pointsExpiry,
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced from ALL Accor',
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
