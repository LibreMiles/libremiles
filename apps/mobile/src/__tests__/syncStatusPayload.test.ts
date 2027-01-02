import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSyncStatusPayload,
  syncErrorCodeFromMessage,
  syncStepForPilotFailure,
} from '../observability/syncStatusPayload';

test('success payload contains only allowlisted fields', () => {
  const payload = buildSyncStatusPayload({
    partner: 'air-india',
    outcome: 'success',
    syncStep: 'save',
    appVersion: '0.1.2',
  });
  assert.deepEqual(payload, {
    p_partner: 'air-india',
    p_outcome: 'success',
    p_error_code: null,
    p_sync_step: 'save',
    p_app_version: '0.1.2',
  });
  assert.equal(JSON.stringify(payload).includes('balance'), false);
});

test('failure payload sanitises free-form codes', () => {
  const payload = buildSyncStatusPayload({
    partner: 'accor',
    outcome: 'failure',
    errorCode: 'user@example.com balance 43542',
    syncStep: 'member 123456789',
    appVersion: '0.1.2',
  });
  assert.equal(payload?.p_error_code, 'sync_failed');
  assert.equal(payload?.p_sync_step, 'sync');
});

test('valid-looking identifiers are replaced by allowlisted values', () => {
  const payload = buildSyncStatusPayload({
    partner: 'accor',
    outcome: 'failure',
    errorCode: 'member_123456789',
    syncStep: 'email_123456789',
    appVersion: '0.1.2',
  });
  assert.equal(payload?.p_error_code, 'sync_failed');
  assert.equal(payload?.p_sync_step, 'sync');
});

test('only bounded numeric release versions are sent', () => {
  for (const appVersion of ['0.1.2-member123', '0.1.12345', '0.1.2\n']) {
    assert.equal(
      buildSyncStatusPayload({
        partner: 'accor',
        outcome: 'success',
        appVersion,
      }),
      null,
    );
  }
});

test('unknown partner or bad version is dropped', () => {
  assert.equal(
    buildSyncStatusPayload({
      partner: 'custom',
      outcome: 'success',
      appVersion: '0.1.2',
    }),
    null,
  );
  assert.equal(
    buildSyncStatusPayload({
      partner: 'indigo',
      outcome: 'success',
      appVersion: 'x',
    }),
    null,
  );
});

test('error messages map to stable codes without leaking text', () => {
  assert.equal(syncErrorCodeFromMessage('Accor is taking too long'), 'timeout');
  assert.equal(
    syncErrorCodeFromMessage("couldn't find your signed-in account"),
    'not_signed_in',
  );
  assert.equal(
    syncErrorCodeFromMessage('account doesn’t match linked account'),
    'account_mismatch',
  );
  assert.equal(
    syncErrorCodeFromMessage(
      'This membership doesn’t match your linked wallet account. Your saved balance is unchanged. Sign in with the linked membership, or unlink it from Wallet before syncing another.',
    ),
    'account_mismatch',
  );
  assert.equal(
    syncErrorCodeFromMessage('something else entirely'),
    'sync_failed',
  );
});

test('save failures use the save step', () => {
  assert.equal(syncStepForPilotFailure(true), 'save');
  assert.equal(syncStepForPilotFailure(false), 'sync');
});

import {
  cachedPartnerSyncRow,
  parsePartnerSyncStatusRows,
  partnerSyncCacheIsFresh,
  partnerSyncStatusLabel,
} from '../observability/partnerSyncStatus';

test('aggregate rows parse and label as community, distinct from own sync', () => {
  const rows = parsePartnerSyncStatusRows([
    {
      partner: 'air-india',
      status: 'operational',
      events_24h: 20,
      success_rate_1h: 0.9,
      success_rate_24h: 0.95,
      last_success_at: '2026-12-22T06:00:00Z',
    },
    { partner: 'custom', status: 'down' },
    'junk',
  ]);
  assert.equal(rows.length, 1);
  const now = Date.parse('2026-12-22T08:30:00Z');
  assert.equal(
    partnerSyncStatusLabel(rows[0], now),
    'Sync operational · last successful sync about 2h ago (community reports)',
  );
  assert.match(
    partnerSyncStatusLabel(rows[0], Date.parse('2026-12-22T06:59:59Z'))!,
    /this hour/,
  );
  assert.match(
    partnerSyncStatusLabel(rows[0], Date.parse('2026-12-22T07:00:00Z'))!,
    /last hour/,
  );
  assert.match(
    partnerSyncStatusLabel(rows[0], now + 3_600_000)!,
    /3h ago \(community reports\)/,
  );
  assert.equal(partnerSyncStatusLabel(undefined, now), null);
  assert.equal(
    partnerSyncStatusLabel({ ...rows[0]!, status: 'unknown' }, now),
    null,
  );
  assert.equal(rows[0]?.successRate1h, 0.9);
});

test('stale community cache is ignored on mount and after expiry', () => {
  const rows = parsePartnerSyncStatusRows([
    {
      partner: 'air-india',
      status: 'operational',
      events_24h: 20,
      success_rate_1h: 1,
      success_rate_24h: 0.95,
      last_success_at: '2026-12-22T06:00:00Z',
    },
  ]);
  const cache = { at: 1_000, rows };
  assert.equal(partnerSyncCacheIsFresh(cache, 1_000 + 4 * 60_000), true);
  assert.equal(
    cachedPartnerSyncRow(cache, 'air-india', 1_000 + 4 * 60_000)?.status,
    'operational',
  );
  assert.equal(partnerSyncCacheIsFresh(cache, 1_000 + 5 * 60_000), false);
  assert.equal(
    cachedPartnerSyncRow(cache, 'air-india', 1_000 + 5 * 60_000),
    undefined,
  );
});
