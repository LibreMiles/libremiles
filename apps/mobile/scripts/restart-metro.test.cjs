const assert = require('node:assert/strict');
const {
  execFileSync,
  execFile,
  spawn,
  spawnSync,
} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { promisify } = require('node:util');

const repo = path.resolve(__dirname, '../../..');
const lsofAvailable = !spawnSync('lsof', ['-v']).error;

test('Make assigns independent iOS, Android, and web ports; USB installs skip Metro', () => {
  function dry(...args) {
    return execFileSync('make', ['-n', ...args], {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, MOBILE_PORT: '' },
    });
  }
  for (const [target, port, launcher] of [
    ['mobile-ios-go', 8092, /expo start --go --ios --localhost --port "8092"/],
    ['mobile-ios', 8092, /expo run:ios --port "8092"/],
    ['mobile-android-go', 8091, /start-android-go\.cjs "8091"/],
    ['mobile-android', 8091, /run-android\.cjs emulator "8091"/],
    ['mobile-web', 8093, /run web -- --localhost --port "8093"/],
  ]) {
    const commands = dry(target);
    const restart = commands.indexOf(`restart-metro.cjs "${port}"`);
    const start = commands.search(launcher);
    assert.ok(restart >= 0 && start > restart, commands);
    assert.match(
      dry(target, 'MOBILE_PORT=18091'),
      /restart-metro\.cjs "18091"/,
    );
  }
  const both = dry('mobile-simulators');
  assert.match(both, /expo run:ios --port "8092"/);
  assert.match(both, /run-android\.cjs emulator "8091"/);
  const sharedPort = spawnSync('make', ['mobile-simulators', 'MOBILE_PORT=18091'], {
    cwd: repo,
    encoding: 'utf8',
  });
  assert.notEqual(sharedPort.status, 0);
  assert.match(sharedPort.stderr, /needs separate ports/);
  assert.doesNotMatch(sharedPort.stdout, /expo run:ios|run-android/);
  assert.doesNotMatch(
    dry('mobile-ios-install', 'mobile-android-install'),
    /restart-metro/,
  );
});

test('Make restarts this checkout’s Metro but leaves other listeners alone', {
  skip: !lsofAvailable,
  timeout: 20000,
}, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libremiles-metro-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mobile = path.join(dir, 'apps/mobile');
  fs.mkdirSync(path.join(mobile, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(mobile, 'node_modules/.bin'), { recursive: true });
  fs.copyFileSync(path.join(repo, 'Makefile'), path.join(dir, 'Makefile'));
  fs.copyFileSync(
    path.join(__dirname, 'restart-metro.cjs'),
    path.join(mobile, 'scripts/restart-metro.cjs'),
  );
  const server = `
    const http = require('node:http');
    const srv = http.createServer((_, res) => res.end(process.env.TEST_RESPONSE || 'packager-status:running'));
    srv.listen(Number(process.argv.at(-1)), '127.0.0.1', () => {
      console.log('fixture-port:' + srv.address().port);
      console.log('fixture-args:' + process.argv.slice(2).join(' '));
      if (process.env.TEST_EXIT) srv.close();
    });
  `;
  fs.writeFileSync(
    path.join(mobile, 'node_modules/.bin/expo'),
    '#!/usr/bin/env node\n' + server,
    { mode: 0o755 },
  );

  async function listen(cwd, reply) {
    const child = spawn(process.execPath, ['-e', server, '0'], {
      cwd,
      env: { ...process.env, TEST_RESPONSE: reply, TEST_EXIT: '' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const exit = new Promise((resolve) => child.once('exit', resolve));
    t.after(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    });
    const port = await new Promise((resolve, reject) => {
      let output = '';
      child.stdout.on('data', (chunk) => {
        output += String(chunk);
        const portLine = /^fixture-port:(\d+)\n/m.exec(output);
        if (portLine) resolve(Number(portLine[1]));
      });
      child.once('error', reject);
      child.once('exit', (code) =>
        reject(new Error(`Fixture exited with ${code}`)),
      );
    });
    return { port, exit };
  }
  const localMetro = await listen(mobile, 'packager-status:running');
  const otherMetro = await listen(dir, 'packager-status:running');
  const notMetro = await listen(mobile, 'unrelated service');
  const run = (port) =>
    promisify(execFile)('make', ['mobile-ios-go', `MOBILE_PORT=${port}`], {
      cwd: dir,
      env: { ...process.env, TEST_EXIT: 'yes' },
      timeout: 8000,
    });
  const result = await run(localMetro.port);
  assert.match(result.stdout, /Stopping this worktree's Metro/);
  assert.match(result.stdout, new RegExp(`fixture-port:${localMetro.port}`));
  assert.match(result.stdout, /fixture-args:start --go --ios --localhost --port /);
  await localMetro.exit;
  for (const [port, expected] of [
    [otherMetro.port, 'packager-status:running'],
    [notMetro.port, 'unrelated service'],
  ]) {
    await assert.rejects(run(port), /No process was stopped/);
    const res = await fetch(`http://127.0.0.1:${port}/status`);
    assert.equal(await res.text(), expected);
  }
});
