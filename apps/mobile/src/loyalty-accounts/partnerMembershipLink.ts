import type { PersistedWalletState, RewardAccount } from '../types/wallet';
import { CLOUD_COPY_VIEW_ONLY_STATUS } from '../utils/walletMessages';

const MEMBER_KEY_RE = /^[a-f0-9]{64}$/;

function isPartnerProvider(providerId: RewardAccount['providerId']): boolean {
  return (
    providerId === 'air-india' ||
    providerId === 'indigo' ||
    providerId === 'accor' ||
    providerId === 'marriott' ||
    providerId === 'singapore-airlines' ||
    providerId === 'qatar-airways' ||
    providerId === 'virgin-atlantic' ||
    providerId === 'emirates' ||
    providerId === 'british-airways'
  );
}

export function isEnrolledMemberKey(value: unknown): value is string {
  return typeof value === 'string' && MEMBER_KEY_RE.test(value);
}

export function canLinkPartnerMembershipOnThisDevice(
  account: RewardAccount,
  ownerId: string
): boolean {
  return (
    Boolean(ownerId) &&
    account.source === 'synced' &&
    isPartnerProvider(account.providerId) &&
    !account.syncMemberKey &&
    account.membershipEnrolled === true
  );
}

export function attachVerifiedPartnerLink(
  state: PersistedWalletState,
  accountId: string,
  memberKey: string,
  ownerId: string
): PersistedWalletState | null {
  if (!ownerId || state.ownerUserId !== ownerId || !MEMBER_KEY_RE.test(memberKey)) return null;

  const account = state.personalAccounts.find((entry) => entry.id === accountId);
  if (!account || !canLinkPartnerMembershipOnThisDevice(account, ownerId)) return null;
  if (state.personalAccounts.some((entry) => entry.id !== accountId && entry.syncMemberKey === memberKey)) {
    return null;
  }

  return {
    ...state,
    personalAccounts: state.personalAccounts.map((entry) =>
      entry.id === accountId
        ? {
            ...entry,
            syncMemberKey: memberKey,
            syncStatus: 'synced',
            statusText: 'Synced',
          }
        : entry
    ),
  };
}

export function disconnectPartnerMembershipOnThisDevice(
  state: PersistedWalletState,
  accountId: string,
  ownerId: string
): PersistedWalletState | null {
  if (!ownerId || state.ownerUserId !== ownerId) return null;
  const account = state.personalAccounts.find((entry) => entry.id === accountId);
  if (!account || account.source !== 'synced' || !isPartnerProvider(account.providerId) || !account.syncMemberKey) {
    return null;
  }

  return {
    ...state,
    personalAccounts: state.personalAccounts.map((entry) => {
      if (entry.id !== accountId) return entry;
      const { syncMemberKey: _syncMemberKey, membershipId: _membershipId, ...rest } = entry;
      return {
        ...rest,
        syncStatus: 'stale',
        statusText: CLOUD_COPY_VIEW_ONLY_STATUS,
      };
    }),
  };
}

export function walletStateForPartnerSave(
  state: PersistedWalletState,
  accountId: string | undefined,
  memberKey: string,
  ownerId: string
): PersistedWalletState | null {
  if (!accountId) return state;
  const account = state.personalAccounts.find((entry) => entry.id === accountId);
  if (!account || account.syncMemberKey) return state;
  if (account.source !== 'synced' || !isPartnerProvider(account.providerId)) return state;
  return null;
}

export async function resolvePartnerSaveState(
  state: PersistedWalletState,
  accountId: string | undefined,
  memberKey: string,
  ownerId: string,
  match: (account: RewardAccount, memberKey: string) => Promise<boolean>
): Promise<PersistedWalletState | null> {
  const prepared = walletStateForPartnerSave(state, accountId, memberKey, ownerId);
  if (prepared) return prepared;
  if (!accountId) return state;
  const account = state.personalAccounts.find((entry) => entry.id === accountId);
  if (!account || !canLinkPartnerMembershipOnThisDevice(account, ownerId)) return null;
  if (!(await match(account, memberKey))) return null;
  return attachVerifiedPartnerLink(state, accountId, memberKey, ownerId);
}
