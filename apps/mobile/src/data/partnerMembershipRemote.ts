import { getSupabaseClient } from '../auth/supabase';
import type { PersistedWalletState, RewardAccount } from '../types/wallet';
import {
  isEnrolledMemberKey,
  resolvePartnerSaveState as resolveMatchedPartnerSaveState,
} from '../loyalty-accounts/partnerMembershipLink';
import {
  existingRemoteAccountId,
  originalDeviceEnrollmentRequest,
} from './partnerMembershipEnrollment';

export { membershipEnrollmentRequests, originalDeviceEnrollmentRequest } from './partnerMembershipEnrollment';
export type { MembershipEnrollmentRequest } from './partnerMembershipEnrollment';

export async function enrollOriginalDeviceMembership(
  ownerId: string,
  account: RewardAccount,
  remoteIds: Record<string, string>,
  observedAt: string
): Promise<boolean> {
  const lookup = getSupabaseClient();
  const request = originalDeviceEnrollmentRequest(ownerId, account, remoteIds, observedAt);
  if (!lookup.client || !request) return false;
  const result = await lookup.client.rpc('wallet_enroll_membership', request);
  return !result.error;
}

export async function matchLinkedPartnerMembership(
  ownerId: string,
  accountId: string,
  provider: string,
  identityHash: string
): Promise<boolean> {
  const lookup = getSupabaseClient();
  if (!lookup.client || !isEnrolledMemberKey(identityHash)) return false;
  const result = await lookup.client.rpc('wallet_match_membership', {
    p_owner_id: ownerId,
    p_account_id: accountId,
    p_provider: provider,
    p_identity_hash: identityHash,
  });
  return !result.error && (result.data as { matched?: unknown } | null)?.matched === true;
}

export async function resolvePartnerSaveState(
  state: PersistedWalletState,
  accountId: string | undefined,
  memberKey: string,
  ownerId: string,
  remoteIds: Record<string, string>,
  match: typeof matchLinkedPartnerMembership = matchLinkedPartnerMembership
): Promise<PersistedWalletState | null> {
  return resolveMatchedPartnerSaveState(state, accountId, memberKey, ownerId, async (account, key) => {
    const remoteAccountId = existingRemoteAccountId(account, remoteIds);
    if (!remoteAccountId) return false;
    return match(ownerId, remoteAccountId, account.providerId, key);
  });
}
