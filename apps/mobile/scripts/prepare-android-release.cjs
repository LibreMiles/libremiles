// Manual APK beta tooling. Signing itself stays in Android's apksigner, outside Gradle.
const fs = require('node:fs');

function parseVersion(tag) {
  const m = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(tag);
  if (!m) throw new Error('Use a canonical release tag: vX.Y.Z.');
  const [major, minor, patch] = m.slice(1).map(Number);
  const versionCode = major * 10000000 + minor * 100000 + patch;
  if (
    minor >= 100 ||
    patch >= 100000 ||
    !(versionCode >= 1 && versionCode <= 2100000000)
  )
    throw new Error(
      'Version does not fit the monotonic Android versionCode allocation.',
    );
  return { version: m.slice(1).join('.'), versionCode };
}

function stampVersion(tag, appJsonPath, packageJsonPath) {
  const { version, versionCode } = parseVersion(tag);
  const app = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  if (
    app.expo.version !== version ||
    JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')).version !== version ||
    app.expo.android.package !== 'org.libremiles.app'
  )
    throw new Error(
      'Tagged app version, package version, or Android application ID does not match.',
    );
  app.expo.android.versionCode = versionCode;
  fs.writeFileSync(appJsonPath, JSON.stringify(app, null, 2) + '\n');
}

function unsignedReleaseGradle(gradle) {
  // Fail closed when the Expo template changes. Never configure or expose a permanent key to Gradle/npm.
  const marker =
    /(\brelease\s*\{[^{}]*?\bsigningConfig\s+)signingConfigs\.debug\b/g;
  if ([...gradle.matchAll(marker)].length !== 1)
    throw new Error('Expected one Expo release signing configuration.');
  return gradle.replace(marker, '$1null');
}

function fingerprint(s) {
  const normalized = String(s || '')
    .trim()
    .replaceAll(':', '')
    .toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalized))
    throw new Error(
      'Set the independently recorded signing certificate SHA-256.',
    );
  return normalized;
}

function verifyIdentity(tag, badging, certs, entries, expectedFingerprint) {
  const { version, versionCode } = parseVersion(tag);
  const name =
    /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']*)'/m.exec(
      badging,
    );
  const sdk = /^sdkVersion:'(\d+)'/m.exec(badging);
  if (
    !name ||
    name[1] !== 'org.libremiles.app' ||
    name[2] !== String(versionCode) ||
    name[3] !== version ||
    !sdk ||
    /^application-debuggable\b/m.test(badging)
  )
    throw new Error(
      'APK is debuggable or has unexpected package, version, versionCode or minSdk.',
    );
  const files = entries.split(/\r?\n/);
  const abis = ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64'];
  if (
    !files.includes('assets/index.android.bundle') ||
    !abis.every((abi) => files.includes('lib/' + abi + '/libreactnative.so'))
  )
    throw new Error(
      'Missing embedded JS bundle or universal React Native ABI coverage.',
    );
  const digests = [
    ...certs.matchAll(/^Signer #\d+ certificate SHA-256 digest: (\S+)$/gm),
  ];
  if (
    digests.length !== 1 ||
    fingerprint(digests[0][1]) !== fingerprint(expectedFingerprint) ||
    /^Signer #\d+ certificate DN: .*\bCN\s*=\s*Android Debug\b/im.test(certs)
  )
    throw new Error(
      'APK has an unexpected signer or an Android debug certificate.',
    );
  return {
    package: name[1],
    version,
    versionCode,
    minSdk: Number(sdk[1]),
    abis,
    certificateSha256: fingerprint(expectedFingerprint),
  };
}

module.exports = {
  parseVersion,
  stampVersion,
  unsignedReleaseGradle,
  fingerprint,
  verifyIdentity,
};
