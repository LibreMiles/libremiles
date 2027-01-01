import { CLOUD_COPY_VIEW_ONLY_STATUS } from '../utils/walletMessages';
import {
  AccountCategory,
  AppSettings,
  BalanceHistoryEntry,
  ExpiryBatch,
  PersistedWalletState,
  PointsExpiryMonthYear,
  ProviderId,
  RewardAccount,
  ThemePreference,
} from '../types/wallet';
import { parseSyncTimestamp } from '../utils/dates';
import { historyEntryTimestamp, MAX_BALANCE_HISTORY_ENTRIES, sortHistoryEntries } from '../utils/format';

function normalizeObservedAt(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (parseSyncTimestamp(trimmed)?.kind === 'timestamp') return trimmed;
  const epochMs = Date.parse(trimmed);
  return Number.isFinite(epochMs) ? new Date(epochMs).toISOString() : null;
}

export const OBSERVATION_FUTURE_SKEW_MS = 10 * 60 * 1000;

const OBSERVED_AT_RE =
  /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}:?[0-9]{2})$/;

export type BalanceOrigin = 'partner' | 'manual';
export type ObservationReason = 'newer' | 'older_or_equal' | 'tombstone' | 'manual_ambiguous';

export interface PartnerBalanceAccount {
  balance: number;
  balanceOrigin: BalanceOrigin;
  source: 'manual' | 'synced' | 'demo';
  tombstoneAt: string | null;
  lastPartnerSyncAt: string | null;
  accountName: string;
  tier: string | null;
  history: BalanceHistoryEntry[];
}

export interface PartnerBalanceObservation {
  balance: number;
  observedAt: string;
}

export type PartnerObservationResult =
  | { ok: false; error: 'invalid' | 'future' }
  | {
      ok: true;
      applied: boolean;
      idempotent: boolean;
      reason: ObservationReason;
      observedAt: string;
      account: PartnerBalanceAccount;
    };

export function uuidFromSha256Hex(hex: string): string {
  const normalized = hex.trim().toLowerCase();
  if (!/^[0-9a-f]{32,64}$/.test(normalized)) {
    throw new Error('wallet remote id hash is invalid');
  }
  const chars = normalized.slice(0, 32).split('');
  chars[12] = '8';
  chars[16] = ((Number.parseInt(chars[16]!, 16) & 0x3) | 0x8).toString(16);
  const compact = chars.join('');
  return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
}

function utcBalanceDate(observedAt: string): string {
  return new Date(observedAt).toISOString().slice(0, 10);
}

function unchanged(account: PartnerBalanceAccount): PartnerBalanceAccount {
  return {
    ...account,
    history: account.history.map((entry) => ({ ...entry })),
  };
}

/**
 * Resolves one partner balance observation the same way as wallet_write_account.
 * Observed time wins over upload order. The expected revision is not an input.
 */
export function resolvePartnerBalanceObservation(
  current: PartnerBalanceAccount,
  observation: PartnerBalanceObservation,
  nowMs: number
): PartnerObservationResult {
  const observedAt = observation.observedAt.trim();
  if (!OBSERVED_AT_RE.test(observedAt)) {
    return { ok: false, error: 'invalid' };
  }
  const observedMs = Date.parse(observedAt);
  if (!Number.isFinite(observedMs)) {
    return { ok: false, error: 'invalid' };
  }
  if (!Number.isSafeInteger(observation.balance) || observation.balance < 0 || observation.balance > 9_999_999_999) {
    return { ok: false, error: 'invalid' };
  }
  if (observedMs > nowMs + OBSERVATION_FUTURE_SKEW_MS) {
    return { ok: false, error: 'future' };
  }

  const keep = unchanged(current);
  if (current.tombstoneAt) {
    return { ok: true, applied: false, idempotent: true, reason: 'tombstone', observedAt, account: keep };
  }
  if (current.balanceOrigin !== 'partner' || current.source !== 'synced') {
    return { ok: true, applied: false, idempotent: true, reason: 'manual_ambiguous', observedAt, account: keep };
  }
  const storedMs = current.lastPartnerSyncAt ? Date.parse(current.lastPartnerSyncAt) : null;
  if (storedMs !== null && Number.isFinite(storedMs) && observedMs <= storedMs) {
    return { ok: true, applied: false, idempotent: true, reason: 'older_or_equal', observedAt, account: keep };
  }

  const history = current.history.map((entry) => ({ ...entry }));
  history.push({ balance: observation.balance, date: utcBalanceDate(observedAt) });
  return {
    ok: true,
    applied: true,
    idempotent: false,
    reason: 'newer',
    observedAt,
    account: {
      ...keep,
      balance: observation.balance,
      balanceOrigin: 'partner',
      lastPartnerSyncAt: observedAt,
      history,
    },
  };
}

export function mapPartnerObservationArgs(
  remoteAccountId: string,
  balance: number,
  observedAt: string
): {
  p_expected_revision: number;
  p_account: {
    id: string;
    partner_balance_observation: true;
    balance: number;
    observed_at: string;
  };
  p_expiries: [];
  p_balance_history: [];
} {
  return {
    p_expected_revision: 0,
    p_account: {
      id: remoteAccountId,
      partner_balance_observation: true,
      balance,
      observed_at: observedAt,
    },
    p_expiries: [],
    p_balance_history: [],
  };
}

export function mapInitialAccountArgs(
  account: RewardAccount,
  remoteAccountId: string
): {
  p_expected_revision: number;
  p_account: Record<string, unknown>;
  p_expiries: Record<string, unknown>[];
  p_balance_history: Record<string, unknown>[];
} {
  const remoteHex = remoteAccountId.replace(/-/g, '');
  const expiryId = (ordinal: number) => uuidFromSha256Hex(`${remoteHex.slice(0, 28)}${ordinal.toString(16).padStart(4, '0')}`);
  const expiries: Record<string, unknown>[] = [];
  if (account.batches) {
    account.batches.forEach((batch, index) => {
      expiries.push({
        id: expiryId(index + 1),
        amount: batch.amount,
        unit: batch.unit,
        expires_on: batch.date,
        confirmed: batch.confirmed,
      });
    });
  } else if (account.pointsExpiry) {
    expiries.push({
      id: expiryId(1),
      amount: account.pointsExpiry.amount,
      unit: account.unit,
      expiry_month: account.pointsExpiry.month,
      expiry_year: account.pointsExpiry.year,
      confirmed: account.expiryConfirmed,
    });
  } else if (account.expiryDate) {
    expiries.push({
      id: expiryId(1),
      amount: account.balance,
      unit: account.unit,
      expires_on: account.expiryDate,
      confirmed: account.expiryConfirmed,
    });
  }

  return {
    p_expected_revision: 0,
    p_account: {
      id: remoteAccountId,
      account_name: account.programName,
      provider: account.providerId,
      category: account.category,
      unit: account.unit,
      balance: account.balance,
      tier: account.membershipTier ?? null,
      source: account.source,
      last_partner_sync_at: account.lastSyncedAt ?? null,
    },
    p_expiries: expiries,
    p_balance_history: (account.historyEntries ?? []).map((entry) => ({
      balance: entry.balance,
      balance_date: entry.date,
      observed_at: entry.syncedAt ?? null,
    })),
  };
}

export function reconcileLocalPartnerAccount(
  before: RewardAccount | undefined,
  after: RewardAccount,
  remote: {
    applied: boolean;
    reason: ObservationReason;
    balance: number;
    lastPartnerSyncAt: string | null;
  }
): RewardAccount {
  if (remote.applied) {
    return after.lastSyncedAt === remote.lastPartnerSyncAt ? after : { ...after, lastSyncedAt: remote.lastPartnerSyncAt ?? after.lastSyncedAt };
  }
  const balance = remote.balance;
  const lastSyncedAt = remote.lastPartnerSyncAt ?? before?.lastSyncedAt;
  return {
    ...after,
    balance,
    lastSyncedAt,
    history: before?.history ?? after.history,
    historyEntries: before?.historyEntries ?? after.historyEntries,
  };
}

export interface CloudProfileRow {
  ownerId: string;
  theme: ThemePreference;
  expiryReminders: boolean;
  syncIssues: boolean;
  monthlySummary: boolean;
  revision: number;
  updatedAt: string | null;
}

export interface CloudAccountRow extends PartnerBalanceAccount {
  id: string;
  ownerId: string;
  provider: ProviderId;
  category: AccountCategory;
  unit: string;
  revision: number;
  updatedAt: string | null;
  membershipEnrolled?: boolean;
}

export interface CloudExpiryRow {
  id: string;
  ownerId: string;
  accountId: string;
  amount: number;
  unit: string;
  expiresOn: string | null;
  expiryMonth: number | null;
  expiryYear: number | null;
  confirmed: boolean;
  revision: number;
  tombstoneAt: string | null;
  updatedAt: string | null;
}

export interface CloudBalanceHistoryRow {
  id: string;
  ownerId: string;
  accountId: string;
  balance: number;
  balanceDate: string;
  ordinal: number;
  revision: number;
  tombstoneAt: string | null;
  updatedAt: string | null;
  observedAt: string | null;
}

export interface CloudSnapshot {
  ownerId: string;
  profile: CloudProfileRow | null;
  accounts: CloudAccountRow[];
  expiries: CloudExpiryRow[];
  balanceHistory: CloudBalanceHistoryRow[];
}

const VALID_PROVIDERS = new Set<ProviderId>([
  'air-india',
  'indigo',
  'marriott',
  'singapore-airlines',
  'qatar-airways',
  'virgin-atlantic',
  'british-airways',
  'cathay-pacific',
  'united',
  'flying-blue',
  'aeroplan',
  'etihad',
  'turkish-airlines',
  'vietnam-airlines',
  'ihg',
  'hilton',
  'itc',
  'wyndham',
  'radisson',
  'accor',
  'emirates',
  'custom',
]);
const VALID_CATEGORIES = new Set<AccountCategory>(['airline', 'hotel', 'card', 'other']);
const VALID_THEMES = new Set<ThemePreference>(['light', 'dark', 'system']);

function asObj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asRevision(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : null;
}

export function parseCloudSnapshot(
  data: unknown,
  ownerId: string
): { ok: true; snapshot: CloudSnapshot } | { ok: false; error: string } {
  const root = asObj(data);
  if (!root) return { ok: false, error: 'Wallet restore reply was incomplete.' };
  if (root.owner_id !== ownerId) return { ok: false, error: 'wallet owner mismatch' };

  let profile: CloudProfileRow | null = null;
  if (root.profile !== null && root.profile !== undefined) {
    const p = asObj(root.profile);
    const rev = p ? asRevision(p.revision) : null;
    if (!p || rev === null || p.owner_id !== ownerId || !VALID_THEMES.has(p.theme as ThemePreference)) {
      return { ok: false, error: 'Wallet profile restore reply was incomplete.' };
    }
    profile = {
      ownerId,
      theme: p.theme as ThemePreference,
      expiryReminders: p.expiry_reminders !== false,
      syncIssues: p.sync_issues !== false,
      monthlySummary: p.monthly_summary === true,
      revision: rev,
      updatedAt: typeof p.updated_at === 'string' ? p.updated_at : null,
    };
  }

  const rawAccounts = Array.isArray(root.accounts) ? root.accounts : null;
  if (!rawAccounts) return { ok: false, error: 'Wallet restore reply was incomplete.' };
  const accounts: CloudAccountRow[] = [];
  for (const row of rawAccounts) {
    const a = asObj(row);
    const balance = a ? asFiniteNumber(a.balance) : null;
    const rev = a && a.revision !== undefined ? asRevision(a.revision) : 1;
    if (!a || typeof a.id !== 'string' || balance === null || rev === null) {
      return { ok: false, error: 'Wallet restore reply was incomplete.' };
    }
    const provider: ProviderId = VALID_PROVIDERS.has(a.provider as ProviderId)
      ? (a.provider as ProviderId)
      : 'custom';
    const category: AccountCategory = VALID_CATEGORIES.has(a.category as AccountCategory)
      ? (a.category as AccountCategory)
      : 'other';
    const origin: BalanceOrigin = a.balance_origin === 'partner' ? 'partner' : 'manual';
    const source = a.source === 'synced' || a.source === 'demo' ? a.source : 'manual';
    accounts.push({
      id: a.id,
      ownerId: typeof a.owner_id === 'string' ? a.owner_id : ownerId,
      accountName: typeof a.account_name === 'string' ? a.account_name : '',
      provider,
      category,
      unit: typeof a.unit === 'string' && a.unit.trim() ? a.unit : 'Points',
      balance,
      tier: typeof a.tier === 'string' ? a.tier : null,
      source,
      balanceOrigin: origin,
      lastPartnerSyncAt: typeof a.last_partner_sync_at === 'string' ? a.last_partner_sync_at : null,
      tombstoneAt: typeof a.tombstone_at === 'string' ? a.tombstone_at : null,
      revision: rev,
      updatedAt: typeof a.updated_at === 'string' ? a.updated_at : null,
      membershipEnrolled: a.membership_enrolled === true,
      history: [],
    });
  }

  const rawExpiries = Array.isArray(root.expiries) ? root.expiries : [];
  const expiries: CloudExpiryRow[] = [];
  for (const row of rawExpiries) {
    const e = asObj(row);
    const amount = e ? asFiniteNumber(e.amount) : null;
    const rev = e && e.revision !== undefined ? asRevision(e.revision) : 1;
    if (!e || typeof e.id !== 'string' || typeof e.account_id !== 'string' || amount === null || rev === null) {
      return { ok: false, error: 'Wallet expiry restore reply was incomplete.' };
    }
    expiries.push({
      id: e.id,
      ownerId: typeof e.owner_id === 'string' ? e.owner_id : ownerId,
      accountId: e.account_id,
      amount,
      unit: typeof e.unit === 'string' ? e.unit : 'Points',
      expiresOn: typeof e.expires_on === 'string' ? e.expires_on : null,
      expiryMonth: typeof e.expiry_month === 'number' ? e.expiry_month : null,
      expiryYear: typeof e.expiry_year === 'number' ? e.expiry_year : null,
      confirmed: e.confirmed === true,
      revision: rev,
      tombstoneAt: typeof e.tombstone_at === 'string' ? e.tombstone_at : null,
      updatedAt: typeof e.updated_at === 'string' ? e.updated_at : null,
    });
  }

  const rawHistory = Array.isArray(root.balance_history) ? root.balance_history : [];
  const balanceHistory: CloudBalanceHistoryRow[] = [];
  for (const row of rawHistory) {
    const h = asObj(row);
    const balance = h ? asFiniteNumber(h.balance) : null;
    const rev = h && h.revision !== undefined ? asRevision(h.revision) : 1;
    if (
      !h ||
      typeof h.id !== 'string' ||
      typeof h.account_id !== 'string' ||
      balance === null ||
      typeof h.balance_date !== 'string' ||
      rev === null
    ) {
      return { ok: false, error: 'Wallet balance history restore reply was incomplete.' };
    }
    balanceHistory.push({
      id: h.id,
      ownerId: typeof h.owner_id === 'string' ? h.owner_id : ownerId,
      accountId: h.account_id,
      balance,
      balanceDate: h.balance_date,
      ordinal: typeof h.ordinal === 'number' ? h.ordinal : 0,
      revision: rev,
      tombstoneAt: typeof h.tombstone_at === 'string' ? h.tombstone_at : null,
      updatedAt: typeof h.updated_at === 'string' ? h.updated_at : null,
      observedAt: normalizeObservedAt(h.observed_at),
    });
  }

  // Attach active history entries onto each account row for partner observation resolution.
  const activeHistoryByAccount = new Map<string, BalanceHistoryEntry[]>();
  for (const h of balanceHistory) {
    if (h.tombstoneAt) continue;
    const list = activeHistoryByAccount.get(h.accountId) ?? [];
    const entry: BalanceHistoryEntry = { balance: h.balance, date: h.balanceDate };
    const syncedAt = h.observedAt ?? normalizeObservedAt(h.updatedAt);
    if (syncedAt) entry.syncedAt = syncedAt;
    list.push(entry);
    activeHistoryByAccount.set(h.accountId, list);
  }
  for (const account of accounts) {
    account.history = sortHistoryEntries(activeHistoryByAccount.get(account.id) ?? []);
  }

  return {
    ok: true,
    snapshot: { ownerId, profile, accounts, expiries, balanceHistory },
  };
}

export function deterministicChildUuid(remoteAccountId: string, kind: 'e' | 'h', ordinal: number): string {
  const remoteHex = remoteAccountId.replace(/-/g, '').toLowerCase();
  const tag = kind === 'e' ? '0' : '1';
  return uuidFromSha256Hex(`${remoteHex.slice(0, 27)}${tag}${ordinal.toString(16).padStart(4, '0')}`);
}

export function mapFullAccountWriteArgs(
  account: RewardAccount,
  remoteAccountId: string,
  expectedRevision: number,
  options?: { lastPartnerSyncAt?: string | null; omitBalanceHistoryIds?: boolean }
): {
  p_expected_revision: number;
  p_account: Record<string, unknown>;
  p_expiries: Record<string, unknown>[];
  p_balance_history: Record<string, unknown>[];
} {
  const expiries: Record<string, unknown>[] = [];
  if (account.batches && account.batches.length > 0) {
    account.batches.forEach((batch, index) => {
      expiries.push({
        id: deterministicChildUuid(remoteAccountId, 'e', index + 1),
        amount: batch.amount,
        unit: batch.unit,
        expires_on: batch.date,
        confirmed: batch.confirmed,
      });
    });
  } else if (account.pointsExpiry) {
    expiries.push({
      id: deterministicChildUuid(remoteAccountId, 'e', 1),
      amount: account.pointsExpiry.amount,
      unit: account.unit,
      expiry_month: account.pointsExpiry.month,
      expiry_year: account.pointsExpiry.year,
      confirmed: account.expiryConfirmed,
    });
  } else if (account.expiryDate) {
    expiries.push({
      id: deterministicChildUuid(remoteAccountId, 'e', 1),
      amount: account.balance,
      unit: account.unit,
      expires_on: account.expiryDate,
      confirmed: account.expiryConfirmed,
    });
  }

  const historyEntries = (account.historyEntries ?? []).slice(-64);
  const p_balance_history = historyEntries.map((entry, index) => {
    const row: Record<string, unknown> = {
      balance: entry.balance,
      balance_date: entry.date,
      observed_at: entry.syncedAt ?? null,
    };
    if (!options?.omitBalanceHistoryIds) {
      row.id = deterministicChildUuid(remoteAccountId, 'h', index + 1);
    }
    return row;
  });

  const lastSynced =
    options?.lastPartnerSyncAt !== undefined
      ? options.lastPartnerSyncAt
      : (account.lastSyncedAt ?? null);

  return {
    p_expected_revision: expectedRevision,
    p_account: {
      id: remoteAccountId,
      account_name: account.programName,
      provider: account.providerId,
      category: account.category,
      unit: account.unit,
      balance: account.balance,
      tier: account.membershipTier ?? null,
      source: account.source,
      last_partner_sync_at: lastSynced,
    },
    p_expiries: expiries,
    p_balance_history,
  };
}

export function mapProfileWriteArgs(
  ownerId: string,
  settings: AppSettings,
  expectedRevision: number
): Record<string, unknown> {
  return {
    p_owner_id: ownerId,
    p_expected_revision: expectedRevision,
    p_theme: settings.theme,
    p_expiry_reminders: settings.expiryReminders,
    p_sync_issues: settings.syncIssues,
    p_monthly_summary: settings.monthlySummary,
  };
}

export function mergeCloudAccountIntoLocal(
  remote: CloudAccountRow,
  local: RewardAccount | undefined,
  expiries: CloudExpiryRow[],
  historyRows: CloudBalanceHistoryRow[],
  localAccountId: string
): RewardAccount {
  const activeExpiries = expiries.filter((e) => e.accountId === remote.id && !e.tombstoneAt);
  const activeHistory = historyRows
    .filter((h) => h.accountId === remote.id && !h.tombstoneAt)
    .sort((a, b) => a.ordinal - b.ordinal || (a.balanceDate < b.balanceDate ? -1 : a.balanceDate > b.balanceDate ? 1 : 0));

  let expiryDate: string | null = local?.expiryDate ?? null;
  let expiryConfirmed = local?.expiryConfirmed ?? false;
  let pointsExpiry: PointsExpiryMonthYear | undefined = local?.pointsExpiry;
  let batches: ExpiryBatch[] | undefined = local?.batches;

  if (activeExpiries.length > 0) {
    const exactExpiries = activeExpiries.filter((e) => e.expiresOn !== null);
    const monthYearExpiry = activeExpiries.find((e) => e.expiryMonth !== null && e.expiryYear !== null);

    if (exactExpiries.length > 1 || (local?.batches && local.batches.length > 0 && exactExpiries.length >= 1)) {
      batches = exactExpiries.map((e, idx) => ({
        id: local?.batches?.[idx]?.id ?? e.id,
        amount: e.amount,
        unit: e.unit,
        date: e.expiresOn!,
        confirmed: e.confirmed,
        note: local?.batches?.[idx]?.note,
      }));
      expiryDate = null;
      expiryConfirmed = false;
      pointsExpiry = undefined;
    } else if (monthYearExpiry && monthYearExpiry.expiryMonth && monthYearExpiry.expiryYear) {
      pointsExpiry = {
        amount: monthYearExpiry.amount,
        month: monthYearExpiry.expiryMonth,
        year: monthYearExpiry.expiryYear,
      };
      expiryDate = null;
      expiryConfirmed = monthYearExpiry.confirmed;
      batches = undefined;
    } else if (exactExpiries.length === 1) {
      expiryDate = exactExpiries[0]!.expiresOn;
      expiryConfirmed = exactExpiries[0]!.confirmed;
      pointsExpiry = undefined;
      batches = undefined;
    }
  } else if (expiries.some((e) => e.accountId === remote.id)) {
    // Server explicitly tombstoned all expiries for this account.
    expiryDate = null;
    expiryConfirmed = false;
    pointsExpiry = undefined;
    batches = undefined;
  }

  const historyEntries: BalanceHistoryEntry[] = sortHistoryEntries(
    activeHistory.length > 0
      ? activeHistory.map((h) => {
          const entry: BalanceHistoryEntry = { balance: h.balance, date: h.balanceDate };
          const syncedAt = h.observedAt ?? normalizeObservedAt(h.updatedAt);
          if (syncedAt) entry.syncedAt = syncedAt;
          return entry;
        })
      : (local?.historyEntries ?? [{
          balance: remote.balance,
          date: (remote.lastPartnerSyncAt ?? remote.updatedAt ?? new Date().toISOString()).slice(0, 10),
          syncedAt: remote.lastPartnerSyncAt ?? remote.updatedAt ?? undefined,
        }])
  ).slice(-MAX_BALANCE_HISTORY_ENTRIES);

  const history = historyEntries.map((e) => e.balance);
  const latestHistory = historyEntries.at(-1);
  const remoteStamp = remote.lastPartnerSyncAt ?? remote.updatedAt ?? '';
  const historyStamp = latestHistory ? historyEntryTimestamp(latestHistory) : '';
  const useHistoryAsLatest = Boolean(latestHistory && historyStamp >= remoteStamp);
  const effectiveSource = remote.source === 'synced' ? 'synced' : 'manual';
  const hasLocalPartnerLink = Boolean(local?.syncMemberKey);
  const syncStatus =
    effectiveSource === 'synced' && hasLocalPartnerLink
      ? 'synced'
      : effectiveSource === 'synced'
        ? 'stale'
        : 'manual';

  return {
    id: local?.id ?? localAccountId,
    programName: remote.accountName,
    providerId: remote.provider,
    category: remote.category,
    balance: useHistoryAsLatest ? latestHistory!.balance : remote.balance,
    unit: remote.unit,
    expiryDate,
    expiryConfirmed,
    batches,
    pointsExpiry,
    source: effectiveSource,
    syncMemberKey: local?.syncMemberKey,
    membershipEnrolled: remote.membershipEnrolled === true,
    membershipId: local?.membershipId,
    membershipTier: remote.tier ?? local?.membershipTier,
    syncStatus,
    statusText:
      syncStatus === 'synced'
        ? 'Synced'
        : syncStatus === 'stale'
          ? CLOUD_COPY_VIEW_ONLY_STATUS
          : 'Manual · Synced',
    updatedAt: remote.updatedAt ?? local?.updatedAt ?? new Date().toISOString(),
    lastSyncedAt: useHistoryAsLatest
      ? (latestHistory?.syncedAt ?? remote.lastPartnerSyncAt ?? local?.lastSyncedAt)
      : (remote.lastPartnerSyncAt ?? local?.lastSyncedAt),
    history,
    historyEntries,
  };
}

export function reconcileCloudWalletIntoLocal(
  localState: PersistedWalletState,
  snapshot: CloudSnapshot,
  remoteIds: Record<string, string>,
  pendingLocalAccountIds: Set<string>,
  hasPendingProfile: boolean,
  pendingDeleteRemoteAccountIds: readonly string[] = [],
  completedWalletRemovalIds: readonly string[] = []
): PersistedWalletState {
  const removedRemoteIds = new Set(pendingDeleteRemoteAccountIds);
  for (const removal of localState.pendingWalletRemovals ?? []) {
    const remoteId = remoteIds[removal.accountId];
    if (remoteId) removedRemoteIds.add(remoteId);
  }
  const localByRemoteId = new Map<string, RewardAccount>();
  const localIdByRemoteId = new Map<string, string>();
  for (const acc of localState.personalAccounts) {
    const mapped = remoteIds[acc.id];
    if (mapped) {
      localByRemoteId.set(mapped, acc);
      localIdByRemoteId.set(mapped, acc.id);
    }
  }

  const remoteAccountIds = new Set(snapshot.accounts.map((a) => a.id));
  const tombstonedRemoteIds = new Set(snapshot.accounts.filter((a) => a.tombstoneAt).map((a) => a.id));
  const nextAccounts: RewardAccount[] = [];
  for (const remote of snapshot.accounts) {
    if (remote.tombstoneAt || removedRemoteIds.has(remote.id)) continue;
    const local = localByRemoteId.get(remote.id);
    if (local && pendingLocalAccountIds.has(local.id)) {
      // Preserve pending local edit until its outbox job finishes or conflicts.
      nextAccounts.push(local);
      continue;
    }
    const localId = localIdByRemoteId.get(remote.id) ?? `cloud-${remote.id}`;
    nextAccounts.push(mergeCloudAccountIntoLocal(remote, local, snapshot.expiries, snapshot.balanceHistory, localId));
  }

  // A local unlink records explicit intent. Preserve a later reconnect while cloud
  // cleanup is pending so the caller can queue its replacement after deletion.
  const localRemovals = new Map((localState.pendingWalletRemovals ?? []).map(
    (removal) => [removal.accountId, Date.parse(removal.removedAt)]
  ));
  for (const acc of localState.personalAccounts) {
    const mapped = remoteIds[acc.id];
    if (mapped && (removedRemoteIds.has(mapped) || tombstonedRemoteIds.has(mapped))) {
      const removedAt = localRemovals.get(acc.id);
      const observedAt = Date.parse(acc.lastSyncedAt ?? acc.updatedAt);
      if (removedAt === undefined || !(observedAt > removedAt)) continue;
    } else if (mapped && remoteAccountIds.has(mapped)) {
      continue;
    }
    nextAccounts.push(acc);
  }

  // Restore rows are ordered by remote ID, not by their existing Wallet
  // positions. Updating an account must not move it under the user's finger.
  // New cloud rows still follow the snapshot order after the existing rows.
  const previousPosition = new Map(localState.personalAccounts.map((account, index) => [account.id, index]));
  const appendedPosition = localState.personalAccounts.length;
  nextAccounts.sort((a, b) =>
    (previousPosition.get(a.id) ?? appendedPosition) - (previousPosition.get(b.id) ?? appendedPosition));
  const collapsedAccounts = collapseSyncedPartnerAccounts(nextAccounts);

  const nextSettings: AppSettings =
    !hasPendingProfile && snapshot.profile
      ? {
          theme: snapshot.profile.theme,
          expiryReminders: snapshot.profile.expiryReminders,
          syncIssues: snapshot.profile.syncIssues,
          monthlySummary: snapshot.profile.monthlySummary,
        }
      : localState.settings;

  return {
    ...localState,
    personalAccounts: collapsedAccounts,
    pendingWalletRemovals: localState.pendingWalletRemovals?.filter(
      (removal) => !completedWalletRemovalIds.includes(removal.id)
    ),
    settings: nextSettings,
    // Feed data is strictly local-only.
    savedFeedIds: localState.savedFeedIds,
  };
}

const SYNCED_PARTNER_PROVIDERS = new Set<ProviderId>([
  'air-india',
  'indigo',
  'accor',
  'marriott',
  'singapore-airlines',
  'qatar-airways',
  'virgin-atlantic',
  'emirates',
  'british-airways',
]);

function partnerAccountTimestamp(account: RewardAccount): string {
  const latestHistory = account.historyEntries && account.historyEntries.length > 0
    ? sortHistoryEntries(account.historyEntries).at(-1)
    : undefined;
  return latestHistory ? historyEntryTimestamp(latestHistory) : (account.lastSyncedAt ?? account.updatedAt ?? '');
}

function mergeHistoryEntries(accounts: RewardAccount[]): BalanceHistoryEntry[] {
  const merged: BalanceHistoryEntry[] = [];
  for (const account of accounts) {
    const entries =
      account.historyEntries && account.historyEntries.length > 0
        ? account.historyEntries
        : [{
            balance: account.balance,
            date: (account.lastSyncedAt ?? account.updatedAt ?? '').slice(0, 10),
            syncedAt: account.lastSyncedAt ?? account.updatedAt,
          }];
    for (const entry of entries) {
      if (!entry.date) continue;
      const stamp = historyEntryTimestamp(entry);
      const existing = merged.find(
        (item) => historyEntryTimestamp(item) === stamp && item.balance === entry.balance
      );
      if (!existing) merged.push({ ...entry });
    }
  }
  return sortHistoryEntries(merged);
}

export function collapseSyncedPartnerAccounts(accounts: RewardAccount[]): RewardAccount[] {
  const groups = new Map<string, RewardAccount[]>();
  const passthrough: RewardAccount[] = [];
  const order: Array<{ kind: 'keep'; account: RewardAccount } | { kind: 'group'; key: string }> = [];

  for (const account of accounts) {
    if (account.source === 'synced' && SYNCED_PARTNER_PROVIDERS.has(account.providerId)) {
      const key = account.providerId;
      const group = groups.get(key);
      if (group) {
        group.push(account);
      } else {
        groups.set(key, [account]);
        order.push({ kind: 'group', key });
      }
      continue;
    }
    passthrough.push(account);
    order.push({ kind: 'keep', account });
  }

  const collapsed: RewardAccount[] = [];
  for (const item of order) {
    if (item.kind === 'keep') {
      collapsed.push(item.account);
      continue;
    }
    const group = groups.get(item.key) ?? [];
    if (group.length === 1) {
      const account = group[0]!;
      if (!account.historyEntries || account.historyEntries.length === 0) {
        collapsed.push(account);
        continue;
      }
      const historyEntries = mergeHistoryEntries([account]);
      const latestEntry = historyEntries.at(-1);
      const accountStamp = account.lastSyncedAt ?? account.updatedAt ?? '';
      const latestStamp = latestEntry ? historyEntryTimestamp(latestEntry) : '';
      const useLatest = Boolean(latestEntry && latestStamp >= accountStamp);
      collapsed.push({
        ...account,
        balance: useLatest ? latestEntry!.balance : account.balance,
        lastSyncedAt: useLatest ? (latestEntry?.syncedAt ?? account.lastSyncedAt) : account.lastSyncedAt,
        historyEntries: historyEntries.length > 0 ? historyEntries : account.historyEntries,
        history: historyEntries.length > 0
          ? historyEntries.slice(-MAX_BALANCE_HISTORY_ENTRIES).map((entry) => entry.balance)
          : account.history,
      });
      continue;
    }
    const latest = [...group].sort((a, b) => partnerAccountTimestamp(b).localeCompare(partnerAccountTimestamp(a)))[0]!;
    const linked = group.find((account) => Boolean(account.syncMemberKey));
    const historyEntries = mergeHistoryEntries(group);
    const latestEntry = historyEntries.at(-1);
    collapsed.push({
      ...latest,
      id: linked?.id ?? latest.id,
      syncMemberKey: linked?.syncMemberKey ?? latest.syncMemberKey,
      membershipId: linked?.membershipId ?? latest.membershipId,
      syncStatus: linked?.syncMemberKey ? 'synced' : latest.syncStatus,
      statusText: linked?.syncMemberKey ? 'Synced' : latest.statusText,
      balance: latestEntry?.balance ?? latest.balance,
      lastSyncedAt: latestEntry?.syncedAt ?? latest.lastSyncedAt,
      historyEntries,
      history: historyEntries.slice(-MAX_BALANCE_HISTORY_ENTRIES).map((entry) => entry.balance),
    });
  }
  return collapsed;
}
