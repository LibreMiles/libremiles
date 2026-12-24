#!/usr/bin/env node
/**
 * Prepares an Android release build in CI (see docs/android-release.md).
 *
 * Usage:
 *   node prepare-android-release.cjs version   # stamp app.json from RELEASE_TAG
 *   node prepare-android-release.cjs signing   # patch prebuilt android/ signing
 *
 * Signing: if all ANDROID_KEYSTORE_* secrets are present the release build
 * type is signed with that keystore. If none are present the Expo template's
 * debug signing is left in place and the APK is labelled debug-signed.
 * Partial secrets fail the build rather than silently downgrading.
 */
const fs = require('fs');
const path = require('path');

const MOBILE_DIR = path.join(__dirname, '..');

function parseVersion(tag) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(tag || '').trim());
  if (!m) throw new Error(`RELEASE_TAG must look like vX.Y.Z, got: ${tag}`);
  const [major, minor, patch] = m.slice(1).map(Number);
  // Auto-patch releases can push patch into the hundreds; leave headroom.
  const versionCode = major * 10000000 + minor * 100000 + patch;
  if (versionCode > 2100000000) throw new Error(`versionCode overflow: ${versionCode}`);
  return { version: `${major}.${minor}.${patch}`, versionCode };
}

function stampVersion(tag, appJsonPath = path.join(MOBILE_DIR, 'app.json')) {
  const { version, versionCode } = parseVersion(tag);
  const app = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  app.expo.version = version;
  app.expo.android = { ...(app.expo.android || {}), versionCode };
  fs.writeFileSync(appJsonPath, JSON.stringify(app, null, 2) + '\n');
  return { version, versionCode };
}

const SECRET_NAMES = [
  'ANDROID_KEYSTORE_BASE64',
  'ANDROID_KEYSTORE_PASSWORD',
  'ANDROID_KEY_ALIAS',
  'ANDROID_KEY_PASSWORD',
];

function patchBuildGradle(gradle) {
  if (!gradle.includes('signingConfigs {')) {
    throw new Error('android/app/build.gradle: signingConfigs block not found');
  }
  // Expo template: debug and release build types both point at the debug
  // signing config. Only the release one is repointed.
  const releaseDebugRef = /(release\s*\{[^}]*?)signingConfig signingConfigs\.debug/;
  if (!releaseDebugRef.test(gradle)) {
    throw new Error('android/app/build.gradle: release build type debug signingConfig not found');
  }
  const releaseConfig = [
    'signingConfigs {',
    '        release {',
    "            storeFile file('release.keystore')",
    "            storePassword project.findProperty('LIBREMILES_STORE_PASSWORD')",
    "            keyAlias project.findProperty('LIBREMILES_KEY_ALIAS')",
    "            keyPassword project.findProperty('LIBREMILES_KEY_PASSWORD')",
    '        }',
  ].join('\n');
  return gradle
    .replace('signingConfigs {', releaseConfig)
    .replace(releaseDebugRef, '$1signingConfig signingConfigs.release');
}

function configureSigning(env = process.env, androidDir = path.join(MOBILE_DIR, 'android')) {
  const present = SECRET_NAMES.filter((name) => (env[name] || '').trim());
  if (present.length === 0) return { signed: false };
  if (present.length !== SECRET_NAMES.length) {
    const missing = SECRET_NAMES.filter((name) => !present.includes(name));
    throw new Error(`Partial Android signing secrets; missing: ${missing.join(', ')}`);
  }
  const keystore = Buffer.from(env.ANDROID_KEYSTORE_BASE64.trim(), 'base64');
  if (keystore.length === 0) throw new Error('ANDROID_KEYSTORE_BASE64 decoded to 0 bytes');
  fs.writeFileSync(path.join(androidDir, 'app', 'release.keystore'), keystore, { mode: 0o600 });

  const gradlePath = path.join(androidDir, 'app', 'build.gradle');
  fs.writeFileSync(gradlePath, patchBuildGradle(fs.readFileSync(gradlePath, 'utf8')));

  // Passwords go to gradle.properties in the ephemeral CI workspace only.
  const props = [
    `LIBREMILES_STORE_PASSWORD=${env.ANDROID_KEYSTORE_PASSWORD}`,
    `LIBREMILES_KEY_ALIAS=${env.ANDROID_KEY_ALIAS}`,
    `LIBREMILES_KEY_PASSWORD=${env.ANDROID_KEY_PASSWORD}`,
    '',
  ].join('\n');
  fs.appendFileSync(path.join(androidDir, 'gradle.properties'), props);
  return { signed: true };
}

function setOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  }
  console.log(`${name}=${value}`);
}

if (require.main === module) {
  const mode = process.argv[2];
  try {
    if (mode === 'version') {
      const { version, versionCode } = stampVersion(process.env.RELEASE_TAG);
      setOutput('version', version);
      setOutput('version_code', versionCode);
    } else if (mode === 'signing') {
      const { version } = parseVersion(process.env.RELEASE_TAG);
      const { signed } = configureSigning();
      setOutput('signed', signed);
      setOutput(
        'apk_name',
        signed ? `libremiles-v${version}.apk` : `libremiles-v${version}-debug-signed.apk`,
      );
      if (!signed) {
        console.log(
          '::warning::No ANDROID_KEYSTORE_* secrets set — APK will be DEBUG-signed. ' +
            'See docs/android-release.md to set up release signing.',
        );
      }
    } else {
      console.error('Usage: prepare-android-release.cjs <version|signing>');
      process.exit(2);
    }
  } catch (err) {
    console.error(`::error::${err.message}`);
    process.exit(1);
  }
}

module.exports = { parseVersion, stampVersion, patchBuildGradle, configureSigning, SECRET_NAMES };
