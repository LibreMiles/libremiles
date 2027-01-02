import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptCloudWalletNotice,
  type CloudWalletTransport,
  dismissCloudConflict,
  enqueueCloudAccountDelete,
  enqueueCloudAccountUpsert,
  enqueueCloudBalanceObservation,
  enqueueCloudProfileUpdate,
  enqueueMissingLocalAccounts,
  getCloudWalletStatus,
  getExistingCloudAccountMapping,
  reapplyCloudConflict,
  remoteIdForLocalAccount,
  runCloudWallet,
  WALLET_CLOUD_NOTICE,
} from '../data/cloudWallet';
import type { RewardAccount } from '../types/wallet';
import {
  createDefaultUserWalletState,
  type KeyValueStore,
  sanitizeUserWalletState,
} from '../data/walletStore';
import { reconcileCloudWalletIntoLocal } from '../data/partnerBalanceObservation';

const OWNER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OWNER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const T1 = '2026-12-17T10:00:00.000Z';
const T2 = '2026-12-18T15:30:00.000Z';
const T3 = '2026-12-19T09:00:00.000Z';
const NOW = Date.parse('2026-12-19T12:00:00.000Z');

function memoryStore(): KeyValueStore & { dump(): Map<string, string> } {
  const items = new Map<string, string>();
  return {
    async getItem(key) {
      return items.get(key) ?? null;
    },
    async setItem(key, value) {
      items.set(key, value);
    },
    dump: () => items,
  };
}

function ids(prefix: string): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `${prefix}${n.toString(16).padStart(12, '0')}`;
  };
}

function restoredAccount(
  id: string,
  balance: number,
  observedAt: string | null,
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    owner_id: OWNER_A,
    account_name: 'Air India Maharaja Club',
    provider: 'air-india',
    category: 'airline',
    unit: 'Points',
    balance,
    tier: 'Silver',
    source: 'synced',
    balance_origin: 'partner',
    last_partner_sync_at: observedAt,
    tombstone_at: null,
    revision: 1,
    ...extra,
  };
}

test('cloud wallet notice is explicit and blocks ids, queue, and restore', async () => {
  assert.match(WALLET_CLOUD_NOTICE, /member IDs/);
  const store = memoryStore();
  const randomA = ids('11111111-1111-4111-8111-');
  const denied = await remoteIdForLocalAccount(
    store,
    OWNER_A,
    'local-account',
    randomA,
  );
  assert.equal(denied.ok, false);
  const queued = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'local-account',
      accountName: 'Air India Maharaja Club',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      balance: 200,
      observedAt: T2,
      enqueuedAt: T2,
    },
    randomA,
  );
  assert.equal(queued.ok, false);
  const calls: string[] = [];
  const transport: CloudWalletTransport = {
    async restore() {
      calls.push('restore');
      return { data: null, error: null };
    },
    async writeAccount() {
      calls.push('write');
      return { data: null, error: null };
    },
  };
  const ran = await runCloudWallet(store, transport, OWNER_A, NOW);
  assert.equal(ran.ok, false);
  assert.equal(ran.restored, false);
  assert.deepEqual(calls, []);
  assert.equal(store.dump().size, 0);
});

test('remote account ids are random, stable, and scoped to the owner', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  await acceptCloudWalletNotice(store, OWNER_B, T1);
  const randomA = ids('11111111-1111-4111-8111-');
  const randomB = ids('22222222-2222-4222-8222-');
  const first = await remoteIdForLocalAccount(
    store,
    OWNER_A,
    'shared-local-id',
    randomA,
  );
  const again = await remoteIdForLocalAccount(
    store,
    OWNER_A,
    'shared-local-id',
    randomA,
  );
  const otherOwner = await remoteIdForLocalAccount(
    store,
    OWNER_B,
    'shared-local-id',
    randomB,
  );
  assert.equal(first.ok && again.ok && otherOwner.ok, true);
  if (!first.ok || !again.ok || !otherOwner.ok) return;
  assert.equal(first.remoteAccountId, again.remoteAccountId);
  assert.notEqual(first.remoteAccountId, otherOwner.remoteAccountId);
  const reloaded = await remoteIdForLocalAccount(
    memoryStoreFrom(store),
    OWNER_A,
    'shared-local-id',
    ids('33333333-3333-4333-8333-'),
  );
  assert.equal(reloaded.ok && reloaded.remoteAccountId, first.remoteAccountId);
});

test('membership relink reads only an existing, owner-scoped cloud account mapping', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  await acceptCloudWalletNotice(store, OWNER_B, T1);
  const initial = new Map(store.dump());
  assert.equal(
    await getExistingCloudAccountMapping(store, OWNER_A, 'original-local'),
    undefined,
  );
  assert.deepEqual(store.dump(), initial);
  const saved = await remoteIdForLocalAccount(
    store,
    OWNER_A,
    'original-local',
    ids('11111111-1111-4111-8111-'),
  );
  assert.ok(saved.ok);
  assert.equal(
    await getExistingCloudAccountMapping(
      memoryStoreFrom(store),
      OWNER_A,
      'original-local',
    ),
    saved.remoteAccountId,
  );
  assert.equal(
    await getExistingCloudAccountMapping(store, OWNER_B, 'original-local'),
    undefined,
  );
});

test('first restore runs before writes and a failed restore keeps the queue', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('11111111-1111-4111-8111-');
  const queued = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'local-account',
      accountName: 'Air India Maharaja Club',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      balance: 200,
      observedAt: T2,
      enqueuedAt: T3,
    },
    randomA,
  );
  assert.equal(queued.ok, true);
  const calls: string[] = [];
  const failing: CloudWalletTransport = {
    async restore(ownerId) {
      calls.push(`restore:${ownerId}`);
      return {
        data: null,
        error: { message: 'restore unavailable', code: '08006' },
      };
    },
    async writeAccount() {
      calls.push('write');
      return { data: {}, error: null };
    },
  };
  const failed = await runCloudWallet(store, failing, OWNER_A, NOW);
  assert.equal(failed.ok, false);
  assert.equal(failed.error, 'restore unavailable');
  assert.deepEqual(calls, [`restore:${OWNER_A}`]);

  const writes: Array<Record<string, unknown>> = [];
  const recovering: CloudWalletTransport = {
    async restore(ownerId) {
      calls.push(`restore:${ownerId}`);
      const remoteId = queued.ok ? queued.job.remoteAccountId : '';
      return {
        data: {
          owner_id: OWNER_A,
          accounts: [restoredAccount(remoteId, 100, T1)],
        },
        error: null,
      };
    },
    async writeAccount(args) {
      writes.push(args);
      return {
        data: { balance_observation: { applied: true, reason: 'newer' } },
        error: null,
      };
    },
  };
  const ran = await runCloudWallet(store, recovering, OWNER_A, NOW);
  assert.equal(ran.ok, true);
  assert.equal(ran.outcomes[0]?.applied, true);
  assert.equal(writes.length, 1);
  assert.equal(calls.filter((call) => call.startsWith('restore')).length, 2);
  const second = await runCloudWallet(store, recovering, OWNER_A, NOW);
  assert.equal(second.ok, true);
  // Always refreshes before replay so cross-device deletions are respected.
  assert.equal(calls.filter((call) => call.startsWith('restore')).length, 3);
});

test('queued observations follow observed time, not upload order, and keep conflicts', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('11111111-1111-4111-8111-');
  const later = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'local-account',
      accountName: 'Renamed locally',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      tier: 'Gold',
      balance: 300,
      observedAt: T3,
      enqueuedAt: T2,
    },
    randomA,
  );
  const earlier = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'local-account',
      accountName: 'Renamed locally',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      tier: 'Gold',
      balance: 200,
      observedAt: T2,
      enqueuedAt: T3,
    },
    randomA,
  );
  assert.equal(later.ok && earlier.ok, true);
  if (!later.ok || !earlier.ok) return;
  assert.equal(later.job.remoteAccountId, earlier.job.remoteAccountId);
  const observed: string[] = [];
  const transport: CloudWalletTransport = {
    async restore() {
      return {
        data: {
          owner_id: OWNER_A,
          accounts: [
            restoredAccount(later.job.remoteAccountId, 100, T1, {
              account_name: 'Server name',
              tier: 'Silver',
            }),
          ],
        },
        error: null,
      };
    },
    async writeAccount(args) {
      const account = args.p_account as {
        observed_at?: string;
        balance?: number;
        account_name?: string;
        partner_balance_observation?: boolean;
      };
      if (account.partner_balance_observation) {
        observed.push(`${account.observed_at}:${account.balance}`);
        assert.equal(account.account_name, undefined);
      }
      assert.equal('membershipId' in account, false);
      return { data: {}, error: null };
    },
  };
  const ran = await runCloudWallet(store, transport, OWNER_A, NOW);
  assert.equal(ran.ok, true);
  assert.deepEqual(observed, [`${T2}:200`, `${T3}:300`]);
});

test('a fresh partner observation carries supported tier and month expiry in observed-time order', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('11111111-1111-4111-8111-');
  const later = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'local-account',
      accountName: 'Air India Maharaja Club',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      tier: 'Gold',
      balance: 300,
      pointsExpiry: { amount: 400, month: 11, year: 2030 },
      observedAt: T3,
      enqueuedAt: T2,
    },
    randomA,
  );
  const earlier = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'local-account',
      accountName: 'Air India Maharaja Club',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      tier: 'Silver',
      balance: 200,
      pointsExpiry: { amount: 200, month: 10, year: 2030 },
      observedAt: T2,
      enqueuedAt: T3,
    },
    randomA,
  );
  assert.equal(later.ok && earlier.ok, true);
  if (!later.ok || !earlier.ok) return;

  const writes: Array<{
    observedAt?: string;
    tier?: unknown;
    month?: unknown;
    year?: unknown;
  }> = [];
  let current = restoredAccount(later.job.remoteAccountId, 100, T1, {
    account_name: 'Air India Maharaja Club',
    tier: 'Silver',
  });
  let currentExpiries: Record<string, unknown>[] = [];
  const transport: CloudWalletTransport = {
    async restore() {
      return {
        data: {
          owner_id: OWNER_A,
          accounts: [current],
          expiries: currentExpiries,
          balance_history: [],
        },
        error: null,
      };
    },
    async writeAccount(args) {
      const account = args.p_account as {
        observed_at?: string;
        last_partner_sync_at?: string;
        tier?: unknown;
        balance?: number;
      };
      const expiry = Array.isArray(args.p_expiries)
        ? (args.p_expiries[0] as {
            expiry_month?: unknown;
            expiry_year?: unknown;
          })
        : undefined;
      writes.push({
        observedAt: account.observed_at ?? account.last_partner_sync_at,
        tier: account.tier,
        month: expiry?.expiry_month,
        year: expiry?.expiry_year,
      });
      current = restoredAccount(
        later.job.remoteAccountId,
        typeof account.balance === 'number' ? account.balance : current.balance,
        account.observed_at ??
          account.last_partner_sync_at ??
          current.last_partner_sync_at,
        {
          account_name: 'Air India Maharaja Club',
          tier: typeof account.tier === 'string' ? account.tier : current.tier,
          revision: current.revision + 1,
        },
      );
      if (expiry) {
        currentExpiries = [
          {
            id: later.job.remoteAccountId,
            owner_id: OWNER_A,
            account_id: later.job.remoteAccountId,
            amount: 400,
            unit: 'Points',
            expiry_month: expiry.expiry_month,
            expiry_year: expiry.expiry_year,
            expires_on: null,
            confirmed: true,
          },
        ];
      }
      return {
        data: {
          account: current,
          expiries: currentExpiries,
          balance_history: [],
        },
        error: null,
      };
    },
  };
  const ran = await runCloudWallet(store, transport, OWNER_A, NOW);
  assert.equal(ran.ok, true);
  assert.deepEqual(
    writes
      .filter((write) => write.tier == null && write.month == null)
      .map((write) => write.observedAt),
    [T2, T3],
  );
  assert.equal(
    writes.some(
      (write) =>
        write.tier === 'Gold' && write.month === 11 && write.year === 2030,
    ),
    true,
  );
});

test('tombstones and manual balances are not written, and RPC errors stay queued', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('11111111-1111-4111-8111-');
  const queued = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'local-account',
      accountName: 'Air India Maharaja Club',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      balance: 900,
      observedAt: T3,
      enqueuedAt: T3,
    },
    randomA,
  );
  assert.equal(queued.ok, true);
  if (!queued.ok) return;
  let writes = 0;
  const tombstoned = await runCloudWallet(
    store,
    {
      async restore() {
        return {
          data: {
            owner_id: OWNER_A,
            accounts: [
              restoredAccount(queued.job.remoteAccountId, 100, T1, {
                tombstone_at: T2,
              }),
            ],
          },
          error: null,
        };
      },
      async writeAccount() {
        writes += 1;
        return { data: {}, error: null };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(tombstoned.ok, true);
  assert.equal(tombstoned.outcomes[0]?.reason, 'tombstone');
  assert.equal(tombstoned.outcomes[0]?.error, null);
  assert.equal(writes, 0);

  const manualStore = memoryStore();
  await acceptCloudWalletNotice(manualStore, OWNER_A, T1);
  const manualIds = ids('44444444-4444-4444-8444-');
  const manualJob = await enqueueCloudBalanceObservation(
    manualStore,
    OWNER_A,
    {
      localAccountId: 'local-account',
      accountName: 'Air India Maharaja Club',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      balance: 50,
      observedAt: T2,
      enqueuedAt: T2,
    },
    manualIds,
  );
  assert.equal(manualJob.ok, true);
  if (!manualJob.ok) return;
  const manual = await runCloudWallet(
    manualStore,
    {
      async restore() {
        return {
          data: {
            owner_id: OWNER_A,
            accounts: [
              restoredAccount(manualJob.job.remoteAccountId, 80, T1, {
                balance_origin: 'manual',
              }),
            ],
          },
          error: null,
        };
      },
      async writeAccount() {
        throw new Error('manual balance must not be written');
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(manual.outcomes[0]?.reason, 'manual_ambiguous');

  const errorStore = memoryStore();
  await acceptCloudWalletNotice(errorStore, OWNER_A, T1);
  const errorIds = ids('55555555-5555-4555-8555-');
  const errorJob = await enqueueCloudBalanceObservation(
    errorStore,
    OWNER_A,
    {
      localAccountId: 'local-account',
      accountName: 'Air India Maharaja Club',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      balance: 200,
      observedAt: T2,
      enqueuedAt: T2,
    },
    errorIds,
  );
  assert.equal(errorJob.ok, true);
  const failed = await runCloudWallet(
    errorStore,
    {
      async restore() {
        return { data: { owner_id: OWNER_A, accounts: [] }, error: null };
      },
      async writeAccount() {
        return {
          data: null,
          error: {
            message: 'wallet account id is not available',
            code: '42501',
          },
        };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(failed.ok, false);
  assert.equal(failed.error, 'wallet account id is not available');
  const raw = await errorStore.getItem(
    `libremiles.wallet.cloud.v1:${encodeURIComponent(OWNER_A)}`,
  );
  const persisted = JSON.parse(raw ?? '{}') as {
    jobs: Array<{ lastError: string | null }>;
  };
  assert.equal(persisted.jobs.length, 1);
  assert.equal(
    persisted.jobs[0]?.lastError,
    'wallet account id is not available',
  );
});

test('refresh before replay catches cross-device deletion after a previous restore and keeps queue on refresh failure', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('66666666-6666-4666-8666-');
  const firstRunJob = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'local-1',
      accountName: 'Air India',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      balance: 150,
      observedAt: T2,
      enqueuedAt: T2,
    },
    randomA,
  );
  assert.equal(firstRunJob.ok, true);
  if (!firstRunJob.ok) return;
  const remoteId = firstRunJob.job.remoteAccountId;

  // First restore sees active account.
  const firstRun = await runCloudWallet(
    store,
    {
      async restore() {
        return {
          data: {
            owner_id: OWNER_A,
            accounts: [restoredAccount(remoteId, 100, T1)],
          },
          error: null,
        };
      },
      async writeAccount() {
        return { data: {}, error: null };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(firstRun.ok, true);

  // Queue another observation later.
  const secondJob = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'local-1',
      accountName: 'Air India',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      balance: 400,
      observedAt: T3,
      enqueuedAt: T3,
    },
    randomA,
  );
  assert.equal(secondJob.ok, true);

  // Refresh fails: queued work stays intact and no writes occur.
  let writes = 0;
  const failedRefresh = await runCloudWallet(
    store,
    {
      async restore() {
        return { data: null, error: { message: 'offline', code: '08006' } };
      },
      async writeAccount() {
        writes += 1;
        return { data: {}, error: null };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(failedRefresh.ok, false);
  assert.equal(writes, 0);
  assert.equal(failedRefresh.pendingLocalAccountIds.length, 1);

  // Another device deleted the account: refresh returns tombstone, so second observation is NOT written.
  const tombstonedRefresh = await runCloudWallet(
    store,
    {
      async restore() {
        return {
          data: {
            owner_id: OWNER_A,
            accounts: [
              restoredAccount(remoteId, 150, T2, { tombstone_at: T3 }),
            ],
          },
          error: null,
        };
      },
      async writeAccount() {
        writes += 1;
        return { data: {}, error: null };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(tombstonedRefresh.ok, true);
  assert.equal(tombstonedRefresh.outcomes[0]?.reason, 'tombstone');
  assert.equal(writes, 0);
});

test('concurrent enqueues are serialized and never drop jobs', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('77777777-7777-4777-8777-');
  const results = await Promise.all([
    enqueueCloudBalanceObservation(
      store,
      OWNER_A,
      {
        localAccountId: 'acc-1',
        accountName: 'Air India',
        provider: 'air-india',
        category: 'airline',
        unit: 'Points',
        balance: 100,
        observedAt: T1,
        enqueuedAt: T1,
      },
      randomA,
    ),
    enqueueCloudBalanceObservation(
      store,
      OWNER_A,
      {
        localAccountId: 'acc-2',
        accountName: 'IndiGo',
        provider: 'indigo',
        category: 'airline',
        unit: 'Points',
        balance: 200,
        observedAt: T2,
        enqueuedAt: T2,
      },
      randomA,
    ),
  ]);
  assert.equal(
    results.every((r) => r.ok),
    true,
  );
  const status = await getCloudWalletStatus(store, OWNER_A);
  assert.equal(status.ok && status.status.pendingCount, 2);
});

test('session fencing stops in-flight run without settling queued work', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('88888888-8888-4888-8888-');
  const queued = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'acc-1',
      accountName: 'Air India',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      balance: 200,
      observedAt: T2,
      enqueuedAt: T2,
    },
    randomA,
  );
  assert.equal(queued.ok, true);
  let active = true;
  let writes = 0;
  const fenced = await runCloudWallet(
    store,
    {
      async restore() {
        active = false;
        return { data: { owner_id: OWNER_A, accounts: [] }, error: null };
      },
      async writeAccount() {
        writes += 1;
        return { data: {}, error: null };
      },
    },
    OWNER_A,
    NOW,
    { isCurrentSession: () => active },
  );
  assert.equal(fenced.fenced, true);
  assert.equal(writes, 0);
  const status = await getCloudWalletStatus(store, OWNER_A);
  assert.equal(status.ok && status.status.pendingCount, 1);
});

test('manual upsert conflict keeps cloud value, strips private fields, and supports reapply', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('99999999-9999-4999-8999-');
  const account: RewardAccount = {
    id: 'manual-1',
    programName: 'My Renamed Program',
    providerId: 'custom',
    category: 'other',
    balance: 5000,
    unit: 'Points',
    expiryDate: '2027-03-31',
    expiryConfirmed: true,
    source: 'manual',
    membershipId: 'SECRET-MEMBER-ID',
    pendingMembershipEnrollmentAt: T2,
    syncMemberKey: 'a'.repeat(64),
    membershipEnrolled: true,
    syncStatus: 'manual',
    statusText: 'Manual',
    updatedAt: T2,
    historyEntries: [{ balance: 5000, date: '2026-12-18' }],
  };
  const queued = await enqueueCloudAccountUpsert(
    store,
    OWNER_A,
    {
      localAccountId: account.id,
      account,
      enqueuedAt: T2,
      expectedRevision: 1,
    },
    randomA,
  );
  assert.equal(queued.ok, true);
  if (!queued.ok) return;

  // Verify private fields are stripped from durable outbox.
  assert.equal('membershipId' in queued.job.account, false);
  assert.equal('syncMemberKey' in queued.job.account, false);
  assert.equal('enrolledMemberKey' in queued.job.account, false);
  assert.equal('membershipEnrolled' in queued.job.account, false);
  assert.equal('pendingMembershipEnrollmentAt' in queued.job.account, false);

  const remoteId = queued.job.remoteAccountId;
  const conflictRun = await runCloudWallet(
    store,
    {
      async restore() {
        return {
          data: {
            owner_id: OWNER_A,
            accounts: [
              restoredAccount(remoteId, 6000, T2, {
                revision: 2,
                source: 'manual',
                balance_origin: 'manual',
                account_name: 'Cloud Name',
              }),
            ],
          },
          error: null,
        };
      },
      async writeAccount() {
        return {
          data: null,
          error: { code: '40001', message: 'wallet revision conflict' },
        };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(conflictRun.ok, true);
  assert.equal(conflictRun.conflicts.length, 1);
  assert.equal(conflictRun.conflicts[0]?.kind, 'account_upsert');

  const conflictId = conflictRun.conflicts[0]!.id;
  const reapplied = await reapplyCloudConflict(
    store,
    OWNER_A,
    conflictId,
    T3,
    randomA,
  );
  assert.equal(reapplied.ok, true);

  let seenRevision: unknown = null;
  const retryRun = await runCloudWallet(
    store,
    {
      async restore() {
        return {
          data: {
            owner_id: OWNER_A,
            accounts: [
              restoredAccount(remoteId, 6000, T2, {
                revision: 2,
                source: 'manual',
                balance_origin: 'manual',
                account_name: 'Cloud Name',
              }),
            ],
          },
          error: null,
        };
      },
      async writeAccount(args) {
        seenRevision = args.p_expected_revision;
        return { data: { account: { revision: 3 } }, error: null };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(retryRun.ok, true);
  assert.equal(seenRevision, 2);
  assert.equal(retryRun.conflicts.length, 0);

  // Dismissing a nonexistent conflict is harmless and returns ok: true for real dismissals.
  const dismissed = await dismissCloudConflict(store, OWNER_A, conflictId);
  assert.equal(dismissed.ok, true);
});

test('account delete tombstones safely', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('aaaaaaaa-1111-4111-8111-');

  // Account delete against a remote account that is never uploaded settles cleanly.
  const delNever = await enqueueCloudAccountDelete(
    store,
    OWNER_A,
    {
      localAccountId: 'local-never-uploaded',
      enqueuedAt: T3,
    },
    randomA,
  );
  assert.equal(delNever.ok, true);
  const ranDel = await runCloudWallet(
    store,
    {
      async restore() {
        return { data: { owner_id: OWNER_A, accounts: [] }, error: null };
      },
      async writeAccount() {
        return { data: {}, error: null };
      },
      async deleteAccount() {
        throw new Error(
          'deleteAccount must not be called for never-uploaded account',
        );
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(ranDel.ok, true);
  assert.equal(ranDel.outcomes[0]?.reason, 'missing');
});

test('British Airways expiry retries preserve the accepted observation and remote history ids', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('aaaaaaaa-1111-4111-8111-');
  const queued = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'ba',
      accountName: 'British Airways Club',
      provider: 'british-airways',
      category: 'airline',
      unit: 'Avios',
      balance: 750,
      observedAt: T3,
      enqueuedAt: T3,
      expiryDate: '2029-11-12',
    },
    randomA,
  );
  assert.ok(queued.ok);
  const remoteId = queued.job.remoteAccountId;
  const historyId = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
  let observed = false;
  let expirySaved = false;
  let observationWrites = 0;
  let expiryWrites = 0;
  const transport: CloudWalletTransport = {
    async restore() {
      return {
        data: {
          owner_id: OWNER_A,
          accounts: [
            restoredAccount(
              remoteId,
              observed ? 750 : 500,
              observed ? T3 : T2,
              {
                provider: 'british-airways',
                account_name: 'British Airways Club',
                unit: 'Avios',
                revision: expirySaved ? 3 : observed ? 2 : 1,
              },
            ),
          ],
          balance_history: observed
            ? [
                {
                  id: historyId,
                  owner_id: OWNER_A,
                  account_id: remoteId,
                  balance: 750,
                  balance_date: T3.slice(0, 10),
                  observed_at: T3,
                  ordinal: 0,
                  revision: 1,
                  tombstone_at: null,
                },
              ]
            : [],
        },
        error: null,
      };
    },
    async writeAccount(args) {
      const account = args.p_account as Record<string, unknown>;
      if (account.partner_balance_observation) {
        observationWrites += 1;
        observed = true;
      } else {
        expiryWrites += 1;
        assert.equal(args.p_expected_revision, 2);
        assert.equal(account.balance, 750);
        assert.equal(account.last_partner_sync_at, T3);
        assert.equal(
          (args.p_expiries as Record<string, unknown>[])[0]?.expires_on,
          '2029-11-12',
        );
        assert.equal(account.partner_observation_enrichment, true);
        assert.deepEqual(args.p_balance_history, []);
        if (expiryWrites === 1)
          return { data: null, error: { message: 'Connection lost' } };
        expirySaved = true;
      }
      return { data: {}, error: null };
    },
  };
  assert.equal(
    (await runCloudWallet(store, transport, OWNER_A, NOW)).pendingCount,
    1,
  );
  assert.equal(
    (await runCloudWallet(store, transport, OWNER_A, NOW)).pendingCount,
    0,
  );
  assert.equal(observationWrites, 1);
  assert.equal(expiryWrites, 2);
});

test('enrichment-only queue writes no balance or history and skips stale or missing observations', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  for (const savedAt of [T2, T3, null]) {
    const store = memoryStore();
    await acceptCloudWalletNotice(store, OWNER_A, T1);
    const account = restoredAccount(id, 750, savedAt, {
      provider: 'british-airways',
      account_name: 'British Airways Club',
      unit: 'Avios',
      tier: 'Bronze',
    });
    const queued = await enqueueCloudBalanceObservation(
      store,
      OWNER_A,
      {
        localAccountId: `cloud-${id}`,
        accountName: 'British Airways Club',
        provider: 'british-airways',
        category: 'airline',
        unit: 'Avios',
        tier: 'Gold',
        balance: 750,
        observedAt: T2,
        enqueuedAt: T3,
        enrichmentOnly: true,
      },
      ids('aaaaaaaa-1111-4111-8111-'),
    );
    assert.ok(queued.ok);
    let writes = 0;
    const result = await runCloudWallet(
      store,
      {
        async restore() {
          return {
            error: null,
            data: { owner_id: OWNER_A, accounts: savedAt ? [account] : [] },
          };
        },
        async writeAccount(args) {
          writes += 1;
          assert.equal(
            (args.p_account as Record<string, unknown>)
              .partner_observation_enrichment,
            true,
          );
          assert.deepEqual(args.p_expiries, []);
          assert.deepEqual(args.p_balance_history, []);
          return { error: null, data: {} };
        },
      },
      OWNER_A,
      NOW,
    );
    assert.equal(result.ok, true);
    assert.equal(result.pendingCount, 0);
    assert.equal(writes, savedAt === T2 ? 1 : 0);
  }
});

test('a locally removed account stays hidden through cloud restore and retries deletion', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const remoteId = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  const removal = {
    id: 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb',
    accountId: `cloud-${remoteId}`,
    removedAt: T3,
  };
  const local = sanitizeUserWalletState(
    {
      ...createDefaultUserWalletState(OWNER_A),
      pendingWalletRemovals: [removal],
    },
    OWNER_A,
  ).state;
  const transport: CloudWalletTransport = {
    async restore() {
      return {
        data: {
          owner_id: OWNER_A,
          accounts: [restoredAccount(remoteId, 1610, T2)],
        },
        error: null,
      };
    },
    async writeAccount() {
      throw new Error('A removed account must not be uploaded');
    },
    async deleteAccount() {
      return { data: null, error: { message: 'Connection lost' } };
    },
  };
  const failed = await runCloudWallet(store, transport, OWNER_A, NOW, {
    walletRemovals: [removal],
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.pendingCount, 1);
  assert.deepEqual(failed.pendingDeleteRemoteAccountIds, [remoteId]);
  assert.ok(failed.snapshot);
  const restored = reconcileCloudWalletIntoLocal(
    local,
    failed.snapshot,
    failed.remoteIds,
    new Set(),
    false,
  );
  assert.equal(restored.personalAccounts.length, 0);
  assert.deepEqual(restored.pendingWalletRemovals, [removal]);
  // Existing queued removals from before the local-removal change stay hidden as well.
  assert.equal(
    reconcileCloudWalletIntoLocal(
      createDefaultUserWalletState(OWNER_A),
      failed.snapshot,
      failed.remoteIds,
      new Set(),
      false,
      failed.pendingDeleteRemoteAccountIds,
    ).personalAccounts.length,
    0,
  );

  let deleteCount = 0;
  const retried = await runCloudWallet(
    store,
    {
      ...transport,
      async deleteAccount(args) {
        deleteCount += 1;
        assert.equal(args.p_account_id, remoteId);
        return { data: {}, error: null };
      },
    },
    OWNER_A,
    NOW,
    { walletRemovals: [removal] },
  );
  assert.equal(deleteCount, 1);
  assert.deepEqual(retried.completedWalletRemovalIds, [removal.id]);
  assert.ok(retried.snapshot);
  const settled = reconcileCloudWalletIntoLocal(
    restored,
    retried.snapshot,
    retried.remoteIds,
    new Set(),
    false,
    retried.pendingDeleteRemoteAccountIds,
    retried.completedWalletRemovalIds,
  );
  assert.deepEqual(settled.personalAccounts, []);
  assert.deepEqual(settled.pendingWalletRemovals, []);
});

test('restore binds cloud copies so a later import does not upload duplicate partner accounts', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const remoteId = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  const transport: CloudWalletTransport = {
    async restore() {
      return {
        data: {
          owner_id: OWNER_A,
          accounts: [
            restoredAccount(remoteId, 10783, T2, {
              account_name: 'IndiGo BluChip',
              provider: 'indigo',
              unit: 'BluChips',
              tier: 'Blu 3',
            }),
          ],
        },
        error: null,
      };
    },
    async writeAccount() {
      return { data: {}, error: null };
    },
  };

  const restored = await runCloudWallet(store, transport, OWNER_A, NOW);
  assert.equal(restored.ok, true);
  assert.equal(restored.remoteIds[`cloud-${remoteId}`], remoteId);

  const imported = await enqueueMissingLocalAccounts(
    store,
    OWNER_A,
    [
      {
        id: `cloud-${remoteId}`,
        programName: 'IndiGo BluChip',
        providerId: 'indigo',
        category: 'airline',
        balance: 10783,
        unit: 'BluChips',
        expiryDate: null,
        expiryConfirmed: false,
        source: 'synced',
        syncStatus: 'stale',
        statusText: 'Cloud copy · View only here',
        updatedAt: T2,
      },
    ],
    T3,
    ids('bbbbbbbb-1111-4111-8111-'),
  );
  assert.equal(imported.ok && imported.enqueuedCount, 0);
});

test('restore rebinds a cloud copy even when an older local id already points at that remote account', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const remoteId = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  const staleLocalId = 'cloud-bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
  await store.setItem(
    `libremiles.wallet.cloud.v1:${encodeURIComponent(OWNER_A)}`,
    JSON.stringify({
      noticeAcceptedAt: T1,
      restoredAt: T1,
      restoreError: null,
      lastSyncedAt: T1,
      lastErrorCode: null,
      remoteIds: { [staleLocalId]: remoteId },
      settings: null,
      accounts: {},
      expiries: [],
      balanceHistory: [],
      jobs: [],
      conflicts: [],
      settled: [],
    }),
  );
  const transport: CloudWalletTransport = {
    async restore() {
      return {
        data: {
          owner_id: OWNER_A,
          accounts: [
            restoredAccount(remoteId, 10783, T2, {
              account_name: 'IndiGo BluChip',
              provider: 'indigo',
              unit: 'BluChips',
              tier: 'Blu 3',
            }),
          ],
        },
        error: null,
      };
    },
    async writeAccount() {
      return { data: {}, error: null };
    },
  };

  const restored = await runCloudWallet(store, transport, OWNER_A, NOW);
  assert.equal(restored.ok, true);
  assert.equal(restored.remoteIds[`cloud-${remoteId}`], remoteId);

  const imported = await enqueueMissingLocalAccounts(
    store,
    OWNER_A,
    [
      {
        id: `cloud-${remoteId}`,
        programName: 'IndiGo BluChip',
        providerId: 'indigo',
        category: 'airline',
        balance: 10783,
        unit: 'BluChips',
        expiryDate: null,
        expiryConfirmed: false,
        source: 'synced',
        syncStatus: 'stale',
        statusText: 'Cloud copy · View only here',
        updatedAt: T2,
      },
    ],
    T3,
    ids('cccccccc-1111-4111-8111-'),
  );
  assert.equal(imported.ok && imported.enqueuedCount, 0);
});

test('first restore imports only missing non-demo local accounts and skips tombstoned ones', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('bbbbbbbb-1111-4111-8111-');
  const existingRemote = await remoteIdForLocalAccount(
    store,
    OWNER_A,
    'existing-local',
    randomA,
  );
  const tombstonedRemote = await remoteIdForLocalAccount(
    store,
    OWNER_A,
    'deleted-local',
    randomA,
  );
  assert.equal(existingRemote.ok && tombstonedRemote.ok, true);
  if (!existingRemote.ok || !tombstonedRemote.ok) return;

  await runCloudWallet(
    store,
    {
      async restore() {
        return {
          data: {
            owner_id: OWNER_A,
            accounts: [
              restoredAccount(existingRemote.remoteAccountId, 100, T1),
              restoredAccount(tombstonedRemote.remoteAccountId, 200, T1, {
                tombstone_at: T2,
              }),
            ],
          },
          error: null,
        };
      },
      async writeAccount() {
        return { data: {}, error: null };
      },
    },
    OWNER_A,
    NOW,
  );

  const base: Omit<RewardAccount, 'id' | 'source' | 'programName'> = {
    providerId: 'custom',
    category: 'other',
    balance: 100,
    unit: 'Points',
    expiryDate: null,
    expiryConfirmed: false,
    syncStatus: 'manual',
    statusText: 'Manual',
    updatedAt: T1,
  };
  const imported = await enqueueMissingLocalAccounts(
    store,
    OWNER_A,
    [
      {
        ...base,
        id: 'existing-local',
        source: 'manual',
        programName: 'Existing',
      },
      {
        ...base,
        id: 'deleted-local',
        source: 'manual',
        programName: 'Deleted',
      },
      { ...base, id: 'demo-local', source: 'demo', programName: 'Demo' },
      { ...base, id: 'new-local', source: 'manual', programName: 'New Local' },
    ],
    T3,
    randomA,
  );
  assert.equal(imported.ok && imported.enqueuedCount, 1);
});

test('profile writes use revision only and keep a conflict for reapply', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('dddddddd-1111-4111-8111-');
  const queued = await enqueueCloudProfileUpdate(
    store,
    OWNER_A,
    {
      settings: {
        theme: 'dark',
        expiryReminders: false,
        syncIssues: true,
        monthlySummary: true,
      },
      enqueuedAt: T2,
    },
    randomA,
  );
  assert.equal(queued.ok, true);
  if (!queued.ok) return;
  assert.equal(queued.job.expectedRevision, 0);
  assert.equal('replayToken' in queued.job, false);

  const writes: Array<Record<string, unknown>> = [];
  const created = await runCloudWallet(
    store,
    {
      async restore() {
        return {
          data: { owner_id: OWNER_A, profile: null, accounts: [] },
          error: null,
        };
      },
      async writeAccount() {
        return { data: {}, error: null };
      },
      async writeProfile(args) {
        writes.push(args);
        return {
          data: {
            profile: {
              owner_id: OWNER_A,
              theme: 'dark',
              expiry_reminders: false,
              sync_issues: true,
              monthly_summary: true,
              revision: 1,
              updated_at: T2,
            },
          },
          error: null,
        };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(created.ok, true);
  assert.equal(writes[0]?.p_theme, 'dark');
  assert.equal(writes[0]?.p_expected_revision, 0);
  assert.equal('p_hide_balances' in (writes[0] ?? {}), false);
  assert.equal('p_replay_token' in (writes[0] ?? {}), false);
  assert.equal(created.hasPendingProfile, false);
  assert.equal(created.snapshot?.profile?.theme, 'dark');
  assert.equal(created.snapshot?.profile?.revision, 1);

  const later = await enqueueCloudProfileUpdate(
    store,
    OWNER_A,
    {
      settings: {
        theme: 'light',
        expiryReminders: true,
        syncIssues: false,
        monthlySummary: false,
      },
      enqueuedAt: T3,
    },
    randomA,
  );
  assert.equal(later.ok && later.job.expectedRevision, 1);

  const conflictRun = await runCloudWallet(
    store,
    {
      async restore() {
        return {
          data: {
            owner_id: OWNER_A,
            profile: {
              owner_id: OWNER_A,
              theme: 'system',
              expiry_reminders: true,
              sync_issues: true,
              monthly_summary: false,
              revision: 2,
              updated_at: T3,
            },
            accounts: [],
          },
          error: null,
        };
      },
      async writeAccount() {
        return { data: {}, error: null };
      },
      async writeProfile() {
        return {
          data: null,
          error: { code: '40001', message: 'wallet revision conflict' },
        };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(conflictRun.ok, true);
  assert.equal(conflictRun.conflicts[0]?.kind, 'profile_update');

  const reapplied = await reapplyCloudConflict(
    store,
    OWNER_A,
    conflictRun.conflicts[0]!.id,
    T3,
    randomA,
  );
  assert.equal(reapplied.ok, true);
  const retryWrites: Array<Record<string, unknown>> = [];
  const retryRun = await runCloudWallet(
    store,
    {
      async restore() {
        return {
          data: {
            owner_id: OWNER_A,
            profile: {
              owner_id: OWNER_A,
              theme: 'system',
              expiry_reminders: true,
              sync_issues: true,
              monthly_summary: false,
              revision: 2,
              updated_at: T3,
            },
            accounts: [],
          },
          error: null,
        };
      },
      async writeAccount() {
        return { data: {}, error: null };
      },
      async writeProfile(args) {
        retryWrites.push(args);
        return {
          data: {
            profile: {
              owner_id: OWNER_A,
              theme: 'light',
              expiry_reminders: true,
              sync_issues: false,
              monthly_summary: false,
              revision: 3,
              updated_at: T3,
            },
          },
          error: null,
        };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(retryRun.ok, true);
  assert.equal(retryWrites[0]?.p_expected_revision, 2);
  assert.equal(retryRun.snapshot?.profile?.theme, 'light');
});

test('lower newer partner balance beats higher older balance', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('cccccccc-1111-4111-8111-');
  const queued = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'local-1',
      accountName: 'Air India',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      balance: 50,
      observedAt: T3,
      enqueuedAt: T3,
    },
    randomA,
  );
  assert.equal(queued.ok, true);
  if (!queued.ok) return;
  let writtenBalance: unknown = null;
  const ran = await runCloudWallet(
    store,
    {
      async restore() {
        return {
          data: {
            owner_id: OWNER_A,
            accounts: [
              restoredAccount(queued.job.remoteAccountId, 5000, T1, {
                revision: 9,
                account_name: 'Renamed Cloud',
              }),
            ],
          },
          error: null,
        };
      },
      async writeAccount(args) {
        const account = args.p_account as {
          balance?: number;
          account_name?: string;
        };
        writtenBalance = account.balance;
        assert.equal(account.account_name, undefined);
        return { data: {}, error: null };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(ran.ok, true);
  assert.equal(writtenBalance, 50);
  assert.equal(ran.outcomes[0]?.applied, true);
});

test('reconnecting a removed partner account keeps the new local save instead of the old tombstone', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const randomA = ids('dddddddd-1111-4111-8111-');
  const localId = 'air-india-reconnect';
  const firstRemote = await remoteIdForLocalAccount(
    store,
    OWNER_A,
    localId,
    randomA,
  );
  assert.equal(firstRemote.ok, true);
  if (!firstRemote.ok) return;

  await runCloudWallet(
    store,
    {
      async restore() {
        return {
          data: {
            owner_id: OWNER_A,
            accounts: [
              restoredAccount(firstRemote.remoteAccountId, 100, T1, {
                tombstone_at: T2,
              }),
            ],
          },
          error: null,
        };
      },
      async writeAccount() {
        return { data: {}, error: null };
      },
    },
    OWNER_A,
    NOW,
  );

  const otherDevice = memoryStoreFrom(store);
  const reconnect = {
    localAccountId: localId,
    accountName: 'Air India Maharaja Club',
    provider: 'air-india',
    category: 'airline',
    unit: 'Points',
    balance: 43542,
    observedAt: T3,
    enqueuedAt: T3,
    replaceTombstonedRemoteId: true,
    successorId: async (predecessor: string) => {
      assert.equal(predecessor, firstRemote.remoteAccountId);
      return '77777777-1111-4111-8111-777777777777';
    },
  } as const;
  const queued = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    reconnect,
    randomA,
  );
  const second = await enqueueCloudBalanceObservation(
    otherDevice,
    OWNER_A,
    {
      ...reconnect,
      localAccountId: `cloud-${firstRemote.remoteAccountId}`,
    },
    ids('eeeeeeee-1111-4111-8111-'),
  );
  assert.ok(second.ok);
  assert.equal(queued.ok, true);
  if (!queued.ok) return;
  assert.notEqual(queued.job.remoteAccountId, firstRemote.remoteAccountId);
  assert.equal(second.job.remoteAccountId, queued.job.remoteAccountId);

  let writtenId: string | null = null;
  const ran = await runCloudWallet(
    store,
    {
      async restore() {
        return {
          data: {
            owner_id: OWNER_A,
            accounts: [
              restoredAccount(firstRemote.remoteAccountId, 100, T1, {
                tombstone_at: T2,
              }),
            ],
          },
          error: null,
        };
      },
      async writeAccount(args) {
        const account = args.p_account as { id?: string } | undefined;
        writtenId = account?.id ?? null;
        return { data: {}, error: null };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.equal(ran.ok, true);
  assert.equal(ran.outcomes[0]?.applied, true);
  assert.equal(writtenId, queued.job.remoteAccountId);
});

function memoryStoreFrom(
  store: KeyValueStore & { dump(): Map<string, string> },
): KeyValueStore {
  const copy = new Map(store.dump());
  return {
    async getItem(key) {
      return copy.get(key) ?? null;
    },
    async setItem(key, value) {
      copy.set(key, value);
    },
  };
}

test('a successful manual write reconciles its returned expiry and history, not the pre-write snapshot', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const id = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  const random = ids('33333333-3333-4333-8333-');
  const accountRow = (accountId: string, revision: number) =>
    restoredAccount(accountId, 1200, null, {
      source: 'manual',
      balance_origin: 'manual',
      revision,
      updated_at: T3,
      account_name: 'Manual',
    });
  const expiry = (accountId: string, date: string | null) => ({
    id: accountId,
    owner_id: OWNER_A,
    account_id: accountId,
    amount: 1200,
    unit: 'Avios',
    confirmed: true,
    expiry_month: date ? null : 11,
    expiry_year: date ? null : 2030,
    expires_on: date,
  });
  const history = (accountId: string, n: number) => ({
    id: accountId,
    account_id: accountId,
    owner_id: OWNER_A,
    balance: n,
    balance_date: '2026-12-18',
    ordinal: 0,
  });
  let revision = 1;
  let currentExpiries = [expiry(id, null)];
  let currentHistory = [history(id, 1000)];
  const transport: CloudWalletTransport = {
    async restore() {
      return {
        error: null,
        data: {
          owner_id: OWNER_A,
          accounts: [accountRow(id, revision), accountRow(other, 1)],
          expiries: [...currentExpiries, expiry(other, '2031-04-02')],
          balance_history: [...currentHistory, history(other, 900)],
        },
      };
    },
    async writeAccount(args) {
      assert.equal(args.p_expected_revision, revision++);
      const submitted = args.p_expiries as { expires_on?: string }[];
      currentExpiries = submitted.length
        ? [expiry(id, submitted[0]!.expires_on!)]
        : [];
      currentHistory = [history(id, 1200)];
      return {
        error: null,
        data: {
          account: accountRow(id, revision),
          expiries: currentExpiries,
          balance_history: currentHistory,
        },
      };
    },
  };
  await runCloudWallet(store, transport, OWNER_A, NOW);
  for (const date of ['2030-11-07', null]) {
    const account: RewardAccount = {
      id: `cloud-${id}`,
      programName: 'Manual',
      providerId: 'custom',
      category: 'other',
      balance: 1200,
      unit: 'Avios',
      expiryDate: date,
      expiryConfirmed: Boolean(date),
      source: 'manual',
      syncStatus: 'manual',
      statusText: 'Manual',
      updatedAt: T2,
      history: [1200],
    };
    assert.ok(
      (
        await enqueueCloudAccountUpsert(
          store,
          OWNER_A,
          { localAccountId: account.id, account, enqueuedAt: T2 },
          random,
        )
      ).ok,
    );
    const flushed = await runCloudWallet(store, transport, OWNER_A, NOW);
    assert.ok(flushed.ok && flushed.snapshot);
    const local = {
      ...createDefaultUserWalletState(OWNER_A),
      personalAccounts: [account],
    };
    const reconciled = reconcileCloudWalletIntoLocal(
      local,
      flushed.snapshot,
      flushed.remoteIds,
      new Set(),
      false,
    );
    const edited = reconciled.personalAccounts.find(
      (a) => a.id === account.id,
    )!;
    assert.equal(edited.expiryDate, date);
    assert.equal(edited.pointsExpiry, undefined);
    assert.deepEqual(edited.history, [1200]);
    assert.deepEqual(
      flushed.snapshot.expiries
        .filter((row) => row.accountId === other)
        .map((row) => row.expiresOn),
      ['2031-04-02'],
    );
    assert.deepEqual(
      flushed.snapshot.balanceHistory
        .filter((row) => row.accountId === other)
        .map((row) => row.balance),
      [900],
    );
  }
});

test('the completed partner sync keeps a new same-balance history entry before another restore', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const id = '11111111-1111-4111-8111-111111111111';
  const localId = `cloud-${id}`;
  const balance = 10783;
  const prior = restoredAccount(id, balance, T1, {
    provider: 'indigo',
    account_name: 'IndiGo BluChip',
    unit: 'BluChips',
    tier: 'Blu 3',
  });
  const historyRow = (observedAt: string, ordinal: number) => ({
    id: `observation-${ordinal}`,
    owner_id: OWNER_A,
    account_id: id,
    balance,
    balance_date: observedAt.slice(0, 10),
    observed_at: observedAt,
    ordinal,
  });
  const firstRow = historyRow(T1, 0);
  const nextRow = historyRow(T2, 1);
  let savedAccount = { ...prior, updated_at: T1 };
  let savedHistory = [firstRow];
  let restoreCount = 0;
  const transport: CloudWalletTransport = {
    async restore() {
      restoreCount += 1;
      return {
        error: null,
        data: {
          owner_id: OWNER_A,
          accounts: [{ ...savedAccount, membership_enrolled: true }],
          balance_history: savedHistory,
        },
      };
    },
    async writeAccount(args) {
      assert.equal(
        (args.p_account as Record<string, unknown>).partner_balance_observation,
        true,
      );
      savedAccount = {
        ...prior,
        revision: 2,
        last_partner_sync_at: T2,
        updated_at: T3,
      };
      savedHistory = [firstRow, nextRow];
      return {
        error: null,
        data: {
          account: savedAccount,
          balance_observation: { applied: true, reason: 'newer' },
          expiries: [],
          balance_history: savedHistory,
        },
      };
    },
  };
  assert.ok(
    (
      await enqueueCloudBalanceObservation(
        store,
        OWNER_A,
        {
          localAccountId: localId,
          accountName: 'IndiGo BluChip',
          provider: 'indigo',
          category: 'airline',
          unit: 'BluChips',
          balance,
          tier: 'Blu 3',
          observedAt: T2,
          enqueuedAt: T2,
        },
        ids('33333333-3333-4333-8333-'),
      )
    ).ok,
  );

  const flushed = await runCloudWallet(store, transport, OWNER_A, NOW);
  assert.ok(flushed.ok && flushed.snapshot);
  assert.equal(restoreCount, 1);
  const localAccount: RewardAccount = {
    id: localId,
    programName: 'IndiGo BluChip',
    providerId: 'indigo',
    category: 'airline',
    unit: 'BluChips',
    balance,
    expiryDate: null,
    expiryConfirmed: false,
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced from IndiGo',
    updatedAt: T2,
    lastSyncedAt: T2,
    syncMemberKey: 'a'.repeat(64),
    history: [balance, balance],
    historyEntries: [firstRow, nextRow].map((row) => ({
      balance,
      date: row.balance_date,
      syncedAt: row.observed_at,
    })),
  };
  const local = {
    ...createDefaultUserWalletState(OWNER_A),
    personalAccounts: [localAccount],
  };
  const reconciled = reconcileCloudWalletIntoLocal(
    local,
    flushed.snapshot,
    flushed.remoteIds,
    new Set(),
    false,
  );
  assert.deepEqual(
    reconciled.personalAccounts[0]?.historyEntries,
    localAccount.historyEntries,
  );
  assert.equal(reconciled.personalAccounts[0]?.membershipEnrolled, true);

  const refreshed = await runCloudWallet(store, transport, OWNER_A, NOW);
  assert.ok(refreshed.ok && refreshed.snapshot);
  const restored = reconcileCloudWalletIntoLocal(
    reconciled,
    refreshed.snapshot,
    refreshed.remoteIds,
    new Set(),
    false,
  );
  assert.deepEqual(
    restored.personalAccounts[0]?.historyEntries,
    localAccount.historyEntries,
  );
});

test('a competing partner connection keeps the canonical row and cannot be reapplied', async () => {
  const store = memoryStore();
  await acceptCloudWalletNotice(store, OWNER_A, T1);
  const queued = await enqueueCloudBalanceObservation(
    store,
    OWNER_A,
    {
      localAccountId: 'another-local-membership',
      accountName: 'Air India Maharaja Club',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      balance: 21000,
      observedAt: T2,
      enqueuedAt: T3,
    },
    ids('11111111-1111-4111-8111-'),
  );
  assert.ok(queued.ok);
  const canonical = restoredAccount(
    '99999999-9999-4999-8999-999999999999',
    900,
    T1,
  );
  let restoreCount = 0;
  const result = await runCloudWallet(
    store,
    {
      async restore() {
        return {
          error: null,
          data: {
            owner_id: OWNER_A,
            accounts: ++restoreCount === 1 ? [] : [canonical],
          },
        };
      },
      async writeAccount() {
        return {
          error: { code: 'LM001', message: 'Already connected' },
          data: null,
        };
      },
    },
    OWNER_A,
    NOW,
  );
  assert.ok(result.ok);
  assert.equal(result.pendingCount, 0);
  assert.deepEqual(
    result.snapshot?.accounts.map(({ id, balance }) => [id, balance]),
    [[canonical.id, canonical.balance]],
  );
  const conflict = result.conflicts[0];
  assert.equal(conflict?.kind, 'partner_already_connected');
  assert.ok(conflict);
  const reloaded = await getCloudWalletStatus(memoryStoreFrom(store), OWNER_A);
  assert.ok(reloaded.ok);
  assert.equal(reloaded.status.conflicts[0]?.id, conflict.id);
  assert.equal(
    (
      await reapplyCloudConflict(
        store,
        OWNER_A,
        conflict.id,
        T3,
        ids('33333333-3333-4333-8333-'),
      )
    ).ok,
    false,
  );
});
