import type { PersistedWalletState, RewardAccount } from '../../types/wallet';
import { isValidIsoTimestamp } from '../../utils/dates';
import {
  appendBalanceHistoryEntry,
  MAX_BALANCE_HISTORY_ENTRIES,
} from '../../utils/format';
import {
  type EmiratesSummary,
  isEmiratesBalance,
  isEmiratesMemberId,
} from './summaryScript';

export function applyEmiratesSync(
  state: PersistedWalletState,
  memberKey: string,
  summary: EmiratesSummary,
  accountId: string | undefined,
  observedAt: string,
): { state: PersistedWalletState; account: RewardAccount } | null {
  if (
    !/^[a-f0-9]{64}$/.test(memberKey) ||
    !isEmiratesMemberId(summary.memberId) ||
    !isEmiratesBalance(summary.balance) ||
    !isValidIsoTimestamp(observedAt)
  )
    return null;

  const linked = state.personalAccounts.find(
    (account) =>
      account.providerId === 'emirates' && account.source === 'synced',
  );
  if (
    (linked && linked.syncMemberKey !== memberKey) ||
    (accountId && linked?.id !== accountId)
  ) {
    return null;
  }

  const account: RewardAccount = {
    ...linked,
    id: linked?.id ?? `emirates-${memberKey}`,
    programName: 'Emirates Skywards',
    providerId: 'emirates',
    category: 'airline',
    balance: summary.balance,
    unit: 'miles',
    expiryDate: linked?.expiryDate ?? null,
    expiryConfirmed: linked?.expiryConfirmed ?? false,
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced from Emirates',
    updatedAt: observedAt,
    lastSyncedAt: observedAt,
    syncMemberKey: memberKey,
    membershipId: summary.memberId,
    membershipTier: summary.tier ?? linked?.membershipTier,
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
