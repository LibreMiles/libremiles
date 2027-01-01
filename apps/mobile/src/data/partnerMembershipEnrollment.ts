import type { RewardAccount } from '../types/wallet';
import { isEnrolledMemberKey } from '../loyalty-accounts/partnerMembershipLink';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function remoteAccountId(account: RewardAccount, remoteIds: Record<string, string>): string | null {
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
  remoteIds: Record<string, string>
): string | null {
  return remoteAccountId(account, remoteIds);
}

export function originalDeviceEnrollmentRequest(
  ownerId: string,
  account: RewardAccount,
  remoteIds: Record<string, string>,
  observedAt: string
): MembershipEnrollmentRequest | null {
  if (!UUID_RE.test(ownerId) || !observedAt || account.lastSyncedAt !== observedAt) return null;
  if (account.source !== 'synced' || !isEnrolledMemberKey(account.syncMemberKey)) return null;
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

export function membershipEnrollmentRequests(
  _ownerId: string,
  _accounts: RewardAccount[],
  _remoteIds: Record<string, string>
): MembershipEnrollmentRequest[] {
  return [];
}
