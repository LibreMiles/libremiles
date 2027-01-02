// Local QA only. Unlike Expo's install helper, never pass adb's downgrade flag.
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { resolveDevicePublicEnv } = require('./public-env.cjs');

const mobile = path.resolve(__dirname, '..');
const appId = require('../app.json').expo.android.package;
const capture = (bin, args) => execFileSync(bin, args, { encoding: 'utf8' }).trim();
const run = (bin, args, cwd, env) => execFileSync(bin, args, { cwd, env, stdio: 'inherit' });

function selectDevice(mode, requested, adb) {
  const rows = adb(['devices', '-l'])
    .split(/\r?\n/)
    .map((line) => /^(\S+)\s+device(?:\s+(.*))?$/.exec(line))
    .filter(Boolean)
    .filter(([, serial]) => !requested || requested === serial);
  const candidates = rows.filter(([, serial, meta = '']) => {
    if (mode === 'emulator') return /^emulator-\d+$/.test(serial);
    if (/^emulator-|:|\._tcp\.?$/.test(serial)) return false;
    if (/\busb:\S+/.test(meta)) return true;
    // Some libusb backends omit the usb: field. -d selects USB, never TCP.
    try {
      return adb(['-s', serial, 'get-devpath']).startsWith('usb:') || adb(['-d', 'get-serialno']) === serial;
    } catch {
      return false;
    }
  });
  if (candidates.length !== 1) {
    const advice =
      mode === 'usb'
        ? 'Connect and unlock one USB phone and authorize USB debugging.'
        : 'Start one Android emulator.';
    throw new Error(`${advice} Select among multiple targets with ANDROID_SERIAL from adb devices -l.`);
  }
  const serial = candidates[0][1];
  const qemu = adb(['-s', serial, 'shell', 'getprop', 'ro.kernel.qemu']);
  if (mode === 'emulator' ? qemu !== '1' : qemu !== '' && qemu !== '0') {
    throw new Error('Device type does not match this target.');
  }
  return serial;
}

function buildEnv(base, values) {
  // Pass toolchain paths, not arbitrary credentials, signing inputs, or shell EXPO_PUBLIC_*.
  const env = {};
  for (const key of [
    'HOME',
    'PATH',
    'JAVA_HOME',
    'ANDROID_HOME',
    'ANDROID_SDK_ROOT',
    'GRADLE_USER_HOME',
    'ANDROID_USER_HOME',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'ADB_SERVER_SOCKET',
    'ANDROID_ADB_SERVER_PORT',
  ]) {
    if (base[key]) env[key] = base[key];
  }
  return {
    ...env,
    ...values,
    EXPO_NO_DOTENV: '1',
    EXPO_NO_TELEMETRY: '1',
    SENTRY_DISABLE_AUTO_UPLOAD: 'true',
  };
}

// Wait for this Metro to serve the bundle before opening the native debug app.
async function runMetro(project, port, env, launch) {
  const metro = spawn('./node_modules/.bin/expo', ['start', '--localhost', '--port', String(port)], {
    cwd: project,
    env,
    stdio: 'inherit',
  });
  const stopped = new Promise((resolve, reject) => {
    metro.once('error', reject);
    metro.once('exit', (code, signal) => resolve({ code, signal }));
  });
  try {
    for (let i = 0; i < 120; i++) {
      if (await Promise.race([stopped, delay(500, null)]))
        throw new Error('Metro exited before launch. Pick a free MOBILE_PORT.');
      const status = await fetch(`http://127.0.0.1:${port}/status`, {
        signal: AbortSignal.timeout(1000),
      }).catch(() => null);
      if (status?.ok && (await status.text()).trim() === 'packager-status:running') {
        launch();
        const { code, signal } = await stopped;
        if (code && signal !== 'SIGINT') throw new Error(`Metro exited with status ${code}.`);
        return;
      }
    }
    throw new Error('Metro did not become ready; the installed app was not opened.');
  } finally {
    if (metro.exitCode === null && metro.signalCode === null) metro.kill();
  }
}

async function main([mode, portText = '8091']) {
  if (!['emulator', 'usb'].includes(mode)) throw new Error('Usage: run-android.cjs emulator [port] | usb');
  const usb = mode === 'usb';
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid Metro port.');
  const defaultSdk = path.join(
    os.homedir(),
    process.platform === 'darwin' ? 'Library/Android/sdk' : 'Android/Sdk',
  );
  const sdk =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    (fs.existsSync(defaultSdk) ? defaultSdk : undefined);
  const adbBin = sdk ? path.join(sdk, 'platform-tools', 'adb') : 'adb';
  const adb = (args) => capture(adbBin, args);
  const profile = usb ? '.env.android' : '.env.local';
  const { values } = resolveDevicePublicEnv(mobile, profile);
  if (usb && values.EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH === 'true')
    throw new Error('Disable local dev auth in .env.android.');
  if (!usb) {
    // Share an iOS/web .env.local without changing it on disk. Android's
    // emulator reaches the development machine through this special address.
    const url = new URL(values.EXPO_PUBLIC_SUPABASE_URL);
    if (['localhost', '127.0.0.1'].includes(url.hostname)) {
      url.hostname = '10.0.2.2';
      values.EXPO_PUBLIC_SUPABASE_URL = url.href.replace(/\/$/, '');
    }
  }
  const env = buildEnv(sdk ? { ...process.env, ANDROID_HOME: sdk } : process.env, values);
  const serial = selectDevice(mode, process.env.ANDROID_SERIAL, adb);
  const abi = adb(['-s', serial, 'shell', 'getprop', 'ro.product.cpu.abi']);
  if (!['x86_64', 'arm64-v8a', 'x86', 'armeabi-v7a'].includes(abi))
    throw new Error('Unsupported Android ABI.');
  console.log(`Building for ${serial} (${abi}) from apps/mobile/${profile}.`);
  if (!usb) await assertPortFree(port);
  const project = usb ? fs.mkdtempSync(path.join(os.tmpdir(), 'libremiles-android-usb-')) : mobile;
  try {
    if (usb) {
      // Do not reuse an android/ with release signing, build artifacts, or local dotenv files.
      for (const name of [
        'App.tsx',
        'app.json',
        'index.ts',
        'package.json',
        'package-lock.json',
        'tsconfig.json',
        'src',
        'assets',
        'modules',
        'scripts/install-ios-webview-patch.cjs',
        'patches/react-native-webview-14.0.1-ios.patch',
      ]) {
        const destination = path.join(project, name);
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.cpSync(path.join(mobile, name), destination, {
          recursive: true,
          filter: (entry) =>
            !['build', '.gradle', 'node_modules'].includes(path.basename(entry)) &&
            !path.basename(entry).startsWith('.env'),
        });
      }
      run('npm', ['ci', '--no-audit', '--no-fund'], project, env);
    }
    const expo = './node_modules/.bin/expo';
    if (!fs.existsSync(path.join(project, expo))) throw new Error('Run make mobile-install first.');
    const android = path.join(project, 'android');
    if (!fs.existsSync(path.join(android, 'gradlew')))
      run(expo, ['prebuild', '--platform', 'android', '--no-install'], project, env);
    const variant = usb ? 'Release' : 'Debug';
    const args = [
      '--no-daemon',
      '--max-workers=2',
      `:app:assemble${variant}`,
      `-PreactNativeArchitectures=${abi}`,
    ];
    if (!usb) args.push(`-PreactNativeDevServerPort=${port}`);
    run('./gradlew', args, android, env);
    const kind = variant.toLowerCase();
    const apk = path.join(android, 'app/build/outputs/apk', kind, `app-${kind}.apk`);
    if (usb && !capture('unzip', ['-Z1', apk]).split('\n').includes('assets/index.android.bundle'))
      throw new Error('APK has no embedded JS bundle.');
    selectDevice(mode, serial, adb);
    if (!usb) await assertPortFree(port);
    run(adbBin, ['-s', serial, 'install', '-r', apk], project, env);
    const launch = () =>
      run(adbBin, ['-s', serial, 'shell', 'am', 'start', '-n', `${appId}/.MainActivity`], project, env);
    if (usb) launch();
    else {
      run(adbBin, ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`], project, env);
      await runMetro(project, port, env, launch);
    }
  } finally {
    if (usb) fs.rmSync(project, { recursive: true, force: true });
  }
}

function assertPortFree(port) {
  const server = require('node:net').createServer();
  return new Promise((resolve, reject) => {
    server.once('error', () =>
      reject(new Error(`Metro port ${port} is busy. Choose another MOBILE_PORT; no listener was stopped.`)),
    );
    server.listen(port, '127.0.0.1', () => server.close(resolve));
  });
}

if (require.main === module)
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
module.exports = { selectDevice, buildEnv };
