const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  rewriteAndroidEmulatorSupabaseUrl,
  hostLoopbackSupabaseUrl,
  preflightLocalSupabase,
} = require('./start-android-go.cjs');

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, options);
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`${command} timed out`));
    }, options.timeout ?? 10000);
    child.once('error', reject);
    child.once('exit', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

test('rewrites only loopback Supabase URLs for the Android emulator', () => {
  assert.equal(
    rewriteAndroidEmulatorSupabaseUrl('http://127.0.0.1:54321'),
    'http://10.0.2.2:54321',
  );
  assert.equal(
    rewriteAndroidEmulatorSupabaseUrl('http://localhost:54321/'),
    'http://10.0.2.2:54321',
  );
  assert.equal(
    rewriteAndroidEmulatorSupabaseUrl('http://10.0.2.2:54321'),
    'http://10.0.2.2:54321',
  );
  assert.equal(
    rewriteAndroidEmulatorSupabaseUrl('https://qa.example.test'),
    'https://qa.example.test',
  );
  assert.equal(hostLoopbackSupabaseUrl('http://10.0.2.2:54321'), 'http://127.0.0.1:54321');
  assert.equal(hostLoopbackSupabaseUrl('https://qa.example.test'), null);
});

test('preflight requires local Auth health and leaves hosted URLs alone', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/auth/v1/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"name":"GoTrue"}');
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await preflightLocalSupabase(`http://127.0.0.1:${port}`);
    await preflightLocalSupabase('https://qa.example.test');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  await assert.rejects(
    () => preflightLocalSupabase('http://127.0.0.1:1'),
    /Local Supabase is not reachable at http:\/\/127\.0\.0\.1:1/,
  );
});

test('make mobile-android-go starts Expo Go through the emulator Supabase launcher', async () => {
  const makefile = fs.readFileSync(path.join(__dirname, '../../../Makefile'), 'utf8');
  assert.match(makefile, /ensure-android-emulator\.cjs/);
  assert.match(makefile, /start-android-go\.cjs/);
  const dry = await run('make', ['-n', 'mobile-android-go'], {
    cwd: path.join(__dirname, '../../..'),
  });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /start-android-go\.cjs/);
});

async function withLauncherFixture(t, { envLocal, devices, health } = {}) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'android-go-launch-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const mobile = path.join(tmp, 'apps/mobile');
  const tools = path.join(tmp, 'sdk/platform-tools');
  fs.mkdirSync(path.join(mobile, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(mobile, 'node_modules/.bin'), { recursive: true });
  fs.mkdirSync(tools, { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'start-android-go.cjs'), path.join(mobile, 'scripts/start-android-go.cjs'));
  fs.copyFileSync(path.join(__dirname, 'public-env.cjs'), path.join(mobile, 'scripts/public-env.cjs'));
  if (envLocal) fs.writeFileSync(path.join(mobile, '.env.local'), envLocal);
  const metroPort = await new Promise((resolve) => {
    const server = require('node:net').createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

  const log = path.join(tmp, 'expo.json');
  const adbLog = path.join(tmp, 'adb.jsonl');
  const launched = path.join(tmp, 'launched');
  fs.writeFileSync(
    path.join(mobile, 'node_modules/.bin/expo'),
    `#!/usr/bin/env node
const fs = require('node:fs');
const http = require('node:http');
const args = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify({
  args,
  url: process.env.EXPO_PUBLIC_SUPABASE_URL || null,
  key: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || null,
  localDevAuth: process.env.EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH || null,
  noDotenv: process.env.EXPO_NO_DOTENV || null,
}));
const port = Number(args[args.indexOf('--port') + 1]);
const server = http.createServer((_, res) => res.end('packager-status:running'));
server.listen(port, '127.0.0.1');
const tick = setInterval(() => {
  if (fs.existsSync(${JSON.stringify(launched)})) {
    clearInterval(tick);
    server.close();
  }
}, 50);
`,
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(tools, 'adb'),
    `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(adbLog)}, JSON.stringify(args) + '\\n');
if (args[0] === 'devices') {
  process.stdout.write(${JSON.stringify(devices ?? 'List of devices attached\nemulator-5554 device transport_id:1\n')});
} else if (args.includes('ro.kernel.qemu')) {
  process.stdout.write(args[1] === 'USB01' ? '' : '1');
} else if (args.includes('start') || args.includes('VIEW')) {
  fs.writeFileSync(${JSON.stringify(launched)}, args.join(' '));
}
`,
    { mode: 0o755 },
  );

  let healthServer;
  if (health) {
    healthServer = health;
  }
  const result = await run(process.execPath, [path.join(mobile, 'scripts/start-android-go.cjs'), String(metroPort)], {
    cwd: mobile,
    env: {
      ...process.env,
      ANDROID_HOME: path.dirname(tools),
      EXPO_PUBLIC_SUPABASE_URL: 'https://shell.example.test',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_shell_only',
    },
    timeout: 10000,
  });
  return { tmp, mobile, log, adbLog, launched, result, envLocal, metroPort };
}

test('launcher keeps .env.local on disk and injects the paired emulator URL and key into Metro', async (t) => {
  const health = http.createServer((req, res) => {
    res.writeHead(req.url === '/auth/v1/health' ? 200 : 404);
    res.end('ok');
  });
  await new Promise((resolve) => health.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => health.close(resolve)));
  const { port } = health.address();
  const envLocal = [
    `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:${port}`,
    'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_example',
    'EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true',
    '',
  ].join('\n');
  const fixture = await withLauncherFixture(t, {
    envLocal,
    devices: 'List of devices attached\nUSB01 device usb:1\nemulator-5554 device transport_id:1\n',
  });
  assert.equal(fixture.result.status, 0, fixture.result.stderr + fixture.result.stdout);
  assert.equal(fs.readFileSync(path.join(fixture.mobile, '.env.local'), 'utf8'), envLocal);
  const expo = JSON.parse(fs.readFileSync(fixture.log, 'utf8'));
  assert.equal(expo.url, `http://10.0.2.2:${port}`);
  assert.equal(expo.key, 'sb_publishable_example');
  assert.equal(expo.localDevAuth, 'true');
  assert.equal(expo.noDotenv, '1');
  assert.ok(!expo.args.includes('--android'));
  assert.ok(expo.args.includes(String(fixture.metroPort)));
  const adbCalls = fs.readFileSync(fixture.adbLog, 'utf8').trim().split('\n').map((row) => JSON.parse(row));
  assert.ok(adbCalls.some((args) => args[0] === '-s' && args[1] === 'emulator-5554' && args.includes('reverse')));
  const launched = fs.readFileSync(fixture.launched, 'utf8');
  assert.ok(launched.includes('emulator-5554'));
  assert.ok(launched.includes('host.exp.exponent'));
  assert.ok(!adbCalls.some((args) => args.includes('USB01') && (args.includes('reverse') || args.includes('start'))));
});

test('launcher warns and still starts Expo Go when .env.local or local Auth is missing', async (t) => {
  const missing = await withLauncherFixture(t, { envLocal: null });
  assert.equal(missing.result.status, 0, missing.result.stderr + missing.result.stdout);
  assert.match(missing.result.stderr + missing.result.stdout, /guest|\.env\.local|Supabase/i);
  const missingExpo = JSON.parse(fs.readFileSync(missing.log, 'utf8'));
  assert.equal(missingExpo.url, null);
  assert.equal(missingExpo.key, null);
  assert.equal(missingExpo.noDotenv, '1');
  assert.ok(!String(missingExpo.url || '').includes('10.0.2.2'));
  assert.ok(!String(missingExpo.url || '').includes('shell.example.test'));

  const envLocal = [
    'EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:1',
    'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_example',
    '',
  ].join('\n');
  const down = await withLauncherFixture(t, { envLocal });
  assert.equal(down.result.status, 0, down.result.stderr + down.result.stdout);
  assert.match(down.result.stderr + down.result.stdout, /Local Supabase is not reachable/);
  const downExpo = JSON.parse(fs.readFileSync(down.log, 'utf8'));
  assert.equal(downExpo.url, 'http://10.0.2.2:1');
  assert.equal(downExpo.key, 'sb_publishable_example');
});

test('launcher refuses a busy Metro port instead of adopting an old packager', async (t) => {
  const occupant = http.createServer((_, res) => res.end('packager-status:running'));
  await new Promise((resolve) => occupant.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => occupant.close(resolve)));
  const { port } = occupant.address();
  const fixture = await withLauncherFixture(t, { envLocal: null });
  fs.rmSync(fixture.log, { force: true });
  const busy = await run(process.execPath, [path.join(fixture.mobile, 'scripts/start-android-go.cjs'), String(port)], {
    cwd: fixture.mobile,
    env: {
      ...process.env,
      ANDROID_HOME: path.join(fixture.tmp, 'sdk'),
    },
    timeout: 10000,
  });
  assert.notEqual(busy.status, 0, busy.stderr + busy.stdout);
  assert.match(busy.stderr + busy.stdout, /Metro port .* busy|free MOBILE_PORT/i);
  assert.equal(fs.existsSync(fixture.log), false);
});

test('rejected .env.local fails closed and does not inherit shell or dotenv public config', async (t) => {
  const envLocal = [
    'EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321',
    'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_secret_not_for_apps',
    '',
  ].join('\n');
  const fixture = await withLauncherFixture(t, { envLocal });
  assert.notEqual(fixture.result.status, 0, fixture.result.stderr + fixture.result.stdout);
  assert.match(fixture.result.stderr + fixture.result.stdout, /secret|publishable|Refusing/i);
  assert.equal(fs.existsSync(fixture.log), false);
});
