import type {
  PersistedWalletState,
  PointsExpiryMonthYear,
  RewardAccount,
} from '../../types/wallet';
import {
  formatIsoCalendarDate,
  isValidIsoTimestamp,
  parseCalendarDate,
  sanitizePointsExpiry,
} from '../../utils/dates';
import {
  appendBalanceHistoryEntry,
  MAX_BALANCE_HISTORY_ENTRIES,
} from '../../utils/format';

const MAX_BALANCE = 50_000_000;
const MEMBER_ID_RE = /^\d{9,11}$/;
const MEMBER_KEY_RE = /^[a-f0-9]{64}$/;

export type QatarTier = 'Burgundy' | 'Silver' | 'Gold' | 'Platinum';

export interface QatarSummary {
  memberId: string;
  balance: number;
  tier?: QatarTier;
  pointsExpiry?: PointsExpiryMonthYear;
  expiryDate?: string;
}

export type QatarBalanceIdentity = Pick<QatarSummary, 'memberId' | 'tier'>;

export function readQatarBalanceIdentity(
  data: string,
): QatarBalanceIdentity | null {
  if (data.length > 512) return null;
  try {
    const value = JSON.parse(data);
    if (
      value?.type !== 'qatar-balance-identity' ||
      typeof value.memberId !== 'string' ||
      !MEMBER_ID_RE.test(value.memberId)
    )
      return null;
    return { memberId: value.memberId, tier: normalizeQatarTier(value.tier) };
  } catch {
    return null;
  }
}

const QATAR_TIERS: Record<string, QatarTier> = {
  burgundy: 'Burgundy',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
};

export function normalizeQatarTier(raw: unknown): QatarTier | undefined {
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

  if (normalized.startsWith('privilege club ')) {
    normalized = normalized.slice('privilege club '.length).trim();
  }
  if (normalized.startsWith('qatar ')) {
    normalized = normalized.slice('qatar '.length).trim();
  }

  return QATAR_TIERS[normalized];
}

export function readQatarSummary(data: string): QatarSummary | null {
  if (data.length > 512) return null;
  try {
    const value = JSON.parse(data);
    if (
      value?.type !== 'qatar-summary' ||
      typeof value.memberId !== 'string' ||
      !MEMBER_ID_RE.test(value.memberId) ||
      !Number.isSafeInteger(value.balance) ||
      value.balance < 0 ||
      value.balance > MAX_BALANCE
    ) {
      return null;
    }

    const summary: QatarSummary = {
      memberId: value.memberId,
      balance: value.balance,
    };

    const tier = normalizeQatarTier(value.tier);
    if (tier) summary.tier = tier;

    const pointsExpiry = sanitizePointsExpiry(value.pointsExpiry);
    if (pointsExpiry) summary.pointsExpiry = pointsExpiry;
    const validUntil =
      typeof value.validUntil === 'string'
        ? /^(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})$/i.exec(
            value.validUntil,
          )
        : null;
    if (validUntil?.[2]) {
      const month =
        [
          'jan',
          'feb',
          'mar',
          'apr',
          'may',
          'jun',
          'jul',
          'aug',
          'sep',
          'oct',
          'nov',
          'dec',
        ].indexOf(validUntil[2].slice(0, 3).toLowerCase()) + 1;
      const date = parseCalendarDate(
        `${validUntil[1]}/${month}/${validUntil[3]}`,
      );
      if (date) summary.expiryDate = formatIsoCalendarDate(date);
    }
    return summary;
  } catch {
    return null;
  }
}

export interface ApplyQatarSyncOptions {
  preserveSyncTimestamp?: boolean;
}

export function applyQatarSync(
  state: PersistedWalletState,
  memberKey: string,
  summary: Pick<
    QatarSummary,
    'balance' | 'tier' | 'pointsExpiry' | 'expiryDate'
  > & { memberId?: string },
  accountId?: string,
  syncedAt = new Date().toISOString(),
  options?: ApplyQatarSyncOptions,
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
      entry.providerId === 'qatar-airways' && entry.syncMemberKey === memberKey,
  );
  if (accountId && linked?.id !== accountId) return null;
  if (
    !linked &&
    state.personalAccounts.some(
      (entry) =>
        entry.providerId === 'qatar-airways' && entry.source === 'synced',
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

  const normalizedTier = normalizeQatarTier(summary.tier);
  const membershipId =
    typeof summary.memberId === 'string' &&
    MEMBER_ID_RE.test(summary.memberId.trim())
      ? summary.memberId.trim()
      : linked?.membershipId;
  const exactExpiry = summary.expiryDate
    ? parseCalendarDate(summary.expiryDate)
    : null;
  const pointsExpiry = sanitizePointsExpiry(summary.pointsExpiry);
  const expiryDate = exactExpiry
    ? formatIsoCalendarDate(exactExpiry)
    : pointsExpiry
      ? null
      : (linked?.expiryDate ?? null);

  const account: RewardAccount = {
    ...linked,
    id: linked?.id ?? `qatar-airways-${memberKey}`,
    programName: 'Qatar Privilege Club',
    providerId: 'qatar-airways',
    category: 'airline',
    balance: summary.balance,
    unit: 'Avios',
    expiryDate,
    expiryConfirmed: Boolean(expiryDate),
    pointsExpiry: expiryDate
      ? undefined
      : (pointsExpiry ?? linked?.pointsExpiry),
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced from Qatar Airways',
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
