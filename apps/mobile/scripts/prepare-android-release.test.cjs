const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  parseVersion,
  stampVersion,
  patchBuildGradle,
  configureSigning,
} = require('./prepare-android-release.cjs');

test('parseVersion derives a monotonic versionCode', () => {
  assert.deepEqual(parseVersion('v0.1.3'), { version: '0.1.3', versionCode: 100003 });
  assert.ok(parseVersion('v0.1.1000').versionCode < parseVersion('v0.2.0').versionCode);
  assert.throws(() => parseVersion('nightly'));
});

test('stampVersion writes version and android.versionCode', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-apk-'));
  const appJson = path.join(dir, 'app.json');
  fs.writeFileSync(appJson, JSON.stringify({ expo: { version: '0.1.2', android: { package: 'org.libremiles.app' } } }));
  stampVersion('v0.2.0', appJson);
  const app = JSON.parse(fs.readFileSync(appJson, 'utf8'));
  assert.equal(app.expo.version, '0.2.0');
  assert.equal(app.expo.android.versionCode, 200000);
  assert.equal(app.expo.android.package, 'org.libremiles.app');
});

const TEMPLATE_GRADLE = `
android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            signingConfig signingConfigs.debug
        }
    }
}
`;

test('patchBuildGradle adds release config and repoints release build type', () => {
  const patched = patchBuildGradle(TEMPLATE_GRADLE);
  assert.match(patched, /release \{\n\s+storeFile file\('release\.keystore'\)/);
  assert.match(patched, /signingConfig signingConfigs\.release/);
  assert.equal((patched.match(/signingConfig signingConfigs\.debug/g) || []).length, 1); // debug build type unchanged
});

test('configureSigning: no secrets = debug fallback, partial = error', () => {
  assert.deepEqual(configureSigning({}), { signed: false });
  assert.throws(() => configureSigning({ ANDROID_KEY_ALIAS: 'x' }), /Partial/);
});

test('configureSigning: full secrets write keystore and patch gradle', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-apk-'));
  fs.mkdirSync(path.join(dir, 'app'));
  fs.writeFileSync(path.join(dir, 'app', 'build.gradle'), TEMPLATE_GRADLE);
  fs.writeFileSync(path.join(dir, 'gradle.properties'), '');
  const env = {
    ANDROID_KEYSTORE_BASE64: Buffer.from('fake-keystore').toString('base64'),
    ANDROID_KEYSTORE_PASSWORD: 'store-pw',
    ANDROID_KEY_ALIAS: 'libremiles',
    ANDROID_KEY_PASSWORD: 'key-pw',
  };
  assert.deepEqual(configureSigning(env, dir), { signed: true });
  assert.equal(fs.readFileSync(path.join(dir, 'app', 'release.keystore'), 'utf8'), 'fake-keystore');
  assert.match(fs.readFileSync(path.join(dir, 'gradle.properties'), 'utf8'), /LIBREMILES_KEY_ALIAS=libremiles/);
});
