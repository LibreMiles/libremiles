const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  parseVersion,
  stampVersion,
  unsignedReleaseGradle,
  verifyIdentity,
} = require('./prepare-android-release.cjs');
const { releaseConfig, expectedProject } = require('./build-beta-apk.cjs');

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-beta-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('canonical release version and monotonic Android version code', () => {
  assert.deepEqual(parseVersion('v0.2.0'), {
    version: '0.2.0',
    versionCode: 200000,
  });
  assert.ok(
    parseVersion('v0.99.99999').versionCode <
      parseVersion('v1.0.0').versionCode,
  );
  for (const bad of [
    'nightly',
    'v0.0.0',
    'v0.100.0',
    'v1.00.0',
    'v0.0.100000',
    'v211.0.0',
  ])
    assert.throws(() => parseVersion(bad));
});

test('stamp versionCode but reject wrong tagged version/package', (t) => {
  const dir = temp(t),
    app = path.join(dir, 'app.json'),
    pkg = path.join(dir, 'package.json');
  fs.writeFileSync(pkg, JSON.stringify({ version: '0.2.0' }));
  const save = (packageName) =>
    fs.writeFileSync(
      app,
      JSON.stringify({
        expo: { version: '0.2.0', android: { package: packageName } },
      }),
    );
  save('org.libremiles.app.staging');
  assert.throws(() => stampVersion('v0.2.0', app, pkg));
  save('org.libremiles.app');
  stampVersion('v0.2.0', app, pkg);
  assert.equal(
    JSON.parse(fs.readFileSync(app)).expo.android.versionCode,
    200000,
  );
  assert.throws(() => stampVersion('v0.2.1', app, pkg));
});

test('Gradle release has no signing key or debug fallback', () => {
  const debug = 'debug { signingConfig signingConfigs.debug }',
    release = 'release { signingConfig signingConfigs.debug }';
  assert.equal(
    unsignedReleaseGradle(debug + release),
    debug + 'release { signingConfig null }',
  );
  for (const template of [
    debug,
    release + release,
    'release { signingConfig signingConfigs.release }',
  ])
    assert.throws(() => unsignedReleaseGradle(template));
});

test('staging and production have distinct independent reference pins', () => {
  const stage = 'a'.repeat(20),
    prod = 'b'.repeat(20);
  const env = {
    ANDROID_STAGING_PROJECT_REF: stage,
    ANDROID_PRODUCTION_PROJECT_REF: prod,
  };
  assert.equal(expectedProject('staging', env), stage);
  assert.equal(expectedProject('production', env), prod);
  assert.throws(() =>
    expectedProject('production', {
      ...env,
      ANDROID_PRODUCTION_PROJECT_REF: stage,
    }),
  );
  assert.throws(() => expectedProject('production', {}));
  assert.throws(() => expectedProject('anything', env));
});

test('release config requires explicit hosted target, public key and no dev flags', (t) => {
  const dir = temp(t),
    file = path.join(dir, 'candidate.env'),
    ref = 'a'.repeat(20);
  const config = (url, key, extra = '') =>
    fs.writeFileSync(
      file,
      'EXPO_PUBLIC_SUPABASE_URL=' +
        url +
        '\nEXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=' +
        key +
        '\n' +
        extra,
    );
  const url = 'https://' + ref + '.supabase.co',
    pub = 'sb_publishable_fixture';
  config(url, pub);
  assert.equal(releaseConfig(file, ref).EXPO_PUBLIC_SUPABASE_URL, url);
  assert.throws(() => releaseConfig(file, 'b'.repeat(20)));
  for (const [host, key, extra] of [
    [url, 'sb_secret_fixture', ''],
    [url, pub, 'EXPO_PUBLIC_DEBUG_MODE=true'],
    [url, pub, 'EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true'],
    [url, pub, 'EXPO_PUBLIC_ARBITRARY=yes'],
    [url, pub, 'EXPO_PUBLIC_SENTRY_DSN=api-token'],
    [url, pub, 'EXPO_PUBLIC_SENTRY_DSN=https://user:password@host.com/project'],
    ['https://evil.invalid', pub, ''],
  ]) {
    config(host, key, extra);
    assert.throws(() => releaseConfig(file, ref));
  }
});

const badging =
  "package: name='org.libremiles.app' versionCode='200000' versionName='0.2.0'\nsdkVersion:'24'";
const pin = 'ab'.repeat(32),
  certs =
    'Signer #1 certificate DN: CN=Example\nSigner #1 certificate SHA-256 digest: ' +
    pin;
const entries = [
  'assets/index.android.bundle',
  ...['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64'].map(
    (x) => 'lib/' + x + '/libreactnative.so',
  ),
].join('\n');

test('manifest, universal ABI set and signing identity are independently checked', () => {
  const read = (m, c, f) => verifyIdentity('v0.2.0', m, c, f, pin);
  assert.equal(read(badging, certs, entries).minSdk, 24);
  for (const mutated of [
    badging + '\napplication-debuggable',
    badging.replace('200000', '1'),
    badging.replace('0.2.0', '0.1.6'),
    badging.replace('org.libremiles.app', 'another.app'),
  ])
    assert.throws(() => read(mutated, certs, entries));
  for (const mutated of [
    certs.replace(pin, 'cd'.repeat(32)),
    certs.replace('CN=Example', 'CN=Android Debug'),
    certs + '\nSigner #2 certificate SHA-256 digest: ' + pin,
  ])
    assert.throws(() => read(badging, mutated, entries));
  assert.throws(() =>
    read(badging, certs, entries.replace('assets/index.android.bundle', '')),
  );
  assert.throws(() =>
    read(badging, certs, entries.replace('lib/x86/libreactnative.so', '')),
  );
});
