const assert = require('node:assert/strict');
const { test } = require('node:test');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { selectDevice } = require('./run-android.cjs');

test('requires a single authorized target of the right transport and device type', () => {
  function select(mode, serial, qemu, list) {
    const adb = (args) => {
      if (args[0] === 'devices') return list;
      if (args.includes('getprop')) return qemu;
      return '';
    };
    return selectDevice(mode, serial, adb);
  }
  const list =
    'emulator-5554 device transport_id:1\nA device usb:1\nB device usb:2\nX offline usb:3\nZ unauthorized usb:4\n127.0.0.1:5555 device';
  assert.equal(select('emulator', undefined, '1', list), 'emulator-5554');
  assert.equal(select('usb', 'B', '', list), 'B');
  assert.throws(() => select('usb', undefined, '', list), /multiple targets/);
  for (const wrong of ['127.0.0.1:5555', 'emulator-5554', 'X', 'Z', 'missing']) {
    assert.throws(() => select('usb', wrong, '', list), /USB phone/);
  }
  assert.throws(() => select('usb', 'A', '1', list), /type/);
  assert.throws(() => select('emulator', 'A', '0', list), /Start one/);
  assert.throws(() => select('emulator', 'emulator-5554', '0', list), /type/);
  assert.throws(
    () => select('emulator', undefined, '1', list + '\nemulator-5556 device'),
    /multiple targets/,
  );
});

test('make entry points build and install only on the selected serial, using synthetic toolchain', (t) => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'android-make-test-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const mobile = path.join(tmp, 'apps/mobile');
  const bin = path.join(tmp, 'bin');
  const tools = path.join(tmp, 'sdk/platform-tools');
  for (const dir of [bin, tools, path.join(mobile, 'scripts')]) fs.mkdirSync(dir, { recursive: true });
  for (const file of ['run-android.cjs', 'public-env.cjs', 'restart-metro.cjs', 'ensure-android-emulator.cjs', 'install-ios-webview-patch.cjs'])
    fs.copyFileSync(path.join(__dirname, file), path.join(mobile, 'scripts', file));
  fs.copyFileSync(path.join(__dirname, '../../../Makefile'), path.join(tmp, 'Makefile'));
  const write = (p, s) => fs.writeFileSync(p, s, { mode: 0o755 });
  for (const dir of ['assets', 'src', 'patches', 'modules/partner-session/android'])
    fs.mkdirSync(path.join(mobile, dir), { recursive: true });
  const patch = 'patches/react-native-webview-14.0.1-ios.patch';
  fs.copyFileSync(path.join(__dirname, '..', patch), path.join(mobile, patch));
  for (const file of [
    'App.tsx',
    'app.json',
    'index.ts',
    'package.json',
    'package-lock.json',
    'tsconfig.json',
  ]) {
    write(path.join(mobile, file), JSON.stringify({ expo: { android: { package: 'org.libremiles.app' } } }));
  }
  const profile = (url, sentinel) =>
    `EXPO_PUBLIC_SUPABASE_URL=${url}\nEXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_example\nEXPO_PUBLIC_FEATURE=${sentinel}\nSERVER_PASSWORD=ignored\n`;
  write(path.join(mobile, '.env.local'), profile('http://127.0.0.1:54321', 'local'));
  write(path.join(mobile, '.env'), profile('https://wrong.example.test', 'wrong'));
  const log = path.join(tmp, 'calls.jsonl');
  const record = `const fs=require('node:fs'), path=require('node:path'), args=process.argv.slice(2);
    fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify([path.basename(process.argv[1]), args, process.env.EXPO_PUBLIC_FEATURE, process.env.EXPO_PUBLIC_SUPABASE_URL, process.env.EXPO_PUBLIC_SHELL_ONLY, process.env.SERVER_PASSWORD])+'\\n');`;
  const cmd = (p, s) => write(p, '#!/usr/bin/env node\n' + record + s);
  const expo = path.join(bin, 'expo');
  const gradle = path.join(bin, 'gradlew');
  cmd(
    path.join(tools, 'adb'),
    `
    if (args.includes('sys.boot_completed')) console.log('1');
    else if (args[0]==='devices') console.log('List of devices attached\\nemulator-5554 device transport_id:1\\nUSB01 device usb:usb1');
    else if (args.includes('ro.kernel.qemu')) console.log(args[1]==='USB01'?'':'1');
    else if (args.includes('ro.product.cpu.abi')) console.log('arm64-v8a');
    else if (args.includes('start')) fs.writeFileSync(${JSON.stringify(path.join(tmp, 'launched'))}, 'yes');
  `,
  );
  cmd(
    path.join(bin, 'npm'),
    `
    if (args[0]!=='ci' || fs.existsSync('.env') || fs.existsSync('.env.android') || fs.existsSync('android')) process.exit(3);
    if (!fs.existsSync('modules/partner-session/android')) process.exit(4);
    if (!fs.existsSync('scripts/install-ios-webview-patch.cjs') ||
        !fs.existsSync('patches/react-native-webview-14.0.1-ios.patch')) process.exit(5);
    fs.mkdirSync('node_modules/.bin',{recursive:true});
    fs.copyFileSync(${JSON.stringify(expo)},'node_modules/.bin/expo');
  `,
  );
  cmd(
    expo,
    `
    if (args[0]==='prebuild') {
      fs.mkdirSync('android',{recursive:true}); fs.copyFileSync(${JSON.stringify(gradle)},'android/gradlew');
    } else if (args[0]==='start') {
      const server=require('node:http').createServer((_,res)=>res.end('packager-status:running'));
      server.listen(Number(args.at(-1)),'127.0.0.1');
      const tick=setInterval(()=>{if(fs.existsSync(${JSON.stringify(path.join(tmp, 'launched'))})){clearInterval(tick);server.closeAllConnections();server.close();}},50);
    }
  `,
  );
  cmd(
    gradle,
    `
    const v=args.includes(':app:assembleRelease')?'release':'debug';
    const dir='app/build/outputs/apk/'+v; fs.mkdirSync(dir,{recursive:true});
    fs.mkdirSync('assets',{recursive:true}); fs.writeFileSync('assets/index.android.bundle','test bundle');
    require('node:child_process').execFileSync('zip',['-q',dir+'/app-'+v+'.apk','assets/index.android.bundle']);
  `,
  );
  const env = {
    ...process.env,
    PATH: bin + ':' + process.env.PATH,
    TMPDIR: tmp,
    ANDROID_HOME: path.dirname(tools),
    EXPO_PUBLIC_FEATURE: 'shell',
    EXPO_PUBLIC_SHELL_ONLY: 'wrong',
    SERVER_PASSWORD: 'synthetic',
  };
  const make = (...args) => spawnSync('make', args, { cwd: tmp, env, encoding: 'utf8', timeout: 15000 });
  const installed = () =>
    fs
      .readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((r) => JSON.parse(r));
  let result = make('mobile-android-install', 'ANDROID_SERIAL=USB01');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Create apps\/mobile\/\.env.android/);
  assert.ok(!fs.existsSync(log));
  write(path.join(mobile, '.env.android'), profile('http://127.0.0.1:54321', 'bad'));
  assert.match(make('mobile-android-install').stderr, /hosted HTTPS/);
  write(
    path.join(mobile, '.env.android'),
    profile('https://qa.example.test', 'usb') + 'EXPO_PUBLIC_SERVICE_ROLE_KEY=never\n',
  );
  assert.match(make('mobile-android-install').stderr, /Refusing to bundle/);
  write(path.join(mobile, '.env.android'), profile('https://qa.example.test', 'usb'));
  assert.notEqual(make('mobile-android-install', 'ANDROID_SERIAL=emulator-5554').status, 0);
  result = make('mobile-android-install', 'ANDROID_SERIAL=USB01');
  assert.equal(result.status, 0, result.stderr);
  let calls = installed();
  for (const row of calls.filter(([name]) => ['npm', 'gradlew', 'expo'].includes(name))) {
    assert.deepEqual(row.slice(2), ['usb', 'https://qa.example.test', null, null]);
  }
  assert.deepEqual(
    calls
      .filter(([name, args]) => name === 'adb' && args.includes('install'))
      .map(([, args]) => args.slice(0, -1)),
    [['-s', 'USB01', 'install', '-r']],
  );
  assert.ok(
    !calls.some(([, args]) => args.includes('uninstall') || args.includes('-d') || args.includes('reverse')),
  );
  assert.deepEqual(
    fs.readdirSync(tmp).filter((p) => p.startsWith('libremiles-android-usb-')),
    [],
  );
  fs.unlinkSync(log);
  fs.unlinkSync(path.join(tmp, 'launched'));
  fs.mkdirSync(path.join(mobile, 'node_modules/.bin'), { recursive: true });
  fs.copyFileSync(expo, path.join(mobile, 'node_modules/.bin/expo'));
  // Ask the OS for a currently free port; do not connect to any real Metro or ADB server.
  const port = execFileSync(
    process.execPath,
    [
      '-e',
      "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})",
    ],
    { encoding: 'utf8' },
  ).trim();
  result = make('mobile-android', 'ANDROID_SERIAL=emulator-5554', `MOBILE_PORT=${port}`);
  assert.equal(result.status, 0, result.stderr);
  calls = installed();
  assert.ok(
    calls.some(
      ([name, args]) =>
        name === 'gradlew' &&
        args.includes(':app:assembleDebug') &&
        args.includes('-PreactNativeDevServerPort=' + port),
    ),
  );
  assert.ok(
    calls.some(
      ([name, args, f, url]) =>
        name === 'expo' && args[0] === 'start' && f === 'local' && url === 'http://10.0.2.2:54321',
    ),
  );
  assert.ok(
    calls.some(
      ([name, args]) =>
        name === 'adb' &&
        args.join(' ') ===
          '-s emulator-5554 install -r ' +
            path.join(mobile, 'android/app/build/outputs/apk/debug/app-debug.apk'),
    ),
  );
  assert.ok(
    calls.some(
      ([name, args]) =>
        name === 'adb' &&
        args.join(' ') === '-s emulator-5554 shell am start -n org.libremiles.app/.MainActivity',
    ),
  );
  assert.ok(!calls.some(([, args]) => args.includes('uninstall') || args.includes('-d')));
  assert.match(make('-n', 'mobile-android').stdout, /run-android\.cjs emulator/);
  assert.doesNotMatch(make('-n', 'mobile-android').stdout, /start-android-go\.cjs/);
});
