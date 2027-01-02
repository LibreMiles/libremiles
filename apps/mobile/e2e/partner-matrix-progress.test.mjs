import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  createProgressState,
  formatProgressLine,
  ingestLogChunk,
  summarizeOutcome,
} from './partner-matrix-progress.mjs';

const syntheticLog = `
20:43:07.018 [ INFO] maestro.Maestro.inputText: Inputting text: Emirates
20:43:20.882 [ INFO] maestro.cli.runner.CliConsoleListener.onCommandStart: Take screenshot \${PARTNER}-connect RUNNING
20:43:25.735 [ INFO] maestro.cli.runner.CliConsoleListener.onCommandStart: Tap on "^Sync now$" RUNNING
20:43:30.056 [ INFO] maestro.cli.runner.CliConsoleListener.onCommandStart: Take screenshot \${PARTNER}-refresh RUNNING
20:43:40.445 [ INFO] maestro.cli.runner.CliConsoleListener.onCommandStart: Take screenshot \${PARTNER}-interactive-fallback RUNNING
20:43:45.277 [ INFO] maestro.cli.runner.CliConsoleListener.onCommandStart: Tap on "^Unlink and remove account$" RUNNING
20:43:54.091 [ INFO] maestro.Maestro.inputText: Inputting text: Emirates
20:44:03.843 [ INFO] maestro.cli.runner.CliConsoleListener.onCommandStart: Take screenshot \${PARTNER}-reconnect RUNNING
20:44:03.959 [ INFO] maestro.cli.runner.CliConsoleListener.onCommandFinished: Take screenshot \${PARTNER}-reconnect COMPLETED
20:44:13.088 [ INFO] maestro.Maestro.inputText: Inputting text: IndiGo
password=should-never-print
Inputting text: NotAPartner
Tapping on element with token=abc
`;

test('allowlisted debug events produce partner connect, refresh, and unlink progress', () => {
  const state = createProgressState();
  const lines = ingestLogChunk(state, syntheticLog);
  assert.deepEqual(lines, [
    '[1/9] Emirates — Connect (0 done, 8 after this)',
    '[1/9] Emirates — Refresh (0 done, 8 after this)',
    '[1/9] Emirates — Fallback (0 done, 8 after this)',
    '[1/9] Emirates — Unlink (0 done, 8 after this)',
    '[1/9] Emirates — Reconnect (0 done, 8 after this)',
    '[1/9] Emirates — Reconnect (1 done, 8 after this)',
    '[2/9] IndiGo — Connect (1 done, 7 after this)',
  ]);
  assert.equal(formatProgressLine(state), '[2/9] IndiGo — Connect (1 done, 7 after this)');
  assert.equal(lines.join('\n').includes('password'), false);
  assert.equal(lines.join('\n').includes('NotAPartner'), false);
  assert.equal(lines.join('\n').includes('token='), false);
});

test('elapsed waiting does not mark a partner complete', () => {
  const state = createProgressState();
  ingestLogChunk(state, 'Inputting text: IndiGo\n');
  const waiting = formatProgressLine(state, { waiting: true, elapsedMs: 72000 });
  assert.equal(waiting, '[2/9] IndiGo — Connect (0 done, 7 after this) · still waiting, 1m 12s elapsed');
  assert.equal(state.done, 0);
  assert.equal(summarizeOutcome({ exitCode: null, state }).complete, false);
});

test('final outcome uses Maestro exit status, not elapsed time', () => {
  const state = createProgressState();
  ingestLogChunk(state, syntheticLog);
  assert.deepEqual(summarizeOutcome({ exitCode: 0, state }), {
    complete: true,
    ok: true,
    line: 'Partner matrix passed.',
  });
  assert.deepEqual(summarizeOutcome({ exitCode: 1, state }), {
    complete: true,
    ok: false,
    line: 'Partner matrix failed at [2/9] IndiGo — Connect.',
  });
});

async function waitFor(predicate, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('timed out');
}

test('stub runner prints live progress and exits with the child status', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'partner-matrix-progress-'));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const heartbeatAck = join(dir, 'heartbeat-seen');
  const debug = join(dir, 'debug');
  const logDir = join(debug, '.maestro', 'tests', 'run');
  await mkdir(logDir, { recursive: true });
  const stub = join(dir, 'stub-maestro.sh');
  await writeFile(stub, `#!/usr/bin/env bash
set -euo pipefail
log="$1"
mkdir -p "$(dirname "$log")"
printf '%s\\n' 'Inputting text: Emirates' >> "$log"
for ((attempt=0; attempt<200; attempt++)); do
  [[ ! -e "$2" ]] || break
  sleep 0.05
done
[[ -e "$2" ]]
printf '%s\\n' 'Inputting text: IndiGo' >> "$log"
printf '%s\\n' 'Waiting for flows to complete...'
exit "\${STUB_EXIT:-0}"
`, { mode: 0o755 });

  const child = spawn(process.execPath, [
    new URL('./partner-matrix-progress.mjs', import.meta.url).pathname,
    '--debug-output', debug,
    '--heartbeat-ms', '80',
    '--',
    'bash', stub, join(logDir, 'maestro.log'), heartbeatAck,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let stdout = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  const closed = new Promise((resolve) => child.on('close', resolve));
  try {
    await waitFor(() => /Emirates — Connect.*still waiting/.test(stdout), 8000);
    await writeFile(heartbeatAck, 'ready');
  } finally {
    // The stub also has a deadline if an assertion fails before acknowledgment.
    if (!stdout.includes('still waiting')) child.kill('SIGTERM');
  }
  const code = await closed;
  assert.equal(code, 0);
  assert.match(stdout, /\[1\/9] Emirates — Connect \(0 done, 8 after this\)/);
  assert.match(stdout, /\[2\/9] IndiGo — Connect \(1 done, 7 after this\)/);
  assert.match(stdout, /still waiting/);
  assert.match(stdout, /Partner matrix passed\./);
  assert.equal(stdout.includes('Waiting for flows to complete'), false);
  assert.equal(stdout.includes('password'), false);
});

test('reporter stops when the stub runner fails or is interrupted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'partner-matrix-progress-fail-'));
  const debug = join(dir, 'debug');
  await mkdir(debug, { recursive: true });
  const stub = join(dir, 'stub-maestro.sh');
  await writeFile(stub, `#!/usr/bin/env bash
set -euo pipefail
sleep 30
`, { mode: 0o755 });

  const child = spawn(process.execPath, [
    new URL('./partner-matrix-progress.mjs', import.meta.url).pathname,
    '--debug-output', debug,
    '--heartbeat-ms', '50',
    '--',
    'bash', stub,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let stdout = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  await waitFor(() => stdout.includes('still waiting'));
  const started = Date.now();
  child.kill('SIGTERM');
  const code = await new Promise((resolve) => child.on('close', resolve));
  assert.notEqual(code, 0);
  assert.match(stdout, /Partner matrix interrupted\./);
  assert.ok(Date.now() - started < 3000, 'reporter should stop without waiting for the stub sleep');
});
