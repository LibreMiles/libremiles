import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createDefaultUserWalletState,
  loadUserWalletStateWithStore,
  saveUserWalletStateWithStore,
} from '../data/walletStore';
import {
  parseCloudSnapshot,
  reconcileCloudWalletIntoLocal,
} from '../data/partnerBalanceObservation';
import { applyBritishAirwaysSync } from '../loyalty-accounts/british-airways/sync';
import {
  attachVerifiedPartnerLink,
  canLinkPartnerMembershipOnThisDevice,
  rebaseVerifiedPartnerSave,
  resolvePartnerSaveState,
  walletStateForPartnerSave,
} from '../loyalty-accounts/partnerMembershipLink';
import {
  existingRemoteAccountId,
  membershipEnrollmentRequests,
  originalDeviceEnrollmentRequest,
  originalDeviceEnrollmentRetryAt,
  markOriginalDeviceEnrollmentPending,
  finishOriginalDeviceEnrollment,
  samePartnerObservation,
} from '../data/partnerMembershipEnrollment';
import { disconnectPartnerMembershipOnThisDevice } from '../loyalty-accounts/partnerMembershipLink';
import type { RewardAccount } from '../types/wallet';

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER_OWNER = '22222222-2222-4222-8222-222222222222';
const MEMBER_KEY = 'a'.repeat(64);
const FIRST_TIME = '2026-12-25T08:00:00.000Z';
const SECOND_TIME = '2026-12-25T09:00:00.000Z';

function restoredCopy(overrides: Partial<RewardAccount> = {}): RewardAccount {
  return {
    id: 'cloud-ba',
    programName: 'British Airways Club',
    providerId: 'british-airways',
    category: 'airline',
    balance: 12345,
    unit: 'Avios',
    expiryDate: '2028-04-01',
    expiryConfirmed: true,
    source: 'synced',
    syncStatus: 'stale',
    statusText: 'Cloud copy · View only here',
    updatedAt: FIRST_TIME,
    lastSyncedAt: FIRST_TIME,
    history: [10000, 12345],
    historyEntries: [
      {
        balance: 10000,
        date: '2026-12-01',
        syncedAt: '2026-12-01T08:00:00.000Z',
      },
      { balance: 12345, date: '2026-12-25', syncedAt: FIRST_TIME },
    ],
    membershipEnrolled: true,
    ...overrides,
  };
}

test('a restored copy without an enrolled identity stays view-only and cannot be linked', () => {
  const state = {
    ...createDefaultUserWalletState(OWNER),
    personalAccounts: [restoredCopy({ membershipEnrolled: false })],
  };
  assert.equal(
    canLinkPartnerMembershipOnThisDevice(state.personalAccounts[0]!, OWNER),
    false,
  );
  assert.equal(
    attachVerifiedPartnerLink(state, 'cloud-ba', MEMBER_KEY, OWNER),
    null,
  );
  assert.equal(state.personalAccounts[0]?.syncMemberKey, undefined);
});

test('a server-matched membership links the existing row and keeps history', () => {
  const state = {
    ...createDefaultUserWalletState(OWNER),
    personalAccounts: [restoredCopy()],
  };
  assert.equal(
    canLinkPartnerMembershipOnThisDevice(state.personalAccounts[0]!, OWNER),
    true,
  );
  const linked = attachVerifiedPartnerLink(
    state,
    'cloud-ba',
    MEMBER_KEY,
    OWNER,
  );
  assert.ok(linked);
  assert.equal(linked.personalAccounts.length, 1);
  assert.equal(linked.personalAccounts[0]?.id, 'cloud-ba');
  assert.equal(linked.personalAccounts[0]?.syncMemberKey, MEMBER_KEY);
  assert.deepEqual(linked.personalAccounts[0]?.history, [10000, 12345]);

  const summary = {
    memberId: '12345678',
    balance: 13000,
    tier: 'Gold Guest List' as const,
    expiryDate: '1 April 2028',
  };
  const updated = applyBritishAirwaysSync(
    linked,
    MEMBER_KEY,
    summary,
    'cloud-ba',
    SECOND_TIME,
  );
  assert.ok(updated);
  assert.equal(updated.state.personalAccounts.length, 1);
  assert.equal(updated.account.id, 'cloud-ba');
  assert.equal(updated.account.balance, 13000);
  assert.deepEqual(updated.account.history, [10000, 12345, 13000]);
});

test('client parsing of a restore reply is not treated as membership attestation', () => {
  const parsed = parseCloudSnapshot(
    {
      owner_id: OWNER,
      profile: null,
      accounts: [
        {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          owner_id: OWNER,
          account_name: 'British Airways Club',
          provider: 'british-airways',
          category: 'airline',
          unit: 'Avios',
          balance: 12345,
          source: 'synced',
          balance_origin: 'partner',
          revision: 1,
          membership_enrolled: true,
          identity_hash: MEMBER_KEY,
          membership_id: '12345678',
        },
      ],
      expiries: [],
      balance_history: [],
    },
    OWNER,
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.snapshot.accounts[0]?.membershipEnrolled, true);
  assert.equal('identityHash' in (parsed.snapshot.accounts[0] ?? {}), false);
  assert.equal('membershipId' in (parsed.snapshot.accounts[0] ?? {}), false);
});

test('program name or balance alone never establishes membership identity', () => {
  const state = {
    ...createDefaultUserWalletState(OWNER),
    personalAccounts: [
      restoredCopy({
        membershipEnrolled: false,
        programName: 'British Airways Club',
        balance: 12345,
      }),
    ],
  };
  assert.equal(
    attachVerifiedPartnerLink(state, 'cloud-ba', MEMBER_KEY, OWNER),
    null,
  );
});

test('linking refuses an ownership change and does not create a duplicate row', () => {
  const state = {
    ...createDefaultUserWalletState(OWNER),
    personalAccounts: [restoredCopy()],
  };
  assert.equal(
    attachVerifiedPartnerLink(state, 'cloud-ba', MEMBER_KEY, OTHER_OWNER),
    null,
  );

  const alreadyLinked = attachVerifiedPartnerLink(
    state,
    'cloud-ba',
    MEMBER_KEY,
    OWNER,
  )!;
  const duplicateAttempt = {
    ...alreadyLinked,
    personalAccounts: [
      ...alreadyLinked.personalAccounts,
      restoredCopy({ id: 'cloud-ba-copy', membershipEnrolled: true }),
    ],
  };
  assert.equal(
    attachVerifiedPartnerLink(
      duplicateAttempt,
      'cloud-ba-copy',
      MEMBER_KEY,
      OWNER,
    ),
    null,
  );
  assert.equal(duplicateAttempt.personalAccounts.length, 2);
});

test('original-device enrollment binds the fresh observation to the canonical row', () => {
  const linked: RewardAccount = {
    ...restoredCopy({
      id: 'local-ba',
      syncMemberKey: MEMBER_KEY,
      membershipId: '12345678',
      lastSyncedAt: SECOND_TIME,
    }),
  };
  const request = originalDeviceEnrollmentRequest(
    OWNER,
    linked,
    {
      'local-ba': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    },
    SECOND_TIME,
  );
  assert.deepEqual(request, {
    p_owner_id: OWNER,
    p_account_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    p_provider: 'british-airways',
    p_identity_hash: MEMBER_KEY,
    p_observed_at: SECOND_TIME,
  });
  assert.equal(JSON.stringify(request).includes('12345678'), false);
  assert.equal(JSON.stringify(request).includes('cookie'), false);
  assert.equal(JSON.stringify(request).includes('session'), false);
});

test('a cloud restore cycle does not enroll memberships from cached local keys', () => {
  const linked: RewardAccount = {
    ...restoredCopy({
      id: 'local-ba',
      syncMemberKey: MEMBER_KEY,
      lastSyncedAt: FIRST_TIME,
    }),
  };
  const restored = restoredCopy({ membershipEnrolled: false });
  assert.deepEqual(
    membershipEnrollmentRequests(OWNER, [linked, restored], {
      'local-ba': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    }),
    [],
  );
  assert.equal(
    originalDeviceEnrollmentRequest(
      OWNER,
      linked,
      {
        'local-ba': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
      FIRST_TIME,
    )?.p_observed_at,
    FIRST_TIME,
  );
  assert.equal(
    originalDeviceEnrollmentRequest(
      OWNER,
      restored,
      {
        'cloud-ba': 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      },
      FIRST_TIME,
    ),
    null,
  );
});

test('a second concurrent link cannot attach the same membership to another row', () => {
  const first = attachVerifiedPartnerLink(
    {
      ...createDefaultUserWalletState(OWNER),
      personalAccounts: [restoredCopy()],
    },
    'cloud-ba',
    MEMBER_KEY,
    OWNER,
  )!;
  const raced = {
    ...first,
    personalAccounts: [
      ...first.personalAccounts,
      restoredCopy({ id: 'cloud-ba-raced' }),
    ],
  };
  assert.equal(
    walletStateForPartnerSave(raced, 'cloud-ba-raced', MEMBER_KEY, OWNER),
    null,
  );
  assert.equal(
    raced.personalAccounts.filter(
      (account) => account.syncMemberKey === MEMBER_KEY,
    ).length,
    1,
  );
});

test('a failed server match leaves the restored row view-only and does not create a new row', async () => {
  const state = {
    ...createDefaultUserWalletState(OWNER),
    personalAccounts: [restoredCopy()],
  };
  const refused = await resolvePartnerSaveState(
    state,
    'cloud-ba',
    MEMBER_KEY,
    OWNER,
    async () => false,
  );
  assert.equal(refused, null);
  assert.equal(state.personalAccounts.length, 1);
  assert.equal(state.personalAccounts[0]?.syncMemberKey, undefined);

  const linked = await resolvePartnerSaveState(
    state,
    'cloud-ba',
    MEMBER_KEY,
    OWNER,
    async () => true,
  );
  assert.ok(linked);
  assert.equal(linked.personalAccounts.length, 1);
  assert.equal(linked.personalAccounts[0]?.id, 'cloud-ba');
  assert.equal(linked.personalAccounts[0]?.syncMemberKey, MEMBER_KEY);
});

test('a local disconnect clears this device link without deleting the cloud row', () => {
  const linked = attachVerifiedPartnerLink(
    {
      ...createDefaultUserWalletState(OWNER),
      personalAccounts: [restoredCopy()],
    },
    'cloud-ba',
    MEMBER_KEY,
    OWNER,
  )!;
  const disconnected = disconnectPartnerMembershipOnThisDevice(
    linked,
    'cloud-ba',
    OWNER,
  );
  assert.ok(disconnected);
  assert.equal(disconnected.personalAccounts.length, 1);
  assert.equal(disconnected.personalAccounts[0]?.id, 'cloud-ba');
  assert.equal(disconnected.personalAccounts[0]?.syncMemberKey, undefined);
  assert.equal(disconnected.personalAccounts[0]?.membershipEnrolled, true);
  assert.deepEqual(disconnected.personalAccounts[0]?.history, [10000, 12345]);
  assert.equal(disconnected.pendingWalletRemovals?.length ?? 0, 0);
  assert.equal(
    disconnectPartnerMembershipOnThisDevice(linked, 'cloud-ba', OTHER_OWNER),
    null,
  );
});

test('linking a restored copy does not copy partner cookies or session material', () => {
  const linked = attachVerifiedPartnerLink(
    {
      ...createDefaultUserWalletState(OWNER),
      personalAccounts: [restoredCopy()],
    },
    'cloud-ba',
    MEMBER_KEY,
    OWNER,
  )!;
  const account = linked.personalAccounts[0]!;
  assert.equal('cookie' in account, false);
  assert.equal('cookies' in account, false);
  assert.equal('session' in account, false);
  assert.equal('partnerSession' in account, false);
  assert.equal(account.membershipId, undefined);
  assert.equal(account.enrolledMemberKey, undefined);
});

test('original-device relink verifies the mapped remote row and preserves a concurrent unrelated edit', async () => {
  const localId = 'british-airways-local';
  const remoteId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const target = restoredCopy({ id: localId });
  const other = restoredCopy({
    id: 'qatar-local',
    providerId: 'qatar-airways',
  });
  const original = {
    ...createDefaultUserWalletState(OWNER),
    personalAccounts: [target, other],
  };
  assert.equal(existingRemoteAccountId(target, {}), null);
  const verified = await resolvePartnerSaveState(
    original,
    localId,
    MEMBER_KEY,
    OWNER,
    async (entry) => {
      assert.equal(
        existingRemoteAccountId(entry, { [localId]: remoteId }),
        remoteId,
      );
      return true;
    },
  );
  assert.ok(verified);
  const concurrentEdit = { ...other, balance: 28_000 };
  const latest = {
    ...original,
    savedFeedIds: ['saved-while-linking'],
    personalAccounts: [target, concurrentEdit],
  };
  const rebased = rebaseVerifiedPartnerSave(
    original,
    verified,
    latest,
    localId,
    'british-airways',
    MEMBER_KEY,
    OWNER,
  );
  assert.ok(rebased);
  assert.equal(rebased.personalAccounts[0]?.id, localId);
  assert.equal(rebased.personalAccounts[0]?.syncMemberKey, MEMBER_KEY);
  assert.deepEqual(rebased.personalAccounts[0]?.history, target.history);
  assert.equal(rebased.personalAccounts[1], concurrentEdit);
  assert.equal(rebased.savedFeedIds, latest.savedFeedIds);
});

test('a partner save aborts instead of restoring a removed or changed row', async () => {
  const row = restoredCopy();
  const original = {
    ...createDefaultUserWalletState(OWNER),
    personalAccounts: [row],
  };
  const verified = await resolvePartnerSaveState(
    original,
    row.id,
    MEMBER_KEY,
    OWNER,
    async () => true,
  );
  assert.ok(verified);
  for (const current of [
    { ...original, personalAccounts: [] },
    { ...original, personalAccounts: [{ ...row, balance: 28_000 }] },
    { ...original, ownerUserId: OTHER_OWNER },
  ]) {
    assert.equal(
      rebaseVerifiedPartnerSave(
        original,
        verified,
        current,
        row.id,
        'british-airways',
        MEMBER_KEY,
        OWNER,
      ),
      null,
    );
  }
  const empty = { ...original, personalAccounts: [] };
  assert.equal(
    rebaseVerifiedPartnerSave(
      empty,
      empty,
      original,
      undefined,
      'british-airways',
      MEMBER_KEY,
      OWNER,
    ),
    null,
  );
});

test('pending enrollment survives a restart and matches equivalent Postgres timestamps', async () => {
  const previous = createDefaultUserWalletState(OWNER);
  const localObservation = '2027-01-02T04:00:00.123Z';
  const restoredObservation = '2027-01-02T09:30:00.123000+05:30';
  const account = restoredCopy({
    id: 'local-original',
    membershipEnrolled: false,
    syncMemberKey: MEMBER_KEY,
    lastSyncedAt: localObservation,
  });
  const next = { ...previous, personalAccounts: [account] };
  const pending = markOriginalDeviceEnrollmentPending(previous, next, account);
  const ownerStore = new Map<string, string>();
  const storage = {
    async getItem(key: string) {
      return ownerStore.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      ownerStore.set(key, value);
    },
  };
  assert.equal(
    await saveUserWalletStateWithStore(OWNER, pending, storage).then(
      ({ ok }) => ok,
    ),
    true,
  );
  assert.deepEqual(
    (await loadUserWalletStateWithStore(OTHER_OWNER, storage)).state
      .personalAccounts,
    [],
  );
  const fromDisk = (await loadUserWalletStateWithStore(OWNER, storage)).state;
  const remoteId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const mapping = { 'local-original': remoteId };
  const parsed = parseCloudSnapshot(
    {
      owner_id: OWNER,
      profile: null,
      accounts: [
        {
          id: remoteId,
          owner_id: OWNER,
          account_name: account.programName,
          provider: account.providerId,
          category: account.category,
          unit: account.unit,
          balance: account.balance,
          source: 'synced',
          balance_origin: 'partner',
          revision: 1,
          last_partner_sync_at: restoredObservation,
          membership_enrolled: false,
        },
      ],
      expiries: [],
      balance_history: [],
    },
    OWNER,
  );
  assert.ok(parsed.ok);
  const reconciledState = reconcileCloudWalletIntoLocal(
    fromDisk,
    parsed.snapshot,
    mapping,
    new Set(),
    false,
  );
  const reconciled = reconciledState.personalAccounts[0]!;
  assert.equal(reconciled.lastSyncedAt, restoredObservation);
  const observedAt = originalDeviceEnrollmentRetryAt(reconciled);
  assert.equal(observedAt, localObservation);
  assert.equal(
    originalDeviceEnrollmentRequest(OWNER, reconciled, mapping, observedAt!)
      ?.p_observed_at,
    localObservation,
  );
  assert.equal(
    disconnectPartnerMembershipOnThisDevice(
      reconciledState,
      reconciled.id,
      OWNER,
    ),
    null,
  );
  const confirmed = finishOriginalDeviceEnrollment(
    reconciledState,
    observedAt!,
    reconciled,
  );
  assert.equal(confirmed.personalAccounts[0]?.membershipEnrolled, true);
  assert.equal(
    originalDeviceEnrollmentRetryAt(confirmed.personalAccounts[0]!),
    undefined,
  );
  assert.ok(
    disconnectPartnerMembershipOnThisDevice(confirmed, reconciled.id, OWNER),
  );
  assert.equal(
    originalDeviceEnrollmentRetryAt({
      ...reconciled,
      lastSyncedAt: '2027-01-02T04:00:00.124Z',
    }),
    undefined,
  );
  assert.equal(
    samePartnerObservation(localObservation, '2027-01-02T04:00:00.123001Z'),
    false,
  );
  assert.equal(samePartnerObservation('2027-01-02', '2027-01-02'), false);
});

test('stale enrollment completion cannot bless a newer observation or a replacement link', () => {
  const account = restoredCopy({
    id: 'local-original',
    membershipEnrolled: false,
    syncMemberKey: MEMBER_KEY,
    lastSyncedAt: SECOND_TIME,
    pendingMembershipEnrollmentAt: SECOND_TIME,
  });
  const state = {
    ...createDefaultUserWalletState(OWNER),
    personalAccounts: [account],
  };
  assert.equal(
    finishOriginalDeviceEnrollment(state, FIRST_TIME, account),
    state,
  );
  assert.equal(
    finishOriginalDeviceEnrollment(state, SECOND_TIME, {
      ...account,
      syncMemberKey: 'b'.repeat(64),
    }),
    state,
  );
});
