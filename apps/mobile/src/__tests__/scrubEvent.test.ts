import assert from 'node:assert/strict';
import test from 'node:test';
import {
  redactObservabilityText,
  scrubSentryEvent,
} from '../observability/scrubEvent';

// All values below are fake fixtures, never real credentials or balances.
const FAKE = {
  email: 'ashish.fake@example.com',
  memberId: 'AI9876543210',
  balance: '43,542',
  balancePlain: '128206',
  token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.fakesignaturevalue',
  url: 'https://www.airindia.com/my-account?memberId=AI9876543210&token=secretvalue',
};

test('redactObservabilityText strips emails, tokens, ids, balances and URL queries', () => {
  const redacted = redactObservabilityText(
    `sync failed for ${FAKE.email} member=${FAKE.memberId} balance=${FAKE.balance} ` +
      `points ${FAKE.balancePlain} Authorization: Bearer abc.def.ghi ${FAKE.token} ${FAKE.url}`,
  );
  for (const secret of [
    FAKE.email,
    FAKE.memberId,
    FAKE.balance,
    FAKE.balancePlain,
    'abc.def.ghi',
    'fakesignaturevalue',
    'secretvalue',
    'memberId=',
  ]) {
    assert.equal(redacted.includes(secret), false, `leaked: ${secret}`);
  }
  const redactedUrlMatch = redacted.match(/https?:\/\/\S+/);
  assert.notEqual(redactedUrlMatch, null);
  const redactedUrl = new URL(redactedUrlMatch![0].replace(/[),.;!?]+$/, ''));
  assert.equal(redactedUrl.protocol, 'https:');
  assert.equal(redactedUrl.hostname, 'www.airindia.com');
  assert.equal(redactedUrl.pathname, '/my-account');
});

test('scrubSentryEvent keeps only allowlisted fields', () => {
  const scrubbed = scrubSentryEvent({
    event_id: 'abc123',
    timestamp: 1797770000,
    level: 'error',
    platform: 'javascript',
    environment: 'production',
    release: '0.1.1',
    message: { formatted: `failed for ${FAKE.email} balance ${FAKE.balance}` },
    exception: {
      values: [
        {
          type: 'TypeError',
          value: `member ${FAKE.memberId} token=${FAKE.token}`,
          stacktrace: {
            frames: [
              {
                filename: '/Users/someone/app/src/sync.ts',
                function: 'syncAccount',
                lineno: 42,
                colno: 7,
                in_app: true,
                context_line: `const balance = ${FAKE.balancePlain};`,
                vars: { memberId: FAKE.memberId },
              },
            ],
          },
        },
      ],
    },
    tags: {
      service: 'mobile',
      platform: 'ios',
      error_code: 'sync_failed',
      program: 'air-india',
      user_email: FAKE.email,
      member_id: FAKE.memberId,
    },
    contexts: {
      os: { name: 'iOS', version: '26.1.2' },
      device: { name: 'Fake iPhone', id: 'device-uuid-1234' },
      app: { app_version: '0.1.1', app_identifier: 'org.libremiles.app' },
    },
    user: { id: 'user-123', email: FAKE.email },
    request: { url: FAKE.url, headers: { Authorization: 'Bearer abc' } },
    breadcrumbs: [{ message: `visited ${FAKE.url}` }],
    extra: { balance: FAKE.balance, pageHtml: '<html>account page</html>' },
  });

  const serialised = JSON.stringify(scrubbed);
  for (const secret of [
    FAKE.email,
    FAKE.memberId,
    FAKE.balance,
    FAKE.balancePlain,
    'fakesignaturevalue',
    'secretvalue',
    'device-uuid-1234',
    'user-123',
    'pageHtml',
    'breadcrumbs',
    'request',
    '/Users/someone',
  ]) {
    assert.equal(serialised.includes(secret), false, `leaked: ${secret}`);
  }

  assert.equal(scrubbed.level, 'error');
  assert.equal(scrubbed.environment, 'production');
  assert.equal(scrubbed.release, '0.1.1');
  assert.deepEqual(scrubbed.tags, {
    service: 'mobile',
    platform: 'ios',
    error_code: 'sync_failed',
    program: 'air-india',
  });
  const contexts = scrubbed.contexts as Record<string, Record<string, unknown>>;
  assert.deepEqual(contexts.os, { name: 'iOS', version: '26' });
  const exception = scrubbed.exception as {
    values: { stacktrace: { frames: Record<string, unknown>[] } }[];
  };
  assert.equal(exception.values[0]?.stacktrace.frames[0]?.filename, 'sync.ts');
  assert.equal(
    exception.values[0]?.stacktrace.frames[0]?.function,
    'syncAccount',
  );
});

test('scrubSentryEvent drops invalid levels and non-slug tag values', () => {
  const scrubbed = scrubSentryEvent({
    level: 'error; DROP TABLE',
    tags: { service: 'mobile app with spaces', program: 'indigo' },
  });
  assert.equal('level' in scrubbed, false);
  assert.deepEqual(scrubbed.tags, { program: 'indigo' });
});
