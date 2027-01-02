import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearDebugEntries,
  formatLastSyncedToCloud,
  getDebugEntries,
  isDebugModeEnabled,
  recordDebugError,
  recordDebugEvent,
  redactDebugText,
} from '../utils/debugLog';

test('debug mode is disabled by default and enabled only by explicit flag', () => {
  assert.equal(isDebugModeEnabled({}), false);
  assert.equal(isDebugModeEnabled({ EXPO_PUBLIC_DEBUG_MODE: 'false' }), false);
  assert.equal(isDebugModeEnabled({ EXPO_PUBLIC_DEBUG_MODE: '0' }), false);
  assert.equal(isDebugModeEnabled({ EXPO_PUBLIC_DEBUG_MODE: 'true' }), true);
  assert.equal(isDebugModeEnabled({ EXPO_PUBLIC_DEBUG_MODE: '1' }), true);
  assert.equal(isDebugModeEnabled({ EXPO_PUBLIC_DEBUG_MODE: ' TRUE ' }), true);
});

test('debug log records nothing when flag is disabled and redacts sensitive text when enabled', () => {
  clearDebugEntries();
  recordDebugEvent('error', 'Test', 'Should not be captured', {
    env: { EXPO_PUBLIC_DEBUG_MODE: 'false' },
  });
  assert.equal(getDebugEntries().length, 0);

  const redacted = redactDebugText(
    'Authorization: Bearer abc.def.ghi token=secret123 user@example.com eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.signaturehere',
  );
  assert.equal(redacted.includes('abc.def.ghi'), false);
  assert.equal(redacted.includes('user@example.com'), false);
  assert.equal(redacted.includes('signaturehere'), false);

  recordDebugError(
    'CloudSync',
    new Error('failed apikey=my_secret_key'),
    'PGRST202',
    {
      EXPO_PUBLIC_DEBUG_MODE: 'true',
    },
  );
  const list = getDebugEntries();
  assert.equal(list.length, 1);
  assert.equal(list[0]?.code, 'PGRST202');
  assert.equal(list[0]?.message.includes('my_secret_key'), false);
  clearDebugEntries();
});

test('formatLastSyncedToCloud formats relative times clearly', () => {
  const now = Date.parse('2026-12-19T12:00:00.000Z');
  assert.equal(formatLastSyncedToCloud(null, now), 'Not synced to cloud yet');
  assert.equal(
    formatLastSyncedToCloud('2026-12-19T11:59:40.000Z', now),
    'Last synced to cloud just now',
  );
  assert.equal(
    formatLastSyncedToCloud('2026-12-19T11:55:00.000Z', now),
    'Last synced to cloud 5m ago',
  );
  assert.equal(
    formatLastSyncedToCloud('2026-12-19T09:00:00.000Z', now),
    'Last synced to cloud 3h ago',
  );
  assert.equal(
    formatLastSyncedToCloud('2026-12-17T12:00:00.000Z', now),
    'Last synced to cloud 2d ago',
  );
});
