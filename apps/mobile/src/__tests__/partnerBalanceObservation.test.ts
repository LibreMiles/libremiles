import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mapFullAccountWriteArgs,
  mapInitialAccountArgs,
  mapPartnerObservationArgs,
  mapProfileWriteArgs,
  mergeCloudAccountIntoLocal,
  parseCloudSnapshot,
  reconcileCloudWalletIntoLocal,
  reconcileLocalPartnerAccount,
  resolvePartnerBalanceObservation,
  type PartnerBalanceAccount,
} from '../data/partnerBalanceObservation';
import type { PersistedWalletState, RewardAccount } from '../types/wallet';

const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const T1 = '2026-12-17T10:00:00.000Z';
const T2 = '2026-12-18T15:30:00.000Z';
const T3 = '2026-12-19T09:00:00.000Z';

function row(
  overrides: Partial<PartnerBalanceAccount> = {},
): PartnerBalanceAccount {
  return {
    balance: 100,
    balanceOrigin: 'partner',
    source: 'synced',
    tombstoneAt: null,
    lastPartnerSyncAt: T1,
    accountName: 'Air India Maharaja Club',
    tier: 'Silver',
    history: [{ balance: 100, date: '2026-12-17' }],
    ...overrides,
  };
}

function applyBothOrders(
  firstBalance: number,
  firstAt: string,
  secondBalance: number,
  secondAt: string,
) {
  const forwardFirst = resolvePartnerBalanceObservation(
    row(),
    { balance: firstBalance, observedAt: firstAt },
    NOW,
  );
  assert.equal(forwardFirst.ok, true);
  if (!forwardFirst.ok) throw new Error('expected ok');
  const forward = resolvePartnerBalanceObservation(
    forwardFirst.account,
    { balance: secondBalance, observedAt: secondAt },
    NOW,
  );
  const reverseFirst = resolvePartnerBalanceObservation(
    row(),
    { balance: secondBalance, observedAt: secondAt },
    NOW,
  );
  assert.equal(reverseFirst.ok, true);
  if (!reverseFirst.ok) throw new Error('expected ok');
  const reverse = resolvePartnerBalanceObservation(
    reverseFirst.account,
    { balance: firstBalance, observedAt: firstAt },
    NOW,
  );
  return { forward, reverse };
}

test('partner observations resolve by observed time in either upload order', () => {
  const { forward, reverse } = applyBothOrders(200, T2, 300, T3);
  assert.equal(forward.ok && forward.account.balance, 300);
  assert.equal(reverse.ok && reverse.account.balance, 300);
  assert.equal(forward.ok && forward.account.lastPartnerSyncAt, T3);
  assert.equal(reverse.ok && reverse.account.lastPartnerSyncAt, T3);
  assert.equal(forward.ok && forward.applied, true);
  assert.deepEqual(
    forward.ok && forward.account.history.map((entry) => entry.balance),
    [100, 200, 300],
  );
  assert.deepEqual(
    forward.ok && forward.account.history.map((entry) => entry.date),
    ['2026-12-17', '2026-12-18', '2026-12-19'],
  );
  assert.equal(reverse.ok && reverse.reason, 'older_or_equal');
  assert.deepEqual(
    reverse.ok && reverse.account.history.map((entry) => entry.date),
    ['2026-12-17', '2026-12-19'],
  );
});

test('an older upload after a newer one is an idempotent balance no-op', () => {
  const newer = resolvePartnerBalanceObservation(
    row(),
    { balance: 200, observedAt: T2 },
    NOW,
  );
  assert.equal(newer.ok, true);
  if (!newer.ok) return;
  const older = resolvePartnerBalanceObservation(
    newer.account,
    { balance: 50, observedAt: T1 },
    NOW,
  );
  assert.equal(older.ok, true);
  if (!older.ok) return;
  assert.equal(older.applied, false);
  assert.equal(older.idempotent, true);
  assert.equal(older.reason, 'older_or_equal');
  assert.equal(older.account.balance, 200);
  assert.equal(older.account.lastPartnerSyncAt, T2);
  assert.deepEqual(older.account.history, newer.account.history);
});

test('a newer observation with the same balance still appends a history entry', () => {
  const sameBalance = resolvePartnerBalanceObservation(
    row(),
    { balance: 100, observedAt: T2 },
    NOW,
  );
  assert.equal(sameBalance.ok, true);
  if (!sameBalance.ok) return;
  assert.equal(sameBalance.applied, true);
  assert.equal(sameBalance.account.balance, 100);
  assert.equal(sameBalance.account.lastPartnerSyncAt, T2);
  assert.deepEqual(sameBalance.account.history, [
    { balance: 100, date: '2026-12-17' },
    { balance: 100, date: '2026-12-18' },
  ]);
});

test('an equal observation timestamp does not change balance', () => {
  const equal = resolvePartnerBalanceObservation(
    row(),
    { balance: 999, observedAt: T1 },
    NOW,
  );
  assert.equal(equal.ok, true);
  if (!equal.ok) return;
  assert.equal(equal.applied, false);
  assert.equal(equal.idempotent, true);
  assert.equal(equal.reason, 'older_or_equal');
  assert.equal(equal.account.balance, 100);
  assert.equal(equal.account.history.length, 1);
});

test('a newer observation does not revive a tombstone or erase its history', () => {
  const current = row({
    tombstoneAt: '2026-12-18T00:00:00.000Z',
    history: [{ balance: 100, date: '2026-12-17' }],
  });
  const result = resolvePartnerBalanceObservation(
    current,
    { balance: 400, observedAt: T3 },
    NOW,
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reason, 'tombstone');
  assert.equal(result.applied, false);
  assert.equal(result.account.balance, 100);
  assert.equal(result.account.tombstoneAt, current.tombstoneAt);
  assert.deepEqual(result.account.history, current.history);
});

test('a manual balance edit blocks a newer partner observation', () => {
  const manual = row({
    balance: 80,
    balanceOrigin: 'manual',
    history: [
      { balance: 100, date: '2026-12-17' },
      { balance: 80, date: '2026-12-18' },
    ],
  });
  const result = resolvePartnerBalanceObservation(
    manual,
    { balance: 500, observedAt: T3 },
    NOW,
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reason, 'manual_ambiguous');
  assert.equal(result.applied, false);
  assert.equal(result.account.balance, 80);
  assert.equal(result.account.accountName, 'Air India Maharaja Club');
  assert.deepEqual(result.account.history, manual.history);
});

test('an independent rename stays in place when a newer balance is merged', () => {
  const renamed = row({
    accountName: 'Maharaja renamed locally',
    tier: 'Gold',
  });
  const result = resolvePartnerBalanceObservation(
    renamed,
    { balance: 250, observedAt: T2 },
    NOW,
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.applied, true);
  assert.equal(result.account.accountName, 'Maharaja renamed locally');
  assert.equal(result.account.tier, 'Gold');
  assert.equal(result.account.balance, 250);
  assert.equal(result.account.lastPartnerSyncAt, T2);
  assert.deepEqual(result.account.history, [
    { balance: 100, date: '2026-12-17' },
    { balance: 250, date: '2026-12-18' },
  ]);
});

test('invalid and implausibly future observation times are rejected', () => {
  assert.deepEqual(
    resolvePartnerBalanceObservation(
      row(),
      { balance: 10, observedAt: '2026-12-18' },
      NOW,
    ),
    { ok: false, error: 'invalid' },
  );
  assert.deepEqual(
    resolvePartnerBalanceObservation(
      row(),
      { balance: 10, observedAt: 'yesterday' },
      NOW,
    ),
    { ok: false, error: 'invalid' },
  );
  const future = new Date(NOW + 11 * 60 * 1000).toISOString();
  assert.equal(
    resolvePartnerBalanceObservation(
      row(),
      { balance: 10, observedAt: future },
      NOW,
    ).ok,
    false,
  );
  const skewed = new Date(NOW + 9 * 60 * 1000).toISOString();
  const accepted = resolvePartnerBalanceObservation(
    row(),
    { balance: 10, observedAt: skewed },
    NOW,
  );
  assert.equal(accepted.ok && accepted.applied, true);
});

test('observation RPC args carry the successful observation time and no private fields', () => {
  const args = mapPartnerObservationArgs(
    '11111111-1111-8111-8111-111111111111',
    42850,
    T2,
  );
  assert.equal(args.p_expected_revision, 0);
  assert.equal(args.p_account.observed_at, T2);
  assert.equal(args.p_account.partner_balance_observation, true);
  assert.deepEqual(args.p_expiries, []);
  assert.deepEqual(args.p_balance_history, []);
  assert.equal('membershipId' in args.p_account, false);
  assert.equal('note' in args.p_account, false);
  assert.equal('syncMemberKey' in args.p_account, false);

  const account: RewardAccount = {
    id: 'local-1',
    programName: 'Singapore KrisFlyer',
    providerId: 'singapore-airlines',
    category: 'airline',
    balance: 31500,
    unit: 'miles',
    expiryDate: null,
    expiryConfirmed: true,
    batches: [
      {
        id: 'kf-1',
        amount: 4500,
        unit: 'miles',
        date: '2026-12-31',
        confirmed: true,
        note: 'hidden',
      },
    ],
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced',
    updatedAt: T2,
    lastSyncedAt: T2,
    membershipId: '8987001234',
    syncMemberKey: 'a'.repeat(64),
    membershipTier: 'Elite Silver',
    historyEntries: [
      { balance: 18000, date: '2026-06-17' },
      { balance: 31500, date: '2026-12-18' },
    ],
  };
  const created = mapInitialAccountArgs(
    account,
    '22222222-2222-8222-8222-222222222222',
  );
  assert.equal(created.p_account.account_name, 'Singapore KrisFlyer');
  assert.equal(created.p_account.tier, 'Elite Silver');
  assert.equal(created.p_account.last_partner_sync_at, T2);
  assert.equal('membershipId' in created.p_account, false);
  assert.equal('note' in created.p_account, false);
  assert.equal('note' in created.p_expiries[0]!, false);
  assert.equal(created.p_expiries[0]!.expires_on, '2026-12-31');
  assert.deepEqual(created.p_balance_history, [
    { balance: 18000, balance_date: '2026-06-17', observed_at: null },
    { balance: 31500, balance_date: '2026-12-18', observed_at: null },
  ]);
});

test('reconciling an older upload keeps the server balance and the local rename', () => {
  const before: RewardAccount = {
    id: 'local-1',
    programName: 'Air India Maharaja Club',
    providerId: 'air-india',
    category: 'airline',
    balance: 100,
    unit: 'Points',
    expiryDate: null,
    expiryConfirmed: false,
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced',
    updatedAt: T1,
    lastSyncedAt: T1,
    historyEntries: [{ balance: 100, date: '2026-12-17' }],
  };
  const after: RewardAccount = {
    ...before,
    programName: 'Renamed locally',
    balance: 50,
    lastSyncedAt: '2026-12-16T00:00:00.000Z',
    historyEntries: [
      { balance: 100, date: '2026-12-17' },
      { balance: 50, date: '2026-12-16' },
    ],
  };
  const reconciled = reconcileLocalPartnerAccount(before, after, {
    applied: false,
    reason: 'older_or_equal',
    balance: 100,
    lastPartnerSyncAt: T1,
  });
  assert.equal(reconciled.programName, 'Renamed locally');
  assert.equal(reconciled.balance, 100);
  assert.equal(reconciled.lastSyncedAt, T1);
  assert.deepEqual(reconciled.historyEntries, before.historyEntries);
});

test('mergeCloudAccountIntoLocal preserves saved tier, expiry, and private local link when enrichment is missing', () => {
  const local: RewardAccount = {
    id: 'local-ai',
    programName: 'Air India Maharaja Club',
    providerId: 'air-india',
    category: 'airline',
    balance: 1000,
    unit: 'Points',
    expiryDate: null,
    expiryConfirmed: false,
    pointsExpiry: { amount: 400, month: 6, year: 2027 },
    source: 'synced',
    syncMemberKey: 'a'.repeat(64),
    membershipId: '123456789',
    membershipTier: 'Gold',
    syncStatus: 'synced',
    statusText: 'Synced',
    updatedAt: T1,
    lastSyncedAt: T1,
    historyEntries: [{ balance: 1000, date: '2026-12-17' }],
  };
  const merged = mergeCloudAccountIntoLocal(
    {
      id: '11111111-1111-4111-8111-111111111111',
      ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      accountName: 'Air India Renamed',
      provider: 'air-india',
      category: 'airline',
      unit: 'Points',
      balance: 1200,
      tier: null,
      source: 'synced',
      balanceOrigin: 'partner',
      lastPartnerSyncAt: T2,
      tombstoneAt: null,
      revision: 2,
      updatedAt: T2,
      history: [],
    },
    local,
    [],
    [],
    'local-ai',
  );
  assert.equal(merged.programName, 'Air India Renamed');
  assert.equal(merged.balance, 1200);
  assert.equal(merged.membershipTier, 'Gold');
  assert.deepEqual(merged.pointsExpiry, { amount: 400, month: 6, year: 2027 });
  assert.equal(merged.syncMemberKey, 'a'.repeat(64));
  assert.equal(merged.membershipId, '123456789');
  assert.equal(merged.syncStatus, 'synced');
});

test('reconcileCloudWalletIntoLocal drops tombstoned accounts, keeps savedFeedIds, and protects pending edits', () => {
  const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const rActive = '11111111-1111-4111-8111-111111111111';
  const rDeleted = '22222222-2222-4222-8222-222222222222';
  const rPending = '33333333-3333-4333-8333-333333333333';
  const parsed = parseCloudSnapshot(
    {
      owner_id: ownerId,
      accounts: [
        {
          id: rActive,
          owner_id: ownerId,
          account_name: 'Cloud Active',
          provider: 'marriott',
          category: 'hotel',
          unit: 'Points',
          balance: 500,
          source: 'manual',
          balance_origin: 'manual',
          revision: 1,
          tombstone_at: null,
        },
        {
          id: rDeleted,
          owner_id: ownerId,
          account_name: 'Deleted',
          provider: 'accor',
          category: 'hotel',
          unit: 'Points',
          balance: 99,
          source: 'manual',
          balance_origin: 'manual',
          revision: 2,
          tombstone_at: T2,
        },
        {
          id: rPending,
          owner_id: ownerId,
          account_name: 'Old Cloud',
          provider: 'qatar-airways',
          category: 'airline',
          unit: 'Avios',
          balance: 100,
          source: 'manual',
          balance_origin: 'manual',
          revision: 1,
          tombstone_at: null,
        },
      ],
      expiries: [],
      balance_history: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          owner_id: ownerId,
          account_id: rActive,
          balance: 500,
          balance_date: '2026-12-10',
          ordinal: 0,
          revision: 1,
          tombstone_at: null,
        },
      ],
    },
    ownerId,
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const baseAcc: Omit<
    RewardAccount,
    'id' | 'programName' | 'providerId' | 'balance'
  > = {
    category: 'hotel',
    unit: 'Points',
    expiryDate: null,
    expiryConfirmed: false,
    source: 'manual',
    syncStatus: 'manual',
    statusText: 'Manual',
    updatedAt: T1,
  };
  const localState: PersistedWalletState = {
    version: 2,
    ownerUserId: ownerId,
    hasCompletedOnboarding: true,
    personalAccounts: [
      {
        ...baseAcc,
        id: 'l-deleted',
        programName: 'Should Disappear',
        providerId: 'accor',
        balance: 99,
      },
      {
        ...baseAcc,
        id: 'l-pending',
        programName: 'Pending Local Edit',
        providerId: 'qatar-airways',
        category: 'airline',
        unit: 'Avios',
        balance: 250,
      },
    ],
    settings: {
      theme: 'light',
      expiryReminders: true,
      syncIssues: true,
      monthlySummary: false,
    },
    savedFeedIds: ['feed-item-1'],
  };

  const reconciled = reconcileCloudWalletIntoLocal(
    localState,
    parsed.snapshot,
    { 'l-deleted': rDeleted, 'l-pending': rPending },
    new Set(['l-pending']),
    false,
  );
  assert.deepEqual(reconciled.savedFeedIds, ['feed-item-1']);
  assert.equal(reconciled.settings.theme, 'light');
  assert.equal(
    reconciled.personalAccounts.some((a) => a.id === 'l-deleted'),
    false,
  );
  assert.deepEqual(
    reconciled.personalAccounts.map((a) => a.id),
    ['l-pending', `cloud-${rActive}`],
  );
  const pending = reconciled.personalAccounts.find((a) => a.id === 'l-pending');
  assert.equal(pending?.programName, 'Pending Local Edit');
  const active = reconciled.personalAccounts.find(
    (a) => a.id === `cloud-${rActive}`,
  );
  assert.equal(active?.balance, 500);
  assert.deepEqual(active?.historyEntries, [
    { balance: 500, date: '2026-12-10' },
  ]);

  const reconnected = reconcileCloudWalletIntoLocal(
    {
      ...localState,
      personalAccounts: [
        {
          ...baseAcc,
          id: 'l-deleted',
          programName: 'Air India Maharaja Club',
          providerId: 'air-india',
          category: 'airline',
          balance: 43542,
          source: 'synced',
          syncStatus: 'synced',
          lastSyncedAt: T3,
          updatedAt: T3,
        },
      ],
    },
    parsed.snapshot,
    { 'l-deleted': rDeleted },
    new Set(),
    false,
  );
  assert.equal(
    reconnected.personalAccounts.some((account) => account.id === 'l-deleted'),
    false,
  );
  const explicitReconnect = reconcileCloudWalletIntoLocal(
    {
      ...localState,
      pendingWalletRemovals: [
        { id: 'removed', accountId: 'l-deleted', removedAt: T2 },
      ],
      personalAccounts: [
        {
          ...baseAcc,
          id: 'l-deleted',
          programName: 'Air India Maharaja Club',
          providerId: 'air-india',
          balance: 43542,
          source: 'synced',
          lastSyncedAt: T3,
          updatedAt: T3,
        },
      ],
    },
    parsed.snapshot,
    { 'l-deleted': rDeleted },
    new Set(),
    false,
  );
  assert.equal(
    explicitReconnect.personalAccounts.some(
      (account) => account.id === 'l-deleted',
    ),
    true,
  );

  const writeArgs = mapFullAccountWriteArgs(
    {
      ...baseAcc,
      id: 'l-x',
      programName: 'Test',
      providerId: 'marriott',
      balance: 100,
      membershipId: 'SECRET',
      syncMemberKey: 'b'.repeat(64),
    },
    rActive,
    1,
  );
  assert.equal('membershipId' in writeArgs.p_account, false);
  assert.equal('syncMemberKey' in writeArgs.p_account, false);
});

test('refresh updates the saved rows in place and accepts a confirmed zero without changing the prior snapshot', () => {
  const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const first = '22222222-2222-4222-8222-222222222222';
  const second = '11111111-1111-4111-8111-111111111111';
  const saved = [
    {
      id: 'first',
      remoteId: first,
      programName: 'Marriott',
      providerId: 'marriott' as const,
      balance: 750,
    },
    {
      id: 'second',
      remoteId: second,
      programName: 'Accor',
      providerId: 'accor' as const,
      balance: 300,
    },
  ];
  const state: PersistedWalletState = {
    version: 2,
    ownerUserId: ownerId,
    hasCompletedOnboarding: true,
    savedFeedIds: [],
    settings: {
      theme: 'light',
      expiryReminders: true,
      syncIssues: true,
      monthlySummary: false,
    },
    personalAccounts: saved.map(({ remoteId, ...account }) => ({
      ...account,
      category: 'hotel',
      unit: 'Points',
      expiryDate: null,
      expiryConfirmed: false,
      source: 'manual',
      syncStatus: 'manual',
      statusText: 'Manual',
      updatedAt: T1,
    })),
  };
  const response = parseCloudSnapshot(
    {
      owner_id: ownerId,
      accounts: [...saved].reverse().map((account) => ({
        id: account.remoteId,
        owner_id: ownerId,
        account_name: account.programName,
        provider: account.providerId,
        category: 'hotel',
        unit: 'Points',
        balance: account.id === 'second' ? 0 : account.balance,
        revision: 2,
        source: 'manual',
        updated_at: T2,
      })),
    },
    ownerId,
  );
  assert.equal(response.ok, true);
  if (!response.ok) return;
  const refreshed = reconcileCloudWalletIntoLocal(
    state,
    response.snapshot,
    { first, second },
    new Set(),
    false,
  );
  assert.deepEqual(
    refreshed.personalAccounts.map(({ id, balance }) => [id, balance]),
    [
      ['first', 750],
      ['second', 0],
    ],
  );
  assert.deepEqual(
    state.personalAccounts.map((a) => a.balance),
    [750, 300],
  );
});

test('reconcileCloudWalletIntoLocal keeps one synced row and never mixes distinct membership histories', () => {
  const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const olderRemote = '11111111-1111-4111-8111-111111111111';
  const newerRemote = '22222222-2222-4222-8222-222222222222';
  const parsed = parseCloudSnapshot(
    {
      owner_id: ownerId,
      accounts: [
        {
          id: olderRemote,
          owner_id: ownerId,
          account_name: 'IndiGo BluChip',
          provider: 'indigo',
          category: 'airline',
          unit: 'BluChips',
          balance: 10783,
          tier: 'Blu 3',
          source: 'synced',
          balance_origin: 'partner',
          last_partner_sync_at: T1,
          revision: 1,
          tombstone_at: null,
          updated_at: T1,
        },
        {
          id: newerRemote,
          owner_id: ownerId,
          account_name: 'IndiGo BluChip',
          provider: 'indigo',
          category: 'airline',
          unit: 'BluChips',
          balance: 10800,
          tier: 'Blu 3',
          source: 'synced',
          balance_origin: 'partner',
          last_partner_sync_at: T3,
          revision: 1,
          tombstone_at: null,
          updated_at: T3,
        },
      ],
      expiries: [],
      balance_history: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          owner_id: ownerId,
          account_id: olderRemote,
          balance: 10783,
          balance_date: '2026-12-17',
          ordinal: 0,
          revision: 1,
          tombstone_at: null,
        },
        {
          id: '66666666-6666-4666-8666-666666666666',
          owner_id: ownerId,
          account_id: newerRemote,
          balance: 10800,
          balance_date: '2026-12-19',
          ordinal: 0,
          revision: 1,
          tombstone_at: null,
        },
      ],
    },
    ownerId,
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const localState: PersistedWalletState = {
    version: 2,
    ownerUserId: ownerId,
    hasCompletedOnboarding: true,
    personalAccounts: [],
    settings: {
      theme: 'light',
      expiryReminders: true,
      syncIssues: true,
      monthlySummary: false,
    },
    savedFeedIds: [],
  };

  const reconciled = reconcileCloudWalletIntoLocal(
    localState,
    parsed.snapshot,
    {},
    new Set(),
    false,
  );
  const indigoAccounts = reconciled.personalAccounts.filter(
    (account) => account.providerId === 'indigo',
  );
  assert.equal(indigoAccounts.length, 1);
  assert.equal(indigoAccounts[0]?.balance, 10800);
  assert.equal(indigoAccounts[0]?.id, `cloud-${newerRemote}`);
  assert.deepEqual(indigoAccounts[0]?.historyEntries, [
    { balance: 10800, date: '2026-12-19' },
  ]);

  const deviceOnly = {
    ...indigoAccounts[0]!,
    id: 'different-local-member',
    balance: 2,
    syncMemberKey: 'a'.repeat(64),
  };
  const competing = reconcileCloudWalletIntoLocal(
    { ...localState, personalAccounts: [deviceOnly] },
    { ...parsed.snapshot, accounts: [parsed.snapshot.accounts[1]!] },
    { [deviceOnly.id]: '33333333-3333-4333-8333-333333333333' },
    new Set(),
    false,
  );
  assert.deepEqual(
    competing.personalAccounts.map((account) => [
      account.id,
      account.balance,
      account.syncMemberKey,
    ]),
    [[`cloud-${newerRemote}`, 10800, undefined]],
  );
});

test('cloud profile restore applies theme and notification flags unless a profile write is pending', () => {
  const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const parsed = parseCloudSnapshot(
    {
      owner_id: ownerId,
      profile: {
        owner_id: ownerId,
        theme: 'dark',
        expiry_reminders: false,
        sync_issues: true,
        monthly_summary: true,
        revision: 3,
        updated_at: T2,
      },
      accounts: [],
      expiries: [],
      balance_history: [],
    },
    ownerId,
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.snapshot.profile?.theme, 'dark');
  assert.equal(parsed.snapshot.profile?.revision, 3);
  assert.equal('hideBalances' in (parsed.snapshot.profile ?? {}), false);

  const localState: PersistedWalletState = {
    version: 2,
    ownerUserId: ownerId,
    hasCompletedOnboarding: true,
    personalAccounts: [],
    settings: {
      theme: 'light',
      expiryReminders: true,
      syncIssues: true,
      monthlySummary: false,
    },
    savedFeedIds: [],
  };

  const applied = reconcileCloudWalletIntoLocal(
    localState,
    parsed.snapshot,
    {},
    new Set(),
    false,
  );
  assert.deepEqual(applied.settings, {
    theme: 'dark',
    expiryReminders: false,
    syncIssues: true,
    monthlySummary: true,
  });

  const pending = reconcileCloudWalletIntoLocal(
    localState,
    parsed.snapshot,
    {},
    new Set(),
    true,
  );
  assert.equal(pending.settings.theme, 'light');

  const writeArgs = mapProfileWriteArgs(ownerId, applied.settings, 3);
  assert.equal(writeArgs.p_theme, 'dark');
  assert.equal(writeArgs.p_expected_revision, 3);
  assert.equal('p_hide_balances' in writeArgs, false);
  assert.equal('p_replay_token' in writeArgs, false);
});
