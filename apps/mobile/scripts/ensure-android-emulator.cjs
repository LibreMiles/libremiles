const { execFileSync, spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const { homedir } = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const sdk =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  path.join(
    homedir(),
    process.platform === 'darwin' ? 'Library/Android/sdk' : 'Android/Sdk',
  );

function sdkTool(directory, name) {
  const bin = process.platform === 'win32' ? `${name}.exe` : name;
  const installed = path.join(sdk, directory, bin);
  return existsSync(installed) ? installed : bin;
}

const adb = sdkTool('platform-tools', 'adb');
const emulator = sdkTool('emulator', 'emulator');

function capture(bin, args) {
  return execFileSync(bin, args, { encoding: 'utf8', timeout: 5000 }).trim();
}

function listDevices() {
  try {
    return capture(adb, ['devices']).split(/\r?\n/);
  } catch (error) {
    throw new Error(
      `Could not run adb devices (${error.code ?? error.message}). Check Android SDK Platform-Tools and ANDROID_HOME.`,
    );
  }
}

const emulatorDevice = (devices) =>
  devices.find((row) => /^emulator-\d+\s/.test(row));

async function main() {
  const devices = listDevices();
  let device = emulatorDevice(devices);
  let avd;
  let launchError;
  if (!device) {
    const hasConnectedDevice = devices.some((row) =>
      /^\S+\s+device$/.test(row),
    );
    try {
      avd = capture(emulator, ['-list-avds']).split(/\r?\n/)[0];
    } catch (error) {
      if (hasConnectedDevice && error.code === 'ENOENT') return;
      throw new Error(
        `Could not list Android emulators (${error.code ?? error.message}). Check the Android Emulator SDK tool and ANDROID_HOME.`,
      );
    }
    if (!avd) {
      if (hasConnectedDevice) return;
      throw new Error(
        'No Android virtual device is configured. Create one in Android Studio Device Manager.',
      );
    }
    console.log(`Starting Android emulator ${avd}.`);
    const child = spawn(emulator, ['-avd', avd], {
      detached: true,
      stdio: 'ignore',
    });
    child.once('error', (error) => {
      launchError = `Could not start ${avd}: ${error.message}`;
    });
    child.once('exit', (code, signal) => {
      launchError = `Android emulator ${avd} exited (${signal ?? code}). Try starting it in Android Studio Device Manager.`;
    });
    child.unref();
  }

  console.log('Waiting for Android to finish booting.');
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (launchError) throw new Error(launchError);
    if (device) {
      const [serial, state] = device.split(/\s+/);
      if (state === 'device') {
        try {
          if (
            capture(adb, [
              '-s',
              serial,
              'shell',
              'getprop',
              'sys.boot_completed',
            ]) === '1'
          ) {
            console.log(`Android emulator ${serial} is ready.`);
            return;
          }
        } catch {
          // ADB can briefly disconnect while Android starts.
        }
      }
    }
    await delay(1000);
    device = emulatorDevice(listDevices());
  }
  throw new Error(
    'Android emulator did not finish booting within 3 minutes. Check it in Android Studio Device Manager.',
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
