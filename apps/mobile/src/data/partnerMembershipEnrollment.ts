import type { PersistedWalletState, RewardAccount } from '../types/wallet';
import { isValidIsoTimestamp } from '../utils/dates';
import { isEnrolledMemberKey } from '../loyalty-accounts/partnerMembershipLink';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function remoteAccountId(
  account: RewardAccount,
  remoteIds: Record<string, string>,
): string | null {
  const mapped = remoteIds[account.id];
  if (mapped && UUID_RE.test(mapped)) return mapped;
  if (account.id.startsWith('cloud-')) {
    const restored = account.id.slice(6);
    if (UUID_RE.test(restored)) return restored;
  }
  return null;
}

export interface MembershipEnrollmentRequest {
  p_owner_id: string;
  p_account_id: string;
  p_provider: string;
  p_identity_hash: string;
  p_observed_at: string;
}

export function existingRemoteAccountId(
  account: RewardAccount,
  remoteIds: Record<string, string>,
): string | null {
  return remoteAccountId(account, remoteIds);
}

export function originalDeviceEnrollmentRequest(
  ownerId: string,
  account: RewardAccount,
  remoteIds: Record<string, string>,
  observedAt: string,
): MembershipEnrollmentRequest | null {
  if (
    !UUID_RE.test(ownerId) ||
    !samePartnerObservation(account.lastSyncedAt, observedAt)
  )
    return null;
  if (
    account.source !== 'synced' ||
    !isEnrolledMemberKey(account.syncMemberKey)
  )
    return null;
  const accountId = remoteAccountId(account, remoteIds);
  if (!accountId) return null;
  return {
    p_owner_id: ownerId,
    p_account_id: accountId,
    p_provider: account.providerId,
    p_identity_hash: account.syncMemberKey,
    p_observed_at: observedAt,
  };
}

export function samePartnerObservation(left: unknown, right: unknown): boolean {
  if (!isValidIsoTimestamp(left) || !isValidIsoTimestamp(right)) return false;
  // Postgres and JS serialize the same instant with different UTC suffixes.
  const submillisecond = (value: string) =>
    (value.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0').slice(3);
  return (
    Date.parse(left.trim()) === Date.parse(right.trim()) &&
    submillisecond(left) === submillisecond(right)
  );
}

export function originalDeviceEnrollmentRetryAt(
  account: RewardAccount,
): string | undefined {
  return account.source === 'synced' &&
    account.membershipEnrolled !== true &&
    isEnrolledMemberKey(account.syncMemberKey) &&
    isValidIsoTimestamp(account.pendingMembershipEnrollmentAt) &&
    samePartnerObservation(
      account.lastSyncedAt,
      account.pendingMembershipEnrollmentAt,
    )
    ? account.pendingMembershipEnrollmentAt
    : undefined;
}

export function markOriginalDeviceEnrollmentPending(
  previous: PersistedWalletState,
  next: PersistedWalletState,
  account: RewardAccount,
): PersistedWalletState {
  const before = previous.personalAccounts.find(
    (entry) => entry.id === account.id,
  );
  if (
    account.source !== 'synced' ||
    account.membershipEnrolled === true ||
    !isEnrolledMemberKey(account.syncMemberKey) ||
    !isValidIsoTimestamp(account.lastSyncedAt)
  )
    return next;
  const isNew = !samePartnerObservation(
    before?.lastSyncedAt,
    account.lastSyncedAt,
  );
  const observedAt = isNew
    ? account.lastSyncedAt
    : before?.syncMemberKey === account.syncMemberKey
      ? originalDeviceEnrollmentRetryAt(before)
      : undefined;
  if (!observedAt) return next;
  return {
    ...next,
    personalAccounts: next.personalAccounts.map((entry) =>
      entry.id === account.id
        ? { ...entry, pendingMembershipEnrollmentAt: observedAt }
        : entry,
    ),
  };
}

export function finishOriginalDeviceEnrollment(
  state: PersistedWalletState,
  observedAt: string,
  enrolledAccount: RewardAccount,
): PersistedWalletState {
  const current = state.personalAccounts.find(
    (entry) => entry.id === enrolledAccount.id,
  );
  if (
    !current ||
    current.providerId !== enrolledAccount.providerId ||
    current.syncMemberKey !== enrolledAccount.syncMemberKey ||
    !samePartnerObservation(
      observedAt,
      originalDeviceEnrollmentRetryAt(current),
    )
  )
    return state;
  return {
    ...state,
    personalAccounts: state.personalAccounts.map((entry) =>
      entry === current
        ? {
            ...entry,
            membershipEnrolled: true,
            pendingMembershipEnrollmentAt: undefined,
          }
        : entry,
    ),
  };
}

export function membershipEnrollmentRequests(
  _ownerId: string,
  _accounts: RewardAccount[],
  _remoteIds: Record<string, string>,
): MembershipEnrollmentRequest[] {
  return [];
}
