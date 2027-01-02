import assert from 'node:assert/strict';
import test from 'node:test';
import {
  prepareAccountDeletion,
  checkAccountDeletion,
  requestAccountDeletion,
  type AccountDeletionResult,
} from '../auth/accountDeletion';
import {
  acceptCloudWalletNotice,
  eraseDeletedOwnerCloudState,
  getCloudWalletStatus,
} from '../data/cloudWallet';
import {
  createDefaultUserWalletState,
  getUserWalletStorageKey,
  ScopedWalletSessionCoordinator,
} from '../data/walletStore';
import { createSyncReportingPreference } from '../observability/syncReportingPreferenceState';

const config = {
  url: 'http://127.0.0.1:55731',
  publishableKey: 'synthetic-publishable-key',
};

test('permanent deletion authenticates only with the captured token and explicitly confirms', async () => {
  const send: typeof fetch = async (input, options) => {
    assert.equal(input, `${config.url}/functions/v1/delete-account`);
    assert.equal(options?.method, 'POST');
    assert.equal(
      new Headers(options?.headers).get('Authorization'),
      'Bearer synthetic-owner-token',
    );
    assert.equal(
      new Headers(options?.headers).get('apikey'),
      config.publishableKey,
    );
    assert.deepEqual(JSON.parse(String(options?.body)), { confirm: true });
    return Response.json({ deleted: true }, { status: 200 });
  };
  assert.equal(
    await requestAccountDeletion(config, 'synthetic-owner-token', send),
    'deleted',
  );
});

test('HTTP status, exact success shape and ambiguous failure never get conflated', async () => {
  const cases: [number, Record<string, unknown>, AccountDeletionResult][] = [
    [201, { deleted: true }, 'delete_unconfirmed'],
    [200, { deleted: true, code: 'unavailable' }, 'unavailable'],
    [200, { deleted: false }, 'delete_unconfirmed'],
    [401, { code: 'unauthorized' }, 'unauthorized'],
    [401, { deleted: true }, 'unauthorized'],
    [403, { code: 'reauth_required' }, 'reauth_required'],
    [503, { code: 'reauth_required' }, 'delete_unconfirmed'],
    [503, { code: 'delete_unconfirmed' }, 'delete_unconfirmed'],
    [400, { code: 'invalid_confirmation' }, 'invalid_confirmation'],
  ];
  for (const [status, json, expected] of cases) {
    assert.equal(
      await requestAccountDeletion(config, 'synthetic', async () =>
        Response.json(json, { status }),
      ),
      expected,
    );
  }
  assert.equal(
    await requestAccountDeletion(config, 'synthetic', async () => {
      throw Error('Response lost after sending request');
    }),
    'delete_unconfirmed',
  );
  assert.equal(
    await requestAccountDeletion(config, 'synthetic', async () => {
      return new Response('Did not receive usable JSON', { status: 200 });
    }),
    'delete_unconfirmed',
  );
});

test('device erasure fences writes only for the old UID, leaving a different UID and guest storage alone', async () => {
  const disk = new Map<string, string>();
  const store = {
    async getItem(key: string) {
      return disk.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      disk.set(key, value);
    },
    async removeItem(key: string) {
      disk.delete(key);
    },
  };
  const oldId = 'retired-old-uid';
  const newIdForSameEmail = 'fresh-uid-same-email';
  const otherId = 'another-owner';
  disk.set('libremiles.wallet.state.v1', 'legacy-data');
  const wallet = new ScopedWalletSessionCoordinator(store);
  wallet.setAuthenticatedUser(oldId);
  await wallet.hydrateActiveUser();
  assert.equal(
    wallet.commitForActiveUser(oldId, (state) => ({
      ...state,
      savedFeedIds: ['old-bookmark'],
    })).ok,
    true,
  );
  wallet.pauseWritesForDeletion(oldId);
  assert.equal(wallet.commitForActiveUser(oldId, (state) => state).ok, false);
  await wallet.flushWrites();
  await store.removeItem(getUserWalletStorageKey(oldId));
  disk.set(
    getUserWalletStorageKey(otherId),
    JSON.stringify(createDefaultUserWalletState(otherId)),
  );
  wallet.setAuthenticatedUser(newIdForSameEmail);
  const newWallet = await wallet.hydrateActiveUser();
  assert.deepEqual(newWallet.state.savedFeedIds, []);
  assert.equal(newWallet.state.ownerUserId, newIdForSameEmail);
  assert.equal(disk.get('libremiles.wallet.state.v1'), 'legacy-data');

  const cloudTime = '2026-12-25T08:00:00Z';
  assert.equal(
    (await acceptCloudWalletNotice(store, oldId, cloudTime)).ok,
    true,
  );
  assert.equal(
    (await acceptCloudWalletNotice(store, otherId, cloudTime)).ok,
    true,
  );
  await eraseDeletedOwnerCloudState(store, oldId);
  assert.equal(
    (await acceptCloudWalletNotice(store, oldId, cloudTime)).ok,
    false,
  );
  assert.equal((await getCloudWalletStatus(store, otherId)).ok, true);
  assert.equal(disk.has(getUserWalletStorageKey(otherId)), true);

  const reports = createSyncReportingPreference(store);
  await reports.setSyncReportingEnabled(oldId, true);
  await reports.setSyncReportingEnabled(otherId, true);
  const oldReportingSignal = reports.getSyncReportingRevocationSignal(oldId);
  await reports.eraseDeletedOwnerReportingPreference(oldId);
  assert.equal(oldReportingSignal.aborted, true);
  assert.equal(await reports.getSyncReportingEnabled(oldId), false);
  assert.equal(await reports.getSyncReportingEnabled(otherId), true);
  await assert.rejects(reports.setSyncReportingEnabled(oldId, true));
});

test('a prepared status ticket is bound to the original UID; checking never resends deletion or sends the new user’s bearer', async () => {
  const original = '10600000-0000-4000-b000-000000000001';
  const recreated = '10600000-0000-4000-b000-000000000002';
  const ticket = `v1.${original}.1798000000.${'X'.repeat(43)}`;
  const prepared = await prepareAccountDeletion(
    config,
    'fresh-original-token',
    original,
    async (_, init) => {
      assert.equal(
        new Headers(init?.headers).get('authorization'),
        'Bearer fresh-original-token',
      );
      assert.deepEqual(JSON.parse(String(init?.body)), { prepare: true });
      return Response.json({ ticket });
    },
  );
  assert.equal(prepared.ticket, ticket);
  assert.equal(
    (
      await prepareAccountDeletion(config, 'fresh-token', recreated, async () =>
        Response.json({ ticket }),
      )
    ).error,
    'unavailable',
  );
  const seen: unknown[] = [];
  let status = 200;
  let reply: object = { deleted: true };
  const send: typeof fetch = async (_, init) => {
    assert.equal(new Headers(init?.headers).has('authorization'), false);
    seen.push(JSON.parse(String(init?.body)));
    return Response.json(reply, { status });
  };
  assert.equal(
    await checkAccountDeletion(config, recreated, ticket, send),
    'unknown',
  );
  assert.equal(seen.length, 0);
  assert.equal(
    await checkAccountDeletion(config, original, ticket, send),
    'deleted',
  );
  assert.deepEqual(seen, [{ status: ticket }]);
  reply = { deleted: false };
  assert.equal(
    await checkAccountDeletion(config, original, ticket, send),
    'exists',
  );
  for (const code of [401, 403, 404, 500, 503]) {
    status = code;
    reply = { deleted: true };
    assert.equal(
      await checkAccountDeletion(config, original, ticket, send),
      'unknown',
    );
  }
  status = 403;
  reply = { code: 'invalid_status_ticket' };
  assert.equal(
    await checkAccountDeletion(config, original, ticket, send),
    'ticket_invalid',
  );
  reply = { code: 'invalid_status_ticket', deleted: true };
  assert.equal(
    await checkAccountDeletion(config, original, ticket, send),
    'unknown',
  );
  assert.equal(
    await checkAccountDeletion(config, original, null, send),
    'unknown',
  );
  status = 200;
  reply = { deleted: true, extra: true };
  assert.equal(
    await checkAccountDeletion(config, original, ticket, send),
    'unknown',
  );
});
