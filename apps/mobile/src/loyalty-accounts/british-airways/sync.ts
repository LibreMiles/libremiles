import type { PersistedWalletState, RewardAccount } from '../../types/wallet';
import {
  formatIsoCalendarDate,
  isValidIsoTimestamp,
  parseCalendarDate,
} from '../../utils/dates';
import {
  appendBalanceHistoryEntry,
  MAX_BALANCE_HISTORY_ENTRIES,
} from '../../utils/format';
import {
  type BritishAirwaysSummary,
  isBritishAirwaysBalance,
  isBritishAirwaysMemberId,
  normalizeBritishAirwaysTier,
} from './summaryScript';

export function parseBritishAirwaysExpiryDate(
  value: string | undefined,
): string | null {
  if (!value) return null;
  const match =
    /^(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})$/i.exec(
      value.trim(),
    );
  if (!match?.[2]) return null;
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
    ].indexOf(match[2].slice(0, 3).toLowerCase()) + 1;
  const date = parseCalendarDate(`${match[1]}/${month}/${match[3]}`);
  return date ? formatIsoCalendarDate(date) : null;
}

export function applyBritishAirwaysSync(
  state: PersistedWalletState,
  memberKey: string,
  summary: BritishAirwaysSummary,
  accountId: string | undefined,
  observedAt: string,
): { state: PersistedWalletState; account: RewardAccount } | null {
  if (
    !/^[a-f0-9]{64}$/.test(memberKey) ||
    !isBritishAirwaysMemberId(summary.memberId) ||
    !isBritishAirwaysBalance(summary.balance) ||
    !isValidIsoTimestamp(observedAt)
  )
    return null;

  const linked = state.personalAccounts.find(
    (account) =>
      account.providerId === 'british-airways' && account.source === 'synced',
  );
  if (
    (linked && linked.syncMemberKey !== memberKey) ||
    (accountId && linked?.id !== accountId) ||
    (!linked &&
      state.personalAccounts.some(
        (account) =>
          account.providerId === 'british-airways' &&
          account.source === 'manual',
      ))
  )
    return null;

  const expiryDate =
    parseBritishAirwaysExpiryDate(summary.expiryDate) ??
    linked?.expiryDate ??
    null;
  const account: RewardAccount = {
    ...linked,
    id: linked?.id ?? `british-airways-${memberKey}`,
    programName: 'British Airways Club',
    providerId: 'british-airways',
    category: 'airline',
    balance: summary.balance,
    unit: 'Avios',
    expiryDate,
    expiryConfirmed: Boolean(expiryDate),
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced from British Airways',
    updatedAt: observedAt,
    lastSyncedAt: observedAt,
    syncMemberKey: memberKey,
    membershipId: summary.memberId,
    membershipTier:
      normalizeBritishAirwaysTier(summary.tier) ?? linked?.membershipTier,
    history: [
      ...(linked?.history ?? []).slice(-(MAX_BALANCE_HISTORY_ENTRIES - 1)),
      summary.balance,
    ],
    historyEntries: appendBalanceHistoryEntry(
      linked?.historyEntries,
      summary.balance,
      observedAt,
      { alwaysAppend: true },
    ),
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
