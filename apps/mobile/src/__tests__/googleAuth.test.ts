import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createChunkedSecureStorage,
  normalizeSecureStoreKey,
  type RawSecureStore,
  splitIntoUtf8Chunks,
} from '../auth/chunkedStorage';
import {
  isLocalDevAuthEnabled,
  isLocalSupabaseUrl,
  localDevAuthErrorMessage,
  validateSupabasePublicConfig,
} from '../auth/config';
import {
  normalizeSupabaseAuthUser,
  parseOAuthCallbackUrl,
} from '../auth/callback';

interface ResolvedPublicEnv {
  values: Record<string, string>;
  presentKeys: string[];
  missingKeys: string[];
}

interface StagedPublicEnv {
  envFilePath: string | null;
  presentKeys: string[];
  missingKeys: string[];
  xcodeEnv: Record<string, string>;
}

interface PublicEnvModule {
  PUBLIC_SUPABASE_ENV_KEYS: readonly string[];
  stageSanitizedPublicEnv: (opts: {
    sourceDir: string;
    targetDir: string;
    env?: Record<string, string | undefined>;
  }) => StagedPublicEnv;
  resolveIPhonePublicEnv: (sourceDir: string) => ResolvedPublicEnv;
  stageResolvedPublicEnv: (opts: {
    targetDir: string;
    env?: Record<string, string | undefined>;
    resolved: ResolvedPublicEnv;
  }) => StagedPublicEnv;
}

const publicEnvModulePath = path.resolve(
  __dirname,
  '../../../scripts/public-env.cjs',
);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {
  PUBLIC_SUPABASE_ENV_KEYS,
  resolveIPhonePublicEnv,
  stageResolvedPublicEnv,
  stageSanitizedPublicEnv,
} = require(publicEnvModulePath) as PublicEnvModule;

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
        `Stored value for ${key} exceeded ${maxBytes} bytes`,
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
    access_token: `tok_${'a'.repeat(110)}`,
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
    assert.equal(
      okPublishable.config.url,
      'https://acjwapufyghhphvgypsb.supabase.co',
    );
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

  assert.equal(
    isLocalSupabaseUrl('https://acjwapufyghhphvgypsb.supabase.co'),
    false,
  );
  assert.equal(
    isLocalDevAuthEnabled({ flag: 'true', url: 'http://127.0.0.1:54321' }),
    true,
  );
  assert.equal(
    isLocalDevAuthEnabled({ flag: 'false', url: 'http://127.0.0.1:54321' }),
    false,
  );
  assert.equal(
    isLocalDevAuthEnabled({
      flag: 'true',
      url: 'https://acjwapufyghhphvgypsb.supabase.co',
    }),
    false,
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

test('localDevAuthErrorMessage maps only Local Dev Auth connection failures', () => {
  const unreachable =
    "Can't reach local Supabase. Start it on your Mac, then try again.";
  assert.equal(
    localDevAuthErrorMessage({
      message:
        'fetch failed: java.net.ConnectException: Failed to connect to /127.0.0.1:54321',
    }),
    unreachable,
  );
  assert.equal(
    localDevAuthErrorMessage({
      name: 'AuthRetryableFetchError',
      message: 'Failed to fetch',
    }),
    unreachable,
  );
  assert.equal(
    localDevAuthErrorMessage({
      name: 'AuthRetryableFetchError',
      message: 'HTTP 503',
      status: 503,
    }),
    'HTTP 503',
  );
  assert.equal(
    localDevAuthErrorMessage(new Error('Network request failed')),
    unreachable,
  );
  assert.equal(
    localDevAuthErrorMessage({ message: 'Invalid login credentials' }),
    'Invalid login credentials',
  );
  assert.equal(
    localDevAuthErrorMessage({ message: 'Email signups are disabled' }),
    'Email signups are disabled',
  );
  assert.equal(
    localDevAuthErrorMessage({}, 'Local dev sign-in failed unexpectedly.'),
    'Local dev sign-in failed unexpectedly.',
  );
});

test('parseOAuthCallbackUrl validates redirect URI, PKCE code, cancellation, and errors', () => {
  assert.deepEqual(
    parseOAuthCallbackUrl('libremiles://auth/callback?code=pkce-code-123#'),
    { status: 'success', code: 'pkce-code-123' },
  );

  assert.deepEqual(
    parseOAuthCallbackUrl('libremiles://auth/callback/?code=pkce-code-456'),
    { status: 'success', code: 'pkce-code-456' },
  );

  assert.deepEqual(
    parseOAuthCallbackUrl('libremiles://auth/callback?error=access_denied'),
    { status: 'cancelled' },
  );

  const serverError = parseOAuthCallbackUrl(
    'libremiles://auth/callback#error=server_error&error_description=Unable+to+exchange+external+code',
  );
  assert.equal(serverError.status, 'error');
  if (serverError.status === 'error') {
    assert.equal(serverError.message, 'Unable to exchange external code');
  }

  const wrongTarget = parseOAuthCallbackUrl(
    'libremiles://other/path?code=pkce-code-123',
  );
  assert.equal(wrongTarget.status, 'error');

  const implicitRejected = parseOAuthCallbackUrl(
    'libremiles://auth/callback#access_token=implicit-only',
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
  const tmpRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), 'libremiles-env-test-'),
  );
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
      'utf8',
    );
    fs.writeFileSync(
      path.join(sourceDir, '.env.local'),
      [
        'EXPO_PUBLIC_SUPABASE_URL=https://acjwapufyghhphvgypsb.supabase.co',
        'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test_only_123',
        'GOOGLE_CLIENT_SECRET=GOCSPX-strip-me',
        'UNRELATED_TOKEN=secret_token_value',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(targetDir, '.env'),
      'STALE_SECRET=bad\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(targetDir, '.env.production'),
      'MORE_STALE=bad\n',
      'utf8',
    );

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
      ].join('\n'),
    );

    assert.equal(staged.xcodeEnv.PATH, '/usr/bin');
    assert.equal(staged.xcodeEnv.EXPO_PUBLIC_LEAK, undefined);
    assert.equal(staged.xcodeEnv.SUPABASE_SECRET_KEY, undefined);
    assert.equal(
      staged.xcodeEnv.EXPO_PUBLIC_SUPABASE_URL,
      'https://acjwapufyghhphvgypsb.supabase.co',
    );
    assert.equal(
      staged.xcodeEnv.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      'sb_publishable_test_only_123',
    );

    // Rejects service_role / secret keys cleanly without writing target env file
    fs.writeFileSync(
      path.join(sourceDir, '.env.local'),
      [
        'EXPO_PUBLIC_SUPABASE_URL=https://acjwapufyghhphvgypsb.supabase.co',
        `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${makeSyntheticJwt({ role: 'service_role' })}`,
      ].join('\n'),
      'utf8',
    );
    assert.throws(() =>
      stageSanitizedPublicEnv({
        sourceDir,
        targetDir,
        env: { PATH: '/usr/bin' },
      }),
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('USB builds require .env.iphone and never borrow simulator or shell settings', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'libremiles-iphone-env-'));
  try {
    const sourceDir = path.join(root, 'source');
    const targetDir = path.join(root, 'staged');
    fs.mkdirSync(sourceDir);
    fs.writeFileSync(
      path.join(sourceDir, '.env.local'),
      [
        'EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321',
        'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_simulator_only',
      ].join('\n'),
    );
    assert.throws(
      () => resolveIPhonePublicEnv(sourceDir),
      /Create apps\/mobile\/\.env\.iphone/,
    );

    const iphone = path.join(sourceDir, '.env.iphone');
    const settings = (url: string, key: string) =>
      `EXPO_PUBLIC_SUPABASE_URL=${url}\nEXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${key}\n`;
    fs.writeFileSync(
      iphone,
      'EXPO_PUBLIC_SUPABASE_URL=https://usb-test.supabase.co\n',
    );
    assert.throws(
      () => resolveIPhonePublicEnv(sourceDir),
      /missing: EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY/,
    );
    fs.writeFileSync(
      iphone,
      settings('http://127.0.0.1:54321', 'sb_publishable_local'),
    );
    assert.throws(() => resolveIPhonePublicEnv(sourceDir), /hosted HTTPS/);
    fs.writeFileSync(
      iphone,
      settings(
        'https://replace-with-your-project.invalid',
        'REPLACE_WITH_HOSTED_PUBLISHABLE_KEY',
      ),
    );
    assert.throws(() => resolveIPhonePublicEnv(sourceDir), /hosted HTTPS/);
    fs.writeFileSync(
      iphone,
      settings(
        'https://usb-test.supabase.co',
        'REPLACE_WITH_HOSTED_PUBLISHABLE_KEY',
      ),
    );
    assert.throws(
      () => resolveIPhonePublicEnv(sourceDir),
      /publishable key or legacy anon key/,
    );
    fs.writeFileSync(
      iphone,
      settings('https://usb-test.supabase.co', 'sb_secret_test_only'),
    );
    assert.throws(
      () => resolveIPhonePublicEnv(sourceDir),
      /Refusing to bundle/,
    );

    const valid = settings(
      'https://usb-test.supabase.co',
      'sb_publishable_iphone_only',
    );
    for (const unsafe of [
      'EXPO_PUBLIC_SERVER_PASSWORD=test_only\n',
      'EXPO_PUBLIC_FUTURE_FLAG=sb_secret_test_only\n',
      `EXPO_PUBLIC_OTHER_KEY=${makeSyntheticJwt({ role: 'service_role' })}\n`,
    ]) {
      fs.writeFileSync(iphone, valid + unsafe);
      assert.throws(
        () => resolveIPhonePublicEnv(sourceDir),
        /Refusing to bundle/,
      );
    }

    fs.writeFileSync(
      iphone,
      valid +
        [
          'EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=false',
          'EXPO_PUBLIC_DEBUG_MODE=true',
          'EXPO_PUBLIC_FUTURE_FLAG=from-iphone',
          'EXPO_PUBLIC_EMPTY=',
          'DATABASE_PASSWORD=not-public',
          'NODE_OPTIONS=not-from-env-file',
        ].join('\n'),
    );
    const staged = stageResolvedPublicEnv({
      targetDir,
      resolved: resolveIPhonePublicEnv(sourceDir),
      env: {
        PATH: '/usr/bin',
        EXPO_PUBLIC_SUPABASE_URL: 'https://wrong.supabase.co',
        EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_wrong',
        EXPO_PUBLIC_DEBUG_MODE: 'false',
        EXPO_PUBLIC_FUTURE_FLAG: 'from-shell',
        EXPO_PUBLIC_EMPTY: 'from-shell',
        EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH: 'true',
      },
    });
    assert.equal(staged.xcodeEnv.PATH, '/usr/bin');
    assert.equal(
      staged.xcodeEnv.EXPO_PUBLIC_SUPABASE_URL,
      'https://usb-test.supabase.co',
    );
    assert.equal(
      staged.xcodeEnv.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      'sb_publishable_iphone_only',
    );
    assert.equal(staged.xcodeEnv.EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH, 'false');
    assert.equal(staged.xcodeEnv.EXPO_PUBLIC_DEBUG_MODE, 'true');
    assert.equal(staged.xcodeEnv.EXPO_PUBLIC_FUTURE_FLAG, 'from-iphone');
    assert.equal(staged.xcodeEnv.EXPO_PUBLIC_EMPTY, '');
    assert.equal(staged.xcodeEnv.DATABASE_PASSWORD, undefined);
    assert.equal(staged.xcodeEnv.NODE_OPTIONS, undefined);
    const stagedFile = fs.readFileSync(
      path.join(targetDir, '.env.local'),
      'utf8',
    );
    assert.match(stagedFile, /^EXPO_PUBLIC_DEBUG_MODE=true$/m);
    assert.doesNotMatch(
      stagedFile,
      /simulator_only|sb_publishable_wrong|DATABASE_PASSWORD|NODE_OPTIONS|from-shell/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
