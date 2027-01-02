#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const PARTNERS = [
  { search: 'Emirates', name: 'Emirates' },
  { search: 'IndiGo', name: 'IndiGo' },
  { search: 'Qatar', name: 'Qatar' },
  { search: 'British Airways', name: 'British Airways' },
  { search: 'Air India', name: 'Air India' },
  { search: 'Accor', name: 'Accor' },
  { search: 'Marriott', name: 'Marriott' },
  { search: 'Singapore', name: 'Singapore' },
  { search: 'Virgin', name: 'Virgin' },
];

const SEARCH_TO_INDEX = new Map(PARTNERS.map((partner, index) => [partner.search, index]));

export function createProgressState() {
  return {
    index: -1,
    stage: 'Connect',
    done: 0,
    syncTaps: 0,
    seenReconnect: false,
    leftover: '',
  };
}

function remainingAfter(index) {
  return Math.max(0, PARTNERS.length - index - 1);
}

function formatElapsed(elapsedMs) {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

export function formatProgressLine(state, options = {}) {
  if (state.index < 0) {
    return options.waiting
      ? `Partner matrix · still waiting, ${formatElapsed(options.elapsedMs ?? 0)} elapsed`
      : 'Partner matrix · starting';
  }
  const partner = PARTNERS[state.index];
  const line = `[${state.index + 1}/9] ${partner.name} — ${state.stage} (${state.done} done, ${remainingAfter(state.index)} after this)`;
  return options.waiting
    ? `${line} · still waiting, ${formatElapsed(options.elapsedMs ?? 0)} elapsed`
    : line;
}

function applyEvent(state, event) {
  if (event.type === 'search') {
    const next = SEARCH_TO_INDEX.get(event.search);
    if (next === undefined) return false;
    if (state.index === next && (state.stage === 'Unlink' || state.stage === 'Reconnect' || state.seenReconnect)) {
      state.stage = 'Reconnect';
      return true;
    }
    if (next === state.index) return false;
    if (state.index >= 0 && !state.seenReconnect && next === state.index + 1) {
      state.done = Math.max(state.done, state.index + 1);
    }
    if (next !== state.done && next !== state.index + 1 && state.index !== -1) return false;
    state.index = next;
    state.stage = 'Connect';
    state.syncTaps = 0;
    state.seenReconnect = false;
    return true;
  }
  if (state.index < 0) return false;
  if (event.type === 'refresh') {
    state.syncTaps += 1;
    state.stage = state.syncTaps === 1 ? 'Refresh' : 'Fallback';
    return true;
  }
  if (event.type === 'fallback') {
    state.stage = 'Fallback';
    return true;
  }
  if (event.type === 'unlink') {
    state.stage = 'Unlink';
    return true;
  }
  if (event.type === 'reconnect-done') {
    state.stage = 'Reconnect';
    state.seenReconnect = true;
    state.done = Math.max(state.done, state.index + 1);
    return true;
  }
  return false;
}

function parseAllowlistedEvent(line) {
  const search = /(?:^|\s)Inputting text: ([A-Za-z ]+)$/.exec(line.trim());
  if (search) return { type: 'search', search: search[1] };
  if (/Tap on "\^Sync now\$" RUNNING/.test(line)) return { type: 'refresh' };
  if (/Take screenshot \$\{PARTNER}-interactive-fallback RUNNING/.test(line)) return { type: 'fallback' };
  if (/Tap on "\^Unlink and remove account\$" RUNNING/.test(line)) return { type: 'unlink' };
  if (/Take screenshot \$\{PARTNER}-reconnect COMPLETED/.test(line)) return { type: 'reconnect-done' };
  return null;
}

export function ingestLogChunk(state, chunk) {
  const text = `${state.leftover}${chunk}`;
  const lines = text.split(/\r?\n/);
  state.leftover = lines.pop() ?? '';
  const emitted = [];
  let last = state.index < 0 ? '' : formatProgressLine(state);
  for (const line of lines) {
    const event = parseAllowlistedEvent(line);
    if (!event || !applyEvent(state, event)) continue;
    const next = formatProgressLine(state);
    if (next !== last) {
      emitted.push(next);
      last = next;
    }
  }
  return emitted;
}

export function summarizeOutcome({ exitCode, state, interrupted = false }) {
  if (interrupted) {
    return { complete: true, ok: false, line: 'Partner matrix interrupted.' };
  }
  if (exitCode === null || exitCode === undefined) {
    return { complete: false, ok: false, line: formatProgressLine(state, { waiting: true, elapsedMs: 0 }) };
  }
  if (exitCode === 0) {
    return { complete: true, ok: true, line: 'Partner matrix passed.' };
  }
  const where = state.index < 0 ? 'startup' : formatProgressLine(state).replace(/ \(.*\)$/, '');
  return { complete: true, ok: false, line: `Partner matrix failed at ${where}.` };
}

async function findMaestroLog(debugOutput) {
  const stack = [debugOutput];
  while (stack.length) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) stack.push(path);
      else if (entry.name === 'maestro.log') return path;
    }
  }
  return null;
}

function parseArgs(argv) {
  const options = { debugOutput: '', heartbeatMs: 15000, command: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      options.command = argv.slice(i + 1);
      break;
    }
    if (arg === '--debug-output') options.debugOutput = argv[++i] ?? '';
    else if (arg === '--heartbeat-ms') options.heartbeatMs = Number(argv[++i]);
  }
  return options;
}

async function readNewLog(path, offset) {
  const info = await stat(path);
  if (info.size <= offset) return { offset, chunk: '' };
  const buf = await readFile(path);
  return { offset: buf.length, chunk: buf.subarray(offset).toString('utf8') };
}

async function runCli(argv) {
  const options = parseArgs(argv);
  if (!options.debugOutput || options.command.length === 0) {
    console.error('Usage: partner-matrix-progress.mjs --debug-output DIR -- command...');
    process.exit(2);
  }

  const state = createProgressState();
  const started = Date.now();
  let lastEventAt = Date.now();
  let logPath = null;
  let offset = 0;
  let interrupted = false;
  let child;

  const print = (line) => {
    process.stdout.write(`${line}\n`);
  };

  const drain = async () => {
    if (!logPath) logPath = await findMaestroLog(options.debugOutput);
    if (!logPath) return false;
    const next = await readNewLog(logPath, offset);
    offset = next.offset;
    const lines = ingestLogChunk(state, next.chunk);
    for (const line of lines) {
      print(line);
      lastEventAt = Date.now();
    }
    return lines.length > 0;
  };

  child = spawn(options.command[0], options.command.slice(1), {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  child.stdout.resume();
  child.stderr.resume();

  const killChild = (signal) => {
    if (!child.pid || child.exitCode !== null) return;
    try { process.kill(-child.pid, signal); } catch { child.kill(signal); }
  };
  const stopChild = (signal) => {
    interrupted = true;
    killChild(signal);
    setTimeout(() => killChild('SIGKILL'), 250).unref();
  };
  process.on('SIGINT', () => stopChild('SIGINT'));
  process.on('SIGTERM', () => stopChild('SIGTERM'));
  process.on('exit', () => killChild('SIGTERM'));

  const timer = setInterval(() => {
    drain().then((changed) => {
      if (!changed && Date.now() - lastEventAt >= options.heartbeatMs) {
        print(formatProgressLine(state, { waiting: true, elapsedMs: Date.now() - started }));
        lastEventAt = Date.now();
      }
    }).catch(() => {});
  }, Math.min(100, options.heartbeatMs));

  const exitCode = await new Promise((resolve) => {
    child.on('close', (code, signal) => {
      if (interrupted || signal) resolve(code ?? 1);
      else resolve(code ?? 1);
    });
  });
  clearInterval(timer);
  await drain();
  const outcome = summarizeOutcome({ exitCode: interrupted ? 1 : exitCode, state, interrupted });
  print(outcome.line);
  process.exit(interrupted ? 1 : exitCode);
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  runCli(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : 'Partner matrix reporter failed.');
    process.exit(1);
  });
}
