const { execFileSync } = require('node:child_process');
const { createHash, X509Certificate } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { stageSanitizedPublicEnv } = require('./public-env.cjs');

const root = path.resolve(__dirname, '..');
const cache = path.join(root, '.expo', 'ios-device');
const project = path.join(cache, 'project');
const derivedData = path.join(cache, 'derived-data');
const app = path.join(derivedData, 'Build', 'Products', 'Release-iphoneos', 'LibreMiles.app');
const bundleId = require('../app.json').expo.ios.bundleIdentifier;

function capture(command, args) {
  return execFileSync(command, args, { encoding: 'utf8' });
}

function run(command, args, cwd = project, env = process.env) {
  execFileSync(command, args, { cwd, env, stdio: 'inherit' });
}

function selectDevice() {
  const devicesFile = path.join(cache, 'devices.json');
  capture('xcrun', ['devicectl', '--timeout', '12', 'list', 'devices', '--json-output', devicesFile]);
  const { result } = JSON.parse(fs.readFileSync(devicesFile, 'utf8'));
  const requested = process.env.IOS_DEVICE;
  const devices = result.devices.filter(({ hardwareProperties, connectionProperties, deviceProperties }) =>
    hardwareProperties.reality === 'physical' &&
    hardwareProperties.platform === 'iOS' &&
    connectionProperties.transportType === 'wired' &&
    connectionProperties.tunnelState !== 'unavailable' &&
    (!requested || requested === hardwareProperties.udid || requested === deviceProperties.name),
  );
  if (!devices.length) throw new Error('Connect and unlock your iPhone by USB, then tap Trust if prompted.');
  if (devices.length > 1) throw new Error('Multiple iPhones are connected. Set IOS_DEVICE to the name or UDID of the one to update.');
  const [{ hardwareProperties, deviceProperties }] = devices;
  if (deviceProperties.developerModeStatus !== 'enabled') {
    throw new Error('Turn on Developer Mode on the iPhone in Settings → Privacy & Security.');
  }
  return { udid: hardwareProperties.udid, name: deviceProperties.name };
}

function selectTeam() {
  if (process.env.IOS_TEAM) return process.env.IOS_TEAM;

  const identities = capture('security', ['find-identity', '-v', '-p', 'codesigning']);
  const valid = new Set([...identities.matchAll(/\b([0-9A-F]{40})\b(?=\s+"Apple Development:)/g)].map((match) => match[1]));
  const certificates = capture('security', ['find-certificate', '-a', '-c', 'Apple Development', '-p']);
  const teams = new Set();
  for (const pem of certificates.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? []) {
    const certificate = new X509Certificate(pem);
    if (!valid.has(certificate.fingerprint.replaceAll(':', ''))) continue;
    const team = certificate.subject.match(/^OU=([A-Z0-9]+)$/m)?.[1];
    if (team) teams.add(team);
  }
  if (teams.size !== 1) {
    throw new Error('Set IOS_TEAM to your Xcode development team ID. Make sure its Apple Development signing identity is available on this Mac.');
  }
  return [...teams][0];
}

function prepareProject() {
  if (!fs.existsSync(path.join(root, 'node_modules', '.bin', 'expo'))) {
    throw new Error('Install the mobile dependencies first with make mobile-install.');
  }
  fs.mkdirSync(project, { recursive: true });
  for (const file of ['App.tsx', 'app.json', 'index.ts', 'package.json', 'package-lock.json', 'tsconfig.json']) {
    fs.copyFileSync(path.join(root, file), path.join(project, file));
  }
  for (const dir of ['assets', 'src', 'modules']) {
    run('rsync', ['-a', '--checksum', '--delete', path.join(root, dir) + '/', path.join(project, dir) + '/']);
  }
  run('rsync', ['-a', '--delete', path.join(root, 'node_modules') + '/', path.join(project, 'node_modules') + '/']);

  const stagedEnv = stageSanitizedPublicEnv({ sourceDir: root, targetDir: project, env: process.env });
  if (process.env.EXPO_PUBLIC_AIR_INDIA_BROWSER_PILOT === '1') {
    stagedEnv.xcodeEnv.EXPO_PUBLIC_AIR_INDIA_BROWSER_PILOT = '1';
  }
  if (stagedEnv.presentKeys.length > 0) {
    console.log(`Staged public Supabase env keys: ${stagedEnv.presentKeys.join(', ')}`);
  }
  if (stagedEnv.missingKeys.length > 0) {
    console.warn(`Missing public Supabase env keys for Google sign-in: ${stagedEnv.missingKeys.join(', ')}`);
  }

  const hash = createHash('sha256');
  for (const file of ['expo-module.config.json', 'ios/AirIndiaSession.podspec']) {
    hash.update(fs.readFileSync(path.join(root, 'modules', 'air-india-session', file)));
  }
  for (const file of ['app.json', 'package.json', 'package-lock.json']) {
    hash.update(fs.readFileSync(path.join(root, file)));
  }
  const configHash = hash.digest('hex');
  const stamp = path.join(cache, 'native-config');
  const workspace = path.join(project, 'ios', 'LibreMiles.xcworkspace');
  if (!fs.existsSync(workspace) || !fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== configHash) {
    run('./node_modules/.bin/expo', ['prebuild', '--platform', 'ios', '--clean', '--no-install'], project, stagedEnv.xcodeEnv);
    run('pod', ['install'], path.join(project, 'ios'));
    fs.writeFileSync(stamp, configHash);
  }
  return { workspace, xcodeEnv: stagedEnv.xcodeEnv };
}

function install() {
  const device = selectDevice();
  const team = selectTeam();
  const { workspace, xcodeEnv } = prepareProject();
  console.log(`Building LibreMiles for ${device.name}…`);
  run('xcodebuild', [
    '-quiet', '-workspace', workspace, '-scheme', 'LibreMiles',
    '-configuration', 'Release', '-destination', 'generic/platform=iOS',
    '-derivedDataPath', derivedData, `DEVELOPMENT_TEAM=${team}`,
    'COCOAPODS_PARALLEL_CODE_SIGN=false', '-allowProvisioningUpdates',
    '-allowProvisioningDeviceRegistration', 'build',
  ], project, xcodeEnv);
  if (!fs.statSync(path.join(app, 'main.jsbundle')).size) {
    throw new Error('The build has no embedded JavaScript bundle.');
  }
  const frameworks = path.join(app, 'Frameworks');
  for (const name of fs.readdirSync(frameworks)) {
    if (name.endsWith('.framework') || name.endsWith('.dylib')) {
      run('codesign', ['--verify', '--strict', path.join(frameworks, name)]);
    }
  }
  run('codesign', ['--verify', '--strict', app]);
  run('xcrun', ['devicectl', '--timeout', '60', 'device', 'install', 'app', '--device', device.udid, app]);
  try {
    run('xcrun', ['devicectl', '--timeout', '20', 'device', 'process', 'launch', '--device', device.udid, bundleId]);
  } catch (error) {
    throw new Error('LibreMiles was installed. Unlock the iPhone and open it manually. If iOS shows Untrusted Developer, trust your Apple Development profile in Settings → General → VPN & Device Management.', { cause: error });
  }
}

try {
  fs.mkdirSync(cache, { recursive: true });
  const lock = path.join(cache, 'install.lock');
  try {
    fs.mkdirSync(lock);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`Another iPhone install is in progress. If it was interrupted, remove ${lock} after confirming it has stopped.`);
    throw error;
  }
  try {
    install();
  } finally {
    fs.rmdirSync(lock);
  }
} catch (error) {
  console.error(`iPhone install failed. ${error.message}`);
  process.exitCode = 1;
}
