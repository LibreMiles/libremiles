import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSyncStatusPayload,
  syncErrorCodeFromMessage,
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

test('unknown partner or bad version is dropped', () => {
  assert.equal(
    buildSyncStatusPayload({ partner: 'custom', outcome: 'success', appVersion: '0.1.2' }),
    null,
  );
  assert.equal(
    buildSyncStatusPayload({ partner: 'indigo', outcome: 'success', appVersion: 'x' }),
    null,
  );
});

test('error messages map to stable codes without leaking text', () => {
  assert.equal(syncErrorCodeFromMessage('Accor is taking too long'), 'timeout');
  assert.equal(syncErrorCodeFromMessage("couldn't find your signed-in account"), 'not_signed_in');
  assert.equal(syncErrorCodeFromMessage('account doesn’t match linked account'), 'account_mismatch');
  assert.equal(syncErrorCodeFromMessage('something else entirely'), 'sync_failed');
});
