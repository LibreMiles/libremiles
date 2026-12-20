import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createChunkedSecureStorage,
  normalizeSecureStoreKey,
  RawSecureStore,
  splitIntoUtf8Chunks,
} from '../auth/chunkedStorage';
import {
  isLocalDevAuthEnabled,
  isLocalSupabaseUrl,
  validateSupabasePublicConfig,
} from '../auth/config';
import { normalizeSupabaseAuthUser, parseOAuthCallbackUrl } from '../auth/callback';

interface PublicEnvModule {
  PUBLIC_SUPABASE_ENV_KEYS: readonly string[];
  stageSanitizedPublicEnv: (opts: {
    sourceDir: string;
    targetDir: string;
    env?: Record<string, string | undefined>;
  }) => {
    envFilePath: string | null;
    presentKeys: string[];
    missingKeys: string[];
    xcodeEnv: Record<string, string>;
  };
}

const publicEnvModulePath = path.resolve(__dirname, '../../../scripts/public-env.cjs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PUBLIC_SUPABASE_ENV_KEYS, stageSanitizedPublicEnv } = require(
  publicEnvModulePath
) as PublicEnvModule;

function makeSyntheticJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

function makeMemorySecureStore(maxBytes = 2048): {
  store: RawSecureStore;
  map: Map<string, string>;
} {
  const map = new Map<string, string>();
  const store: RawSecureStore = {
    async getItem(key) {
      return map.get(key) ?? null;
    },
    async setItem(key, value) {
      assert.ok(
        Buffer.byteLength(value, 'utf8') <= maxBytes,
        `Stored value for ${key} exceeded ${maxBytes} bytes`
      );
      map.set(key, value);
    },
    async removeItem(key) {
      map.delete(key);
    },
  };
  return { store, map };
}

test('createChunkedSecureStorage splits oversized UTF-8 payloads, cleans stale chunks, and deletes cleanly', async () => {
  const { store, map } = makeMemorySecureStore(64);
  const adapter = createChunkedSecureStorage(store, 40);

  const largePayload = JSON.stringify({
    access_token: 'tok_' + 'a'.repeat(110),
    user: { name: 'Asha ✈️🌍', email: 'asha@example.com' },
  });

  const chunks = splitIntoUtf8Chunks(largePayload, 40);
  assert.ok(chunks.length > 3);
  for (const chunk of chunks) {
    assert.ok(Buffer.byteLength(chunk, 'utf8') <= 40);
  }

  const key = 'sb-acjwapufyghhphvgypsb-auth-token';
  await adapter.setItem(key, largePayload);
  assert.equal(await adapter.getItem(key), largePayload);
  assert.equal(map.get(`${key}.__chunks`), String(chunks.length));
  assert.equal(map.has(key), false);

  // Overwriting with a shorter single-chunk value removes all old chunk keys
  await adapter.setItem(key, 'short-value');
  assert.equal(await adapter.getItem(key), 'short-value');
  assert.equal(map.has(`${key}.__chunks`), false);
  assert.equal(map.has(`${key}.__chunk_0`), false);

  // Missing chunk treats value as unavailable rather than corrupting JSON
  await adapter.setItem(key, largePayload);
  map.delete(`${key}.__chunk_1`);
  assert.equal(await adapter.getItem(key), null);

  await adapter.removeItem(key);
  assert.equal(map.size, 0);
  assert.equal(normalizeSecureStoreKey('sb:auth/token'), 'sb_auth_token');
});

test('validateSupabasePublicConfig accepts public publishable or anon keys and rejects secrets', () => {
  const okPublishable = validateSupabasePublicConfig({
    url: 'https://acjwapufyghhphvgypsb.supabase.co/',
    publishableKey: 'sb_publishable_example_public_key',
  });
  assert.equal(okPublishable.ok, true);
  if (okPublishable.ok) {
    assert.equal(okPublishable.config.url, 'https://acjwapufyghhphvgypsb.supabase.co');
  }

  const okAnonJwt = validateSupabasePublicConfig({
    url: 'https://acjwapufyghhphvgypsb.supabase.co',
    publishableKey: makeSyntheticJwt({ role: 'anon', ref: 'example' }),
  });
  assert.equal(okAnonJwt.ok, true);

  const missing = validateSupabasePublicConfig({ url: '', publishableKey: '' });
  assert.equal(missing.ok, false);

  const httpRejected = validateSupabasePublicConfig({
    url: 'http://acjwapufyghhphvgypsb.supabase.co',
    publishableKey: 'sb_publishable_example',
  });
  assert.equal(httpRejected.ok, false);

  for (const localUrl of [
    'http://127.0.0.1:54321/',
    'http://localhost:54321',
    'http://10.0.2.2:54321',
    'http://192.168.1.42:54321',
  ]) {
    const okLocal = validateSupabasePublicConfig({
      url: localUrl,
      publishableKey: 'sb_publishable_local_example',
    });
    assert.equal(okLocal.ok, true, `expected ${localUrl} to be accepted`);
    assert.equal(isLocalSupabaseUrl(localUrl), true);
  }

  assert.equal(isLocalSupabaseUrl('https://acjwapufyghhphvgypsb.supabase.co'), false);
  assert.equal(
    isLocalDevAuthEnabled({ flag: 'true', url: 'http://127.0.0.1:54321' }),
    true
  );
  assert.equal(
    isLocalDevAuthEnabled({ flag: 'false', url: 'http://127.0.0.1:54321' }),
    false
  );
  assert.equal(
    isLocalDevAuthEnabled({ flag: 'true', url: 'https://acjwapufyghhphvgypsb.supabase.co' }),
    false
  );

  const sbSecretRejected = validateSupabasePublicConfig({
    url: 'https://acjwapufyghhphvgypsb.supabase.co',
    publishableKey: 'sb_secret_never_bundle_me',
  });
  assert.equal(sbSecretRejected.ok, false);

  const googleSecretRejected = validateSupabasePublicConfig({
    url: 'https://acjwapufyghhphvgypsb.supabase.co',
    publishableKey: 'GOCSPX-never-bundle-me',
  });
  assert.equal(googleSecretRejected.ok, false);

  const serviceRoleRejected = validateSupabasePublicConfig({
    url: 'https://acjwapufyghhphvgypsb.supabase.co',
    publishableKey: makeSyntheticJwt({ role: 'service_role', ref: 'example' }),
  });
  assert.equal(serviceRoleRejected.ok, false);
});

test('parseOAuthCallbackUrl validates redirect URI, PKCE code, cancellation, and errors', () => {
  assert.deepEqual(
    parseOAuthCallbackUrl('libremiles://auth/callback?code=pkce-code-123#'),
    { status: 'success', code: 'pkce-code-123' }
  );

  assert.deepEqual(
    parseOAuthCallbackUrl('libremiles://auth/callback/?code=pkce-code-456'),
    { status: 'success', code: 'pkce-code-456' }
  );

  assert.deepEqual(
    parseOAuthCallbackUrl('libremiles://auth/callback?error=access_denied'),
    { status: 'cancelled' }
  );

  const serverError = parseOAuthCallbackUrl(
    'libremiles://auth/callback#error=server_error&error_description=Unable+to+exchange+external+code'
  );
  assert.equal(serverError.status, 'error');
  if (serverError.status === 'error') {
    assert.equal(serverError.message, 'Unable to exchange external code');
  }

  const wrongTarget = parseOAuthCallbackUrl('libremiles://other/path?code=pkce-code-123');
  assert.equal(wrongTarget.status, 'error');

  const implicitRejected = parseOAuthCallbackUrl(
    'libremiles://auth/callback#access_token=implicit-only'
  );
  assert.equal(implicitRejected.status, 'error');

  const missingCode = parseOAuthCallbackUrl('libremiles://auth/callback');
  assert.equal(missingCode.status, 'error');

  const normalizedUser = normalizeSupabaseAuthUser({
    id: 'user-123',
    email: 'traveler@example.com',
    user_metadata: {
      full_name: 'Asha Traveler',
      avatar_url: 'https://example.com/avatar.png',
    },
  });
  assert.deepEqual(normalizedUser, {
    id: 'user-123',
    email: 'traveler@example.com',
    fullName: 'Asha Traveler',
    avatarUrl: 'https://example.com/avatar.png',
    provider: 'google',
  });
  assert.equal(normalizeSupabaseAuthUser(null), null);
  assert.equal(normalizeSupabaseAuthUser({ id: '   ' }), null);
});

test('stageSanitizedPublicEnv copies only the two public Supabase variables and strips secrets', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'libremiles-env-test-'));
  try {
    const sourceDir = path.join(tmpRoot, 'source');
    const targetDir = path.join(tmpRoot, 'staged');
    fs.mkdirSync(sourceDir, { recursive: true });
    fs.mkdirSync(targetDir, { recursive: true });

    fs.writeFileSync(
      path.join(sourceDir, '.env'),
      [
        'EXPO_PUBLIC_SUPABASE_URL=https://wrong.supabase.co',
        'EXPO_PUBLIC_OTHER_FLAG=should-not-copy',
        'SUPABASE_SERVICE_ROLE_KEY=sb_secret_not_allowed',
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(
      path.join(sourceDir, '.env.local'),
      [
        'EXPO_PUBLIC_SUPABASE_URL=https://acjwapufyghhphvgypsb.supabase.co',
        'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test_only_123',
        'GOOGLE_CLIENT_SECRET=GOCSPX-strip-me',
        'UNRELATED_TOKEN=secret_token_value',
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(path.join(targetDir, '.env'), 'STALE_SECRET=bad\n', 'utf8');
    fs.writeFileSync(path.join(targetDir, '.env.production'), 'MORE_STALE=bad\n', 'utf8');

    const staged = stageSanitizedPublicEnv({
      sourceDir,
      targetDir,
      env: {
        PATH: '/usr/bin',
        EXPO_PUBLIC_LEAK: 'must-be-stripped',
        SUPABASE_SECRET_KEY: 'must-be-stripped',
      },
    });

    assert.deepEqual(staged.presentKeys, [...PUBLIC_SUPABASE_ENV_KEYS]);
    assert.deepEqual(staged.missingKeys, []);
    assert.equal(fs.existsSync(path.join(targetDir, '.env')), false);
    assert.equal(fs.existsSync(path.join(targetDir, '.env.production')), false);

    const written = fs.readFileSync(path.join(targetDir, '.env.local'), 'utf8');
    assert.equal(
      written,
      [
        'EXPO_PUBLIC_SUPABASE_URL=https://acjwapufyghhphvgypsb.supabase.co',
        'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test_only_123',
        '',
      ].join('\n')
    );

    assert.equal(staged.xcodeEnv.PATH, '/usr/bin');
    assert.equal(staged.xcodeEnv.EXPO_PUBLIC_LEAK, undefined);
    assert.equal(staged.xcodeEnv.SUPABASE_SECRET_KEY, undefined);
    assert.equal(
      staged.xcodeEnv.EXPO_PUBLIC_SUPABASE_URL,
      'https://acjwapufyghhphvgypsb.supabase.co'
    );
    assert.equal(
      staged.xcodeEnv.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      'sb_publishable_test_only_123'
    );

    // Only the two reviewed feature flags may pass through, and only literal true enables them.
    const pilot = stageSanitizedPublicEnv({ sourceDir, targetDir, env: {
      EXPO_PUBLIC_CURATED_FEED: 'true', EXPO_PUBLIC_FEED_EDITOR: 'unexpected',
      EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH: 'true',
    } });
    assert.equal(pilot.xcodeEnv.EXPO_PUBLIC_CURATED_FEED, 'true');
    assert.equal(pilot.xcodeEnv.EXPO_PUBLIC_FEED_EDITOR, 'false');
    assert.equal(pilot.xcodeEnv.EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH, undefined);

    // Rejects service_role / secret keys cleanly without writing target env file
    fs.writeFileSync(
      path.join(sourceDir, '.env.local'),
      [
        'EXPO_PUBLIC_SUPABASE_URL=https://acjwapufyghhphvgypsb.supabase.co',
        `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${makeSyntheticJwt({ role: 'service_role' })}`,
      ].join('\n'),
      'utf8'
    );
    assert.throws(() =>
      stageSanitizedPublicEnv({ sourceDir, targetDir, env: { PATH: '/usr/bin' } })
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
