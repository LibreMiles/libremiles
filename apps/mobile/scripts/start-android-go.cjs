const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { buildSanitizedXcodeEnv, resolveDevicePublicEnv } = require('./public-env.cjs');

const mobile = path.resolve(__dirname, '..');
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);
const LOCAL_EMULATOR_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2']);
const EXPO_GO_PACKAGE = 'host.exp.exponent';

function normalizeUrl(url) {
  return String(url).replace(/\/+$/, '');
}

function rewriteAndroidEmulatorSupabaseUrl(rawUrl) {
  const url = new URL(rawUrl);
  if (LOOPBACK_HOSTS.has(url.hostname)) {
    url.hostname = '10.0.2.2';
  }
  return normalizeUrl(url.href);
}

function hostLoopbackSupabaseUrl(rawUrl) {
  const url = new URL(rawUrl);
  if (!LOCAL_EMULATOR_HOSTS.has(url.hostname)) return null;
  url.hostname = '127.0.0.1';
  return normalizeUrl(url.href);
}

async function preflightLocalSupabase(rawUrl) {
  const hostUrl = hostLoopbackSupabaseUrl(rawUrl);
  if (!hostUrl) return;
  const healthUrl = `${hostUrl}/auth/v1/health`;
  try {
    const response = await fetch(healthUrl, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
  } catch {
    throw new Error(
      `Local Supabase is not reachable at ${hostUrl}. Start it with make sb-up, then try again.`,
    );
  }
}

function adbBin() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  return sdk ? path.join(sdk, 'platform-tools', 'adb') : 'adb';
}

function captureAdb(args) {
  return execFileSync(adbBin(), args, { encoding: 'utf8' }).trim();
}

function selectEmulator(requested) {
  const rows = captureAdb(['devices', '-l'])
    .split(/\r?\n/)
    .map((line) => /^(\S+)\s+device(?:\s+(.*))?$/.exec(line))
    .filter(Boolean)
    .filter(([, serial]) => /^emulator-\d+$/.test(serial))
    .filter(([, serial]) => !requested || requested === serial);
  if (rows.length !== 1) {
    throw new Error(
      'Start one Android emulator. Select among multiple targets with ANDROID_SERIAL from adb devices -l.',
    );
  }
  const serial = rows[0][1];
  if (captureAdb(['-s', serial, 'shell', 'getprop', 'ro.kernel.qemu']) !== '1') {
    throw new Error('Device type does not match this target.');
  }
  return serial;
}

function resolveOptionalLocalEnv() {
  const envPath = path.join(mobile, '.env.local');
  if (!fs.existsSync(envPath)) {
    console.warn('No apps/mobile/.env.local. Starting Expo Go for guest use without a Supabase URL.');
    return null;
  }
  return resolveDevicePublicEnv(mobile, '.env.local');
}

function sanitizedMetroEnv(publicValues) {
  return {
    ...buildSanitizedXcodeEnv(process.env, publicValues),
    EXPO_NO_DOTENV: '1',
    EXPO_NO_TELEMETRY: '1',
  };
}

function assertPortFree(port) {
  const server = net.createServer();
  return new Promise((resolve, reject) => {
    server.once('error', () =>
      reject(new Error(`Metro port ${port} is busy. Choose another MOBILE_PORT; no listener was stopped.`)),
    );
    server.listen(port, '127.0.0.1', () => server.close(resolve));
  });
}

async function waitForMetro(port, metro) {
  for (let i = 0; i < 120; i++) {
    if (metro.exitCode !== null || metro.signalCode !== null) {
      throw new Error('Metro exited before launch. Pick a free MOBILE_PORT.');
    }
    const status = await fetch(`http://127.0.0.1:${port}/status`, {
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (status?.ok && (await status.text()).trim() === 'packager-status:running') {
      return;
    }
    await delay(500);
  }
  throw new Error('Metro did not become ready; Expo Go was not opened.');
}

function openEmulatorExpoGo(serial, port) {
  const adb = adbBin();
  execFileSync(adb, ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`], { stdio: 'inherit' });
  execFileSync(
    adb,
    [
      '-s',
      serial,
      'shell',
      'am',
      'start',
      '-a',
      'android.intent.action.VIEW',
      '-d',
      `exp://127.0.0.1:${port}`,
      '-p',
      EXPO_GO_PACKAGE,
    ],
    { stdio: 'inherit' },
  );
}

async function main(portText = '8091') {
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid Metro port.');
  }
  const serial = selectEmulator(process.env.ANDROID_SERIAL);
  const resolved = resolveOptionalLocalEnv();
  const publicValues = {};
  if (resolved) {
    const configuredUrl = resolved.values.EXPO_PUBLIC_SUPABASE_URL;
    try {
      await preflightLocalSupabase(configuredUrl);
    } catch (error) {
      console.warn(`${error.message} Continuing so guest Expo Go can still open.`);
    }
    Object.assign(publicValues, resolved.values);
    const emulatorUrl = rewriteAndroidEmulatorSupabaseUrl(configuredUrl);
    publicValues.EXPO_PUBLIC_SUPABASE_URL = emulatorUrl;
    if (emulatorUrl !== normalizeUrl(configuredUrl)) {
      console.log(`Using Android emulator Supabase URL ${emulatorUrl} for this Metro session.`);
    }
  }
  await assertPortFree(port);
  const expo = path.join(mobile, 'node_modules/.bin/expo');
  if (!fs.existsSync(expo)) throw new Error('Run make mobile-install first.');
  const metro = spawn(expo, ['start', '--go', '--localhost', '--port', String(port)], {
    cwd: mobile,
    env: sanitizedMetroEnv(publicValues),
    stdio: 'inherit',
  });
  try {
    await waitForMetro(port, metro);
    console.log(`Opening Expo Go on emulator ${serial}.`);
    openEmulatorExpoGo(serial, port);
    const code = await new Promise((resolve, reject) => {
      metro.once('error', reject);
      metro.once('exit', (status, signal) => resolve(signal ? 1 : status ?? 1));
    });
    process.exitCode = code;
  } finally {
    if (metro.exitCode === null && metro.signalCode === null) metro.kill();
  }
}

if (require.main === module) {
  main(process.argv[2]).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  rewriteAndroidEmulatorSupabaseUrl,
  hostLoopbackSupabaseUrl,
  preflightLocalSupabase,
};
