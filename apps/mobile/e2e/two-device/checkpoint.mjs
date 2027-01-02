// Local-only acceptance oracle for the two native fixture apps. No service-role
// access: inspect exactly what wallet_restore returns to the signed-in owner.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const balances = [14500, 15600, 14600, 15700];
const expiryDate = '2030-11-07';
const stages = {
  'ios-connect': 1, 'android-mismatch': 1, 'android-link': 2,
  'ios-refresh': 3, 'android-saw-a': 3, 'android-refresh': 4,
  'ios-saw-b': 4, 'android-disconnect': 4, 'ios-still-linked': 4,
};
const order = Object.keys(stages);
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const validTimestamp = value => typeof value === 'string' && isoTimestamp.test(value) && Number.isFinite(Date.parse(value));
class CheckpointError extends Error {}
function requireThat(condition, reason) {
  if (!condition) throw new CheckpointError(reason); // No raw payload/value in diagnostics.
}
function json(path) { return JSON.parse(readFileSync(path, 'utf8')); }

// Cross-check independent markers emitted by with-local-stack.sh. A loopback
// URL alone is not enough: a developer's local project is also on loopback.
export function disposableEndpoint(env) {
  const rawDir = env.DB_TEST_WORKDIR || '';
  const rawStatus = env.DB_TEST_STATUS || '';
  // macOS TMPDIR can end in '/'; mktemp preserves the resulting doubled
  // separator. Accept equivalent separators, not relative paths or traversal.
  const admissible = path => isAbsolute(path) && !path.split('/').some(part => part === '.' || part === '..');
  const dir = normalize(rawDir);
  const id = /^libremiles-db-ci\.([a-z0-9]{8})$/i.exec(basename(dir))?.[1];
  requireThat(admissible(rawDir) && id && env.DB_TEST_PROJECT === 'libremiles_ci_' + id.toLowerCase() &&
    lstatSync(dir).isDirectory(), 'Not a disposable Wallet test project');
  const statusPath = join(dir, 'status.json');
  requireThat(admissible(rawStatus) && normalize(rawStatus) === statusPath &&
    lstatSync(statusPath).isFile(), 'Missing disposable CLI status');
  const port = readFileSync(join(dir, 'api-port'), 'utf8').trim();
  const base = 'http://127.0.0.1:' + port;
  requireThat(/^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535 && env.DISPOSABLE_SUPABASE_URL === base, 'Not the assigned disposable loopback port');
  const config = readFileSync(join(dir, 'supabase/config.jsonc'), 'utf8');
  requireThat(/"project_id"\s*:\s*"([^"]+)"/.exec(config)?.[1] === env.DB_TEST_PROJECT, 'Incorrect disposable project configuration');
  // Ignore JSONC line comments to read only the API block (other services
  // have independent ports). The fixture generator preserves this shape.
  const apiBlock = /"api"\s*:\s*\{([\s\S]*?)"port"\s*:\s*(\d+)/.exec(config.replace(/^\s*\/\/.*$/gm, ''));
  requireThat(apiBlock?.[2] === port, 'Incorrect disposable API configuration');
  const status = json(statusPath);
  const key = env.DISPOSABLE_SUPABASE_PUBLISHABLE_KEY;
  requireThat(status.API_URL === base && /^sb_publishable_[\w-]+$/.test(key || '') &&
    key === status.PUBLISHABLE_KEY, 'Incorrect disposable status or publishable key');
  return { base, key };
}

function digest(value) {
  // DB jsonb key order is not a client contract; normalize keys recursively.
  return createHash('sha256').update(JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : v)).digest('hex');
}

// Match the app's initial and full-account BA expiry key derivations in
// partnerBalanceObservation.ts, including its UUIDv8 version/variant bits.
export function allowedExpiryIds(accountId) {
  const compact = accountId.toLowerCase().replaceAll('-', '').split('');
  compact[12] = '8';
  compact[16] = ((Number.parseInt(compact[16], 16) & 3) | 8).toString(16);
  const normalized = compact.join('');
  const formatted = key => key.replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5');
  return { initial: formatted(normalized.slice(0, 28) + '0001'), canonical: formatted(normalized.slice(0, 27) + '00001') };
}

export function snapshot(wallet, owner) {
  requireThat(wallet && wallet.owner_id === owner && uuid.test(owner), 'Wrong restore owner');
  const hasPrivateField = (value) => value && typeof value === 'object' &&
    Object.entries(value).some(([k, v]) => /(?:identityhash|syncmemberkey|verifier|membershipidentity|membershipkey|memberkey|accesstoken|refreshtoken|cookie)/i.test(k.replaceAll('_', '')) || hasPrivateField(v));
  requireThat(!hasPrivateField(wallet), 'Restore exposed private membership or session data');
  const { accounts, balance_history: history, expiries } = wallet;
  requireThat([accounts, history, expiries].every(Array.isArray), 'Incomplete Wallet restore');
  if (!accounts.length && !history.length && !expiries.length) return null;
  requireThat(accounts.length === 1, 'Expected exactly one cloud account, including tombstones');
  const [account] = accounts;
  requireThat(account.provider === 'british-airways' && account.source === 'synced' &&
    uuid.test(account.id) && account.owner_id === owner && account.tombstone_at === null, 'Wrong provider, account, owner or source');
  requireThat(typeof account.membership_enrolled === 'boolean', 'Missing enrollment state');
  requireThat([...history, ...expiries].every(r => r.owner_id === owner && r.account_id === account.id),
    'Child row belongs to a different account');
  const seen = new Set();
  const entries = history.map(row => {
    requireThat(uuid.test(row.id) && !seen.has(row.id) && row.tombstone_at === null, 'Duplicate or deleted balance history');
    seen.add(row.id);
    requireThat(Number.isSafeInteger(row.balance) && validTimestamp(row.observed_at) &&
      /^\d{4}-\d{2}-\d{2}$/.test(row.balance_date) && Number.isSafeInteger(row.ordinal), 'Invalid balance history observation');
    // The expiry-enrichment RPC replays the full history and bumps revision
    // and updated_at even when all stored observation content is unchanged.
    // Ignore only that bookkeeping when comparing earlier observations on writes.
    const { revision, updated_at, ...content } = row;
    return { balance: row.balance, observedAt: new Date(row.observed_at).toISOString(),
      date: row.balance_date, ordinal: row.ordinal, identity: digest(row.id), content: digest(content), row: digest(row) };
  });
  requireThat(entries.every((h, i) => h.ordinal === i && (!i || h.observedAt > entries[i - 1].observedAt)), 'History not strictly chronological or out of ordinal order');
  requireThat(Number.isSafeInteger(account.balance) && validTimestamp(account.last_partner_sync_at), 'Invalid account observation');
  const ids = allowedExpiryIds(account.id);
  const live = expiries.filter(row => row.tombstone_at === null);
  const retired = expiries.filter(row => row.tombstone_at !== null);
  requireThat(live.length <= 1 && retired.length <= 1, 'Expected one live exact fixture expiry and at most one legacy tombstone');
  const [expiry] = live, [retiredExpiry] = retired;
  const expiryContent = row => {
    const { tombstone_at, revision, updated_at, ...content } = row;
    return digest(content);
  };
  for (const row of expiries) {
    requireThat(row.confirmed === true && row.expires_on === expiryDate &&
      row.expiry_month === null && row.expiry_year === null &&
      row.unit === 'Avios' && Number.isSafeInteger(row.amount), 'Unexpected exact fixture expiry');
  }
  if (expiry) {
    requireThat(expiry.id === ids.initial || expiry.id === ids.canonical, 'Unknown fixture expiry identity');
  }
  if (retiredExpiry) {
    requireThat(ids.initial !== ids.canonical && retiredExpiry.id === ids.initial && expiry?.id === ids.canonical &&
      validTimestamp(retiredExpiry.tombstone_at), 'Unexpected retired fixture expiry');
  }

  return {
    accountId: account.id, balance: account.balance, enrolled: account.membership_enrolled,
    observedAt: new Date(account.last_partner_sync_at).toISOString(), history: entries,
    expiry: expiry ? { date: expiryDate, amount: expiry.amount,
      kind: expiry.id === ids.canonical ? 'canonical' : 'initial',
      identity: digest(expiry.id), content: expiryContent(expiry) } : null,
    retiredExpiry: retiredExpiry ? { oldContent: expiryContent(retiredExpiry), row: digest(retiredExpiry) } : null,
    fingerprints: { account: digest(account), history: digest(history), expiry: digest(expiries) },
    state: digest([accounts, history, expiries]),
  };
}

// Return false only for known, transient states (initial upload/enrollment or
// the exact preceding durable state). Incorrect writes must never be retried.
export function reached(stage, current, previous) {
  requireThat(order.includes(stage), 'Unknown checkpoint');
  const i = order.indexOf(stage), count = stages[stage];
  requireThat(i === 0 ? previous === null : previous?.stage === order[i - 1] && previous.snapshot, 'Missing or out-of-order preceding checkpoint');
  const before = previous?.snapshot;
  if (!current) {
    requireThat(!before, 'Previously saved account disappeared');
    return false;
  }
  if (before) {
    requireThat(current.accountId === before.accountId, 'Cloud account ID changed');
    if (count === stages[previous.stage]) {
      const changed = ['account', 'history', 'expiry'].filter(key => before.fingerprints?.[key] !== current.fingerprints[key]);
      requireThat(before.state === current.state,
        'Read-only, rejected link, or disconnect changed the cloud Wallet' + (changed.length ? ': ' + changed.join(', ') : ''));
      return true;
    }
    if (before.state === current.state) return false;
  }
  requireThat(current.balance === balances[count - 1] && current.history.length === count &&
    current.history.every((h, n) => h.balance === balances[n]), 'Unexpected account balance or history sequence');
  requireThat(current.observedAt === current.history.at(-1).observedAt, 'Account and newest history disagree on observation time');
  if (before) {
    requireThat(before.history.every((h, n) => h.identity === current.history[n].identity), 'Earlier history row identity changed');
    requireThat(before.history.every((h, n) => h.observedAt === current.history[n].observedAt), 'Earlier history observation time changed');
    requireThat(before.history.every((h, n) => h.date === current.history[n].date), 'Earlier history balance date changed');
    requireThat(before.history.every((h, n) => h.ordinal === current.history[n].ordinal), 'Earlier history ordinal changed');
    requireThat(before.history.every((h, n) => h.content === current.history[n].content), 'Earlier history content changed');
  }
  if (!current.enrolled) {
    requireThat(!before, 'Previously enrolled membership lost its enrollment');
    return false;
  }
  // BA writes the balance and exact expiry in separate RPC calls. Do not use
  // the intermediate observation as the baseline for a later read-only stage.
  if (!before) {
    requireThat(!current.retiredExpiry, 'Original connect unexpectedly retired an expiry');
  } else if (current.expiry?.identity !== before.expiry?.identity) {
    // First enrichment may replace its initial derived key with the canonical
    // key. The old expiry must be preserved exactly except for tombstone and
    // the known revision/timestamp updates from the full-account write.
    requireThat(stage === 'android-link' && before.expiry?.kind === 'initial' &&
      current.expiry?.kind === 'canonical' && !before.retiredExpiry &&
      current.retiredExpiry?.oldContent === before.expiry.content, 'Unexpected cloud expiry identity change');
  } else {
    requireThat(before.retiredExpiry?.row === current.retiredExpiry?.row, 'Retired cloud expiry changed');
    requireThat(stage !== 'android-link' || current.expiry?.kind === 'canonical' ||
      current.expiry?.amount !== current.balance, 'First enrichment did not use the canonical expiry key');
  }
  if (current.expiry?.amount !== current.balance) {
    requireThat(before ? current.expiry?.amount === before.balance : !current.expiry, 'Unexpected balance on fixture expiry');
    return false;
  }
  return true;
}

async function post({ base, key }, path, body, token, signal) {
  const headers = { apikey: key, 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const response = await fetch(base + path, {
    method: 'POST', headers, body: JSON.stringify(body), redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  });
  requireThat(response.ok, 'Local Auth/Wallet API returned HTTP ' + response.status);
  return response.json();
}

export async function run(stage, dir) {
  const i = order.indexOf(stage);
  requireThat(i >= 0 && dir, 'Usage: checkpoint.mjs STAGE EVIDENCE_DIR');
  const api = disposableEndpoint(process.env);
  const fixture = process.env.DB_TEST_PROJECT;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const output = join(dir, stage + '.json');
  const failureReport = join(dir, stage + '.failure.json');
  requireThat(!existsSync(output) && !existsSync(failureReport), 'Checkpoint already exists; start with a fresh evidence directory');
  const previous = i ? json(join(dir, order[i - 1] + '.json')) : null;
  requireThat(!previous || previous.fixture === fixture, 'Cannot reuse a checkpoint from another fixture');
  const signal = AbortSignal.timeout(30000);
  let current = null;
  try {
    const session = await post(api, '/auth/v1/token?grant_type=password', {
      email: 'dev@libremiles.local', password: 'libremiles-local-dev-only', // synthetic local app identity
    }, null, signal);
    requireThat(session?.access_token && uuid.test(session.user?.id ?? ''), 'No synthetic local session');
    let passedOnce = false;
    while (!signal.aborted) {
      const wallet = await post(api, '/rest/v1/rpc/wallet_restore', { p_owner_id: session.user.id }, session.access_token, signal);
      current = null; // Never save rejected/unvalidated Wallet payloads.
      current = snapshot(wallet, session.user.id);
      if (reached(stage, current, previous)) {
        // Sample read-only stages twice to catch queued writes after the UI has returned.
        if (!previous || stages[previous.stage] !== stages[stage] || passedOnce) {
          writeFileSync(output, JSON.stringify({ stage, fixture, snapshot: current }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
          console.log('Cloud verified: %s, one BA row, balance %d, %d history entries.', stage, current.balance, current.history.length);
          return;
        }
        passedOnce = true;
      }
      await sleep(750, undefined, { signal });
    }
    throw new CheckpointError('Timed out waiting for expected disposable Wallet state');
  } catch (error) {
    // Only fixed diagnostics and a validated, allowlisted snapshot (or null).
    // Never retain raw rejected rows, arbitrary field values, or Auth responses.
    writeFileSync(failureReport, JSON.stringify({
      stage, reason: message(error),
      expected: {
        historyBalances: balances.slice(0, stages[stage]), expiryDate,
        priorAccountId: uuid.test(previous?.snapshot?.accountId) ? previous.snapshot.accountId : null,
        priorFingerprints: Object.fromEntries(['account', 'history', 'expiry'].flatMap(key => {
          const value = previous?.snapshot?.fingerprints?.[key];
          return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? [[key, value]] : [];
        })),
      },
      observed: current,
    }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    throw error;
  }
}

function message(error) {
  return error instanceof CheckpointError ? error.message :
    ['AbortError', 'TimeoutError'].includes(error.name) ? 'Timed out reading disposable Wallet state' :
      'Could not read local fixture or preceding evidence';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(...process.argv.slice(2)).catch(error => {
    console.error('Wallet checkpoint failed:', message(error));
    process.exitCode = 1;
  });
}
