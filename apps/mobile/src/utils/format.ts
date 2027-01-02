import type {
  AccountCategory,
  PointsExpiryMonthYear,
  BalanceHistoryEntry,
  ProviderId,
  RewardAccount,
} from '../types/wallet';
import {
  daysBetweenCalendarDates,
  daysUntilMonthYearExpiry,
  formatIsoCalendarDate,
  formatDayMonth,
  monthYearExpiryIsoDate,
  formatRelativeSyncTime,
  getTodayCalendarDate,
  parseCalendarDate,
  parseSyncTimestamp,
  sanitizePointsExpiry,
} from './dates';
import { DEMO_WALLET_NOW_MS } from '../data/fixtures';
import { CLOUD_COPY_VIEW_ONLY_STATUS } from './walletMessages';

export const MAX_BALANCE_HISTORY_ENTRIES = 64;

export function historyEntryTimestamp(
  entry: Pick<BalanceHistoryEntry, 'date' | 'syncedAt'>,
): string {
  return entry.syncedAt ?? entry.date;
}

export function sortHistoryEntries(
  entries: BalanceHistoryEntry[],
): BalanceHistoryEntry[] {
  return [...entries].sort((a, b) => {
    const left = historyEntryTimestamp(a);
    const right = historyEntryTimestamp(b);
    if (left !== right) return left < right ? -1 : 1;
    return a.balance - b.balance;
  });
}

export function sanitizeHistoryEntries(
  raw: unknown,
): BalanceHistoryEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned: BalanceHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as {
      balance?: unknown;
      date?: unknown;
      syncedAt?: unknown;
    };
    if (
      typeof candidate.balance !== 'number' ||
      !Number.isSafeInteger(candidate.balance) ||
      candidate.balance < 0 ||
      candidate.balance > 9_999_999_999 ||
      typeof candidate.date !== 'string'
    ) {
      continue;
    }
    const parsedDate = parseCalendarDate(candidate.date);
    if (!parsedDate) continue;
    const entry: BalanceHistoryEntry = {
      balance: candidate.balance,
      date: formatIsoCalendarDate(parsedDate),
    };
    if (
      typeof candidate.syncedAt === 'string' &&
      parseSyncTimestamp(candidate.syncedAt)?.kind === 'timestamp'
    ) {
      entry.syncedAt = candidate.syncedAt.trim();
    }
    cleaned.push(entry);
  }
  return cleaned.length > 0
    ? sortHistoryEntries(cleaned).slice(-MAX_BALANCE_HISTORY_ENTRIES)
    : undefined;
}

export function appendBalanceHistoryEntry(
  prevEntries: BalanceHistoryEntry[] | undefined,
  balance: number,
  timestampOrDate: unknown,
  options?: { alwaysAppend?: boolean },
): BalanceHistoryEntry[] {
  const parsed = parseSyncTimestamp(timestampOrDate);
  const date = parsed?.isoDate ?? getTodayCalendarDate();
  const entry: BalanceHistoryEntry =
    parsed?.kind === 'timestamp' && typeof timestampOrDate === 'string'
      ? { balance, date, syncedAt: timestampOrDate.trim() }
      : { balance, date };
  if (!prevEntries || prevEntries.length === 0) {
    return [entry];
  }
  const last = prevEntries[prevEntries.length - 1] as BalanceHistoryEntry;
  if (!options?.alwaysAppend && last.balance === balance) {
    return prevEntries;
  }
  return [...prevEntries.slice(-(MAX_BALANCE_HISTORY_ENTRIES - 1)), entry];
}

export function formatBalance(amount: number): string {
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(
    amount,
  );
}

export type HistoryChangeTone = 'first' | 'up' | 'down' | 'flat';

export interface HistoryChangeDisplay {
  primary: string;
  secondary: string | null;
  tone: HistoryChangeTone;
}

/** Labels a balance-history row against the previous recorded balance. */
export function formatHistoryChange(
  balance: number,
  prevBalance: number | null,
): HistoryChangeDisplay {
  if (prevBalance === null) {
    return { primary: 'First', secondary: 'record', tone: 'first' };
  }

  const delta = balance - prevBalance;
  if (delta === 0) {
    return { primary: 'No', secondary: 'change', tone: 'flat' };
  }

  const primary =
    delta > 0
      ? `+${formatBalance(delta)}`
      : `-${formatBalance(Math.abs(delta))}`;
  const secondary =
    prevBalance === 0
      ? null
      : `${delta > 0 ? '+' : ''}${((delta / prevBalance) * 100).toFixed(1)}%`;
  return {
    primary,
    secondary,
    tone: delta > 0 ? 'up' : 'down',
  };
}

type WalletSyncAccount = Pick<
  RewardAccount,
  'source' | 'syncStatus' | 'statusText' | 'updatedAt' | 'lastSyncedAt'
>;

export type WalletSyncStatusDisplay = {
  label: string;
  kind: 'fresh' | 'aging' | 'old' | 'attention' | 'neutral' | 'demo';
};

/** Wallet freshness measures a successful partner observation, not the cloud upload time. */
export function getWalletSyncStatus(
  account: WalletSyncAccount,
  nowMs = Date.now(),
): WalletSyncStatusDisplay {
  if (account.syncStatus === 'demo')
    return { label: account.statusText, kind: 'demo' };
  if (account.source === 'manual')
    return { label: account.statusText, kind: 'neutral' };

  const cloudCopy =
    account.source === 'synced' &&
    account.statusText === CLOUD_COPY_VIEW_ONLY_STATUS;
  if (account.syncStatus === 'stale' && !cloudCopy) {
    const needsSignIn = /^(?:Stale · )?(?:Reconnect|Sign in)\b/i.test(
      account.statusText,
    );
    return {
      label: needsSignIn ? 'Sign in to sync' : account.statusText,
      kind: 'attention',
    };
  }
  if (account.syncStatus !== 'synced' && !cloudCopy) {
    return { label: account.statusText, kind: 'neutral' };
  }

  const reference = account.source === 'demo' ? DEMO_WALLET_NOW_MS : nowMs;
  const raw =
    account.lastSyncedAt ?? (cloudCopy ? undefined : account.updatedAt);
  const observation = parseSyncTimestamp(raw);
  if (!observation) return { label: 'Saved balance', kind: 'neutral' };
  const ageDays =
    observation.kind === 'timestamp'
      ? Math.floor(Math.max(0, reference - observation.epochMs) / 86_400_000)
      : daysBetweenCalendarDates(
          observation.isoDate,
          getTodayCalendarDate(new Date(reference)),
        );
  if (ageDays === null) return { label: 'Saved balance', kind: 'neutral' };

  if (ageDays < 30) {
    // A future-dated record is not evidence of a recent successful sync.
    const inFuture =
      observation.kind === 'timestamp'
        ? observation.epochMs > reference + 60_000
        : ageDays < 0;
    return inFuture
      ? { label: 'Saved balance', kind: 'neutral' }
      : {
          label: formatRelativeSyncTime(raw, reference) ?? 'Saved balance',
          kind: 'fresh',
        };
  }
  const quantity =
    ageDays >= 365 ? Math.floor(ageDays / 365) : Math.floor(ageDays / 30);
  const unit = ageDays >= 365 ? 'year' : 'month';
  return {
    label: `Last synced ${quantity} ${unit}${quantity === 1 ? '' : 's'} ago`,
    kind: ageDays >= 90 ? 'old' : 'aging',
  };
}

export function formatWalletAccountStatus(
  account: WalletSyncAccount,
  nowMs = Date.now(),
): string {
  return getWalletSyncStatus(account, nowMs).label;
}

/**
 * Formats a short personal Wallet greeting from a Google display name without ever exposing email.
 */
export function formatPersonalGreeting(
  fullName: string | null | undefined,
): string {
  if (typeof fullName !== 'string') return 'Hi there';
  const trimmed = fullName.trim();
  if (!trimmed || trimmed.includes('@')) return 'Hi there';
  const firstToken = (trimmed.split(/\s+/)[0] ?? '').replace(/,+$/, '');
  if (!firstToken || firstToken.includes('@')) return 'Hi there';
  return `Hi, ${firstToken}`;
}

export function inferProviderAndCategory(programName: string): {
  providerId: ProviderId;
  category: AccountCategory;
} {
  const lower = programName.toLowerCase();
  if (lower.includes('air india') || lower.includes('maharaja')) {
    return { providerId: 'air-india', category: 'airline' };
  }
  if (lower.includes('singapore') || lower.includes('krisflyer')) {
    return { providerId: 'singapore-airlines', category: 'airline' };
  }
  if (lower.includes('indigo') || lower.includes('bluchip')) {
    return { providerId: 'indigo', category: 'airline' };
  }
  if (lower.includes('emirates') || lower.includes('skywards')) {
    return { providerId: 'emirates', category: 'airline' };
  }
  if (lower.includes('british airways') || lower.includes('british airway')) {
    return { providerId: 'british-airways', category: 'airline' };
  }
  if (lower.includes('cathay') || lower.includes('asia miles')) {
    return { providerId: 'cathay-pacific', category: 'airline' };
  }
  if (
    lower.includes('united') ||
    lower.includes('mileageplus') ||
    lower.includes('mileage plus')
  ) {
    return { providerId: 'united', category: 'airline' };
  }
  if (
    lower.includes('flying blue') ||
    lower.includes('air france') ||
    lower.includes('airfrance') ||
    lower.includes('klm')
  ) {
    return { providerId: 'flying-blue', category: 'airline' };
  }
  if (lower.includes('aeroplan') || lower.includes('air canada')) {
    return { providerId: 'aeroplan', category: 'airline' };
  }
  if (lower.includes('etihad')) {
    return { providerId: 'etihad', category: 'airline' };
  }
  if (
    lower.includes('turkish') ||
    lower.includes('miles&smiles') ||
    lower.includes('miles and smiles')
  ) {
    return { providerId: 'turkish-airlines', category: 'airline' };
  }
  if (
    lower.includes('vietnam airlines') ||
    lower.includes('lotusmiles') ||
    lower.includes('lotus miles')
  ) {
    return { providerId: 'vietnam-airlines', category: 'airline' };
  }
  if (lower.includes('qatar') || lower.includes('privilege club')) {
    return { providerId: 'qatar-airways', category: 'airline' };
  }
  if (lower.includes('virgin atlantic') || lower.includes('flying club')) {
    return { providerId: 'virgin-atlantic', category: 'airline' };
  }
  if (lower.includes('marriott') || lower.includes('bonvoy')) {
    return { providerId: 'marriott', category: 'hotel' };
  }
  if (lower.includes('ihg')) {
    return { providerId: 'ihg', category: 'hotel' };
  }
  if (lower.includes('hilton')) {
    return { providerId: 'hilton', category: 'hotel' };
  }
  if (
    lower.includes('club itc') ||
    lower.includes('itc hotel') ||
    lower.includes('itc green')
  ) {
    return { providerId: 'itc', category: 'hotel' };
  }
  if (lower.includes('wyndham')) {
    return { providerId: 'wyndham', category: 'hotel' };
  }
  if (lower.includes('radisson')) {
    return { providerId: 'radisson', category: 'hotel' };
  }
  if (lower.includes('accor') || lower.includes('all')) {
    return { providerId: 'accor', category: 'hotel' };
  }
  return { providerId: 'custom', category: 'other' };
}

export interface ManualEntryInput {
  programName: string;
  balanceText: string;
  unit: string;
  expiryText: string;
}

export interface ValidatedManualEntry {
  pointsExpiry?: PointsExpiryMonthYear;
  programName: string;
  balance: number;
  unit: string;
  expiryDate: string | null;
}

export interface ManualEntryValidationResult {
  ok: boolean;
  data?: ValidatedManualEntry;
  errors: {
    programName?: string;
    balance?: string;
    unit?: string;
    expiry?: string;
  };
}

export function validateManualEntry(
  input: ManualEntryInput,
): ManualEntryValidationResult {
  const errors: ManualEntryValidationResult['errors'] = {};
  const programName = input.programName.trim();
  const unit = input.unit.trim() || 'points';

  if (!programName) {
    errors.programName = 'Enter a loyalty program name.';
  } else if (programName.length > 70) {
    errors.programName = 'Keep the program name under 70 characters.';
  }

  const normalizedBalance = input.balanceText.replace(/,/g, '').trim();
  if (!normalizedBalance) {
    errors.balance = 'Enter your current balance.';
  } else if (!/^\d+$/.test(normalizedBalance)) {
    errors.balance = 'Enter a whole number (0 or higher).';
  } else {
    const parsed = Number(normalizedBalance);
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 9_999_999_999) {
      errors.balance = 'Balance must be between 0 and 9,999,999,999.';
    }
  }

  let expiryDate: string | null = null;
  let pointsExpiry: PointsExpiryMonthYear | undefined;
  const trimmedExpiry = input.expiryText.trim();
  if (trimmedExpiry) {
    const parsedDate = parseCalendarDate(trimmedExpiry);
    const monthOnly = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(trimmedExpiry);
    if (parsedDate) {
      expiryDate = formatIsoCalendarDate(parsedDate);
    } else if (
      monthOnly &&
      Number(monthOnly[1]) >= 2000 &&
      Number(monthOnly[1]) <= 2100
    ) {
      pointsExpiry = {
        year: Number(monthOnly[1]),
        month: Number(monthOnly[2]),
        amount: Number(normalizedBalance),
      };
    } else {
      errors.expiry =
        'Use YYYY-MM, YYYY-MM-DD or DD/MM/YYYY (years 2000–2100).';
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: {},
    data: {
      programName,
      balance: Number(normalizedBalance),
      unit,
      expiryDate,
      ...(pointsExpiry ? { pointsExpiry } : {}),
    },
  };
}

export interface FlattenedExpiryItem {
  id: string;
  accountId: string;
  programName: string;
  providerId: ProviderId;
  amount: number;
  unit: string;
  date: string;
  confirmed: boolean;
  isManual: boolean;
  totalAccountBalance: number;
  daysLeft: number | null;
}

export function extractExpiries(
  accounts: RewardAccount[],
  referenceIsoDate: string,
): FlattenedExpiryItem[] {
  const items: FlattenedExpiryItem[] = [];

  for (const account of accounts) {
    if (account.batches && account.batches.length > 0) {
      for (const batch of account.batches) {
        items.push({
          id: `${account.id}:${batch.id}`,
          accountId: account.id,
          programName: account.programName,
          providerId: account.providerId,
          amount: batch.amount,
          unit: batch.unit,
          date: batch.date,
          confirmed: batch.confirmed,
          isManual: account.source === 'manual',
          totalAccountBalance: account.balance,
          daysLeft: daysBetweenCalendarDates(referenceIsoDate, batch.date),
        });
      }
    } else if (account.expiryDate) {
      items.push({
        id: `${account.id}:whole`,
        accountId: account.id,
        programName: account.programName,
        providerId: account.providerId,
        amount: account.balance,
        unit: account.unit,
        date: account.expiryDate,
        confirmed: account.expiryConfirmed,
        isManual: account.source === 'manual',
        totalAccountBalance: account.balance,
        daysLeft: daysBetweenCalendarDates(
          referenceIsoDate,
          account.expiryDate,
        ),
      });
    }
  }

  return items.sort((a, b) => a.date.localeCompare(b.date));
}

export type NextExpiryItem =
  | (FlattenedExpiryItem & { precision: 'day' })
  | {
      precision: 'month-year';
      id: string;
      accountId: string;
      programName: string;
      providerId: ProviderId;
      amount: number;
      unit: string;
      month: number;
      year: number;
      confirmed: boolean;
      isManual: boolean;
      totalAccountBalance: number;
      date?: undefined;
      daysLeft: null;
    };

function getCandidateYearMonth(item: NextExpiryItem): number | null {
  if (item.precision === 'month-year') {
    return item.year * 12 + item.month;
  }
  const parts = parseCalendarDate(item.date);
  return parts ? parts.year * 12 + parts.month : null;
}

// When a linked partner has no dated expiry observation, distinguish a known
// program policy from missing data. Manual entries do not carry this evidence.
export function undatedPartnerExpiryLabel(
  account: Pick<RewardAccount, 'source' | 'providerId'>,
) {
  if (account.source !== 'synced' && account.source !== 'demo') return null;
  if (account.providerId === 'indigo') return 'No fixed expiry';
  if (account.providerId === 'virgin-atlantic') return 'Never expire';
  return null;
}

/** A manually supplied month has no known day to count down to. */
export function expiryCountdownDays(
  item: NextExpiryItem,
  referenceToday: string,
): number | null {
  if (item.precision === 'day') return item.daysLeft;
  return item.isManual
    ? null
    : daysUntilMonthYearExpiry(item.month, item.year, referenceToday);
}

// The adapter saw a month, not a deadline on its first day. Keep the actual
// day-count language for exact dates and leave undated manual days unscheduled.
export function partnerExpiryWindow(
  item: NextExpiryItem,
  referenceToday: string,
): string | null {
  if (item.precision !== 'month-year' || item.isManual) return null;
  const today = parseCalendarDate(referenceToday);
  if (!today) return null;
  const monthsAway = (item.year - today.year) * 12 + item.month - today.month;
  if (monthsAway < 0) return 'Month passed';
  if (monthsAway === 0) return 'This month';
  const monthStart = monthYearExpiryIsoDate(item.month, item.year);
  if (!monthStart) return null;
  const days = daysBetweenCalendarDates(referenceToday, monthStart);
  if (days === null) return null;
  const month = formatDayMonth(monthStart).split(' ')[1];
  return `${days} ${days === 1 ? 'day' : 'days'} until ${month}`;
}

export function getUpcomingExpiries(
  accounts: RewardAccount[],
  referenceIsoDate: string,
): NextExpiryItem[] {
  const refParts = parseCalendarDate(referenceIsoDate);
  const refYearMonth = refParts ? refParts.year * 12 + refParts.month : null;

  const dayItems: Array<FlattenedExpiryItem & { precision: 'day' }> =
    extractExpiries(accounts, referenceIsoDate).map((item) => ({
      ...item,
      precision: 'day' as const,
    }));

  const upcomingDays = dayItems.filter(
    (item) => item.daysLeft === null || item.daysLeft >= 0,
  );

  const upcomingMonthYears: NextExpiryItem[] = [];
  for (const account of accounts) {
    const expiry = sanitizePointsExpiry(
      account.pointsExpiry,
      account.source === 'manual' ? 9_999_999_999 : undefined,
    );
    if (!expiry) continue;
    const candidateYearMonth = expiry.year * 12 + expiry.month;
    if (refYearMonth !== null && candidateYearMonth < refYearMonth) {
      continue;
    }
    upcomingMonthYears.push({
      precision: 'month-year',
      id: `${account.id}:points-expiry`,
      accountId: account.id,
      programName: account.programName,
      providerId: account.providerId,
      amount: expiry.amount,
      unit: account.unit,
      month: expiry.month,
      year: expiry.year,
      confirmed:
        account.source === 'synced' ||
        account.source === 'demo' ||
        account.expiryConfirmed,
      isManual: account.source === 'manual',
      totalAccountBalance: account.balance,
      daysLeft: null,
    });
  }

  return [...upcomingDays, ...upcomingMonthYears].sort((a, b) => {
    const aYM = getCandidateYearMonth(a);
    const bYM = getCandidateYearMonth(b);
    if (aYM !== null && bYM !== null && aYM !== bYM) {
      return aYM - bYM;
    }
    if (a.precision === 'day' && b.precision === 'day') {
      return a.date.localeCompare(b.date);
    }
    if (a.precision !== b.precision) {
      return a.precision === 'day' ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });
}

export function getNextUpcomingExpiry(
  accounts: RewardAccount[],
  referenceIsoDate: string,
): NextExpiryItem | null {
  const upcoming = getUpcomingExpiries(accounts, referenceIsoDate);
  if (upcoming.length > 0) {
    return upcoming[0] as NextExpiryItem;
  }
  const fallbackDay = extractExpiries(accounts, referenceIsoDate)[0];
  return fallbackDay ? { ...fallbackDay, precision: 'day' } : null;
}

export interface UnitSummary {
  unit: string;
  total: number;
  accountCount: number;
}

/**
 * Group balances strictly by their own unit so miles and points are never added together.
 */
export function summarizeByUnit(accounts: RewardAccount[]): UnitSummary[] {
  const map = new Map<string, UnitSummary>();
  for (const account of accounts) {
    const key = account.unit;
    const existing = map.get(key);
    if (existing) {
      existing.total += account.balance;
      existing.accountCount += 1;
    } else {
      map.set(key, {
        unit: account.unit,
        total: account.balance,
        accountCount: 1,
      });
    }
  }
  return Array.from(map.values());
}
