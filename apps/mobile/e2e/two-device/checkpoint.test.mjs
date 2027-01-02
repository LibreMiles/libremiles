import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { allowedExpiryIds, disposableEndpoint, reached, snapshot } from './checkpoint.mjs';

const owner = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const account = 'bbbbbbbb-2222-4222-8222-bbbbbbb0bbbb';
const defaultExpiry = 'bbbbbbbb-2222-8222-8222-bbbbbbb00001';
const migratingAccount = 'dddddddd-4444-4444-8444-dddddddfdddd';
const initialExpiry = 'dddddddd-4444-8444-8444-dddddddf0001';
const canonicalExpiry = 'dddddddd-4444-8444-8444-ddddddd00001';
const observations = [14500, 15600, 14600, 15700];
const at = i => new Date(Date.UTC(2030, 0, 1, 0, i)).toISOString();
function restore(n) {
  return { owner_id: owner, expiries: [{
    id: defaultExpiry, owner_id: owner, account_id: account,
    amount: observations[n - 1], unit: 'Avios', expires_on: '2030-11-07', expiry_month: null, expiry_year: null,
    confirmed: true, tombstone_at: null, revision: n, updated_at: at(n),
  }], accounts: [{
    id: account, owner_id: owner, provider: 'british-airways', source: 'synced',
    balance: observations[n - 1], membership_enrolled: true, last_partner_sync_at: at(n), tombstone_at: null,
  }], balance_history: observations.slice(0, n).map((balance, i) => ({
    id: 'cccccccc-3333-4333-8333-' + String(i + 1).padStart(12, '0'),
    account_id: account, owner_id: owner, balance, observed_at: at(i + 1), tombstone_at: null,
    balance_date: at(i + 1).slice(0, 10), ordinal: i, revision: 1, updated_at: at(i + 1),
  })) };
}
const previous = (stage, n) => ({ stage, snapshot: snapshot(restore(n), owner) });
const visible = (stage, n, prev) => reached(stage, snapshot(restore(n), owner), prev);
const empty = () => ({ owner_id: owner, accounts: [], expiries: [], balance_history: [] });

test('nine ordered independent UI checkpoints retain one row and append the four observations', () => {
  let prev = null;
  for (const [stage, n] of [
    ['ios-connect', 1], ['android-mismatch', 1], ['android-link', 2], ['ios-refresh', 3],
    ['android-saw-a', 3], ['android-refresh', 4], ['ios-saw-b', 4], ['android-disconnect', 4], ['ios-still-linked', 4],
  ]) {
    assert.equal(visible(stage, n, prev), true);
    prev = previous(stage, n);
  }
  assert.throws(() => visible('ios-refresh', 3, previous('ios-connect', 1)), /out-of-order/);
});

test('only the empty initial Wallet, async enrollment and unchanged preceding write are pending', () => {
  assert.equal(reached('ios-connect', snapshot(empty(), owner), null), false);
  const enrolling = restore(1);
  enrolling.accounts[0].membership_enrolled = false;
  assert.equal(reached('ios-connect', snapshot(enrolling, owner), null), false);
  assert.equal(visible('android-link', 1, previous('android-mismatch', 1)), false);
  assert.throws(() => visible('android-link', 4, previous('android-mismatch', 1)), /Unexpected/);
  assert.throws(() => reached('android-link', null, previous('android-mismatch', 1)), /disappeared/);
});

test('newly generated cloud ID or history rewrites, even with matching balances, are failures', () => {
  const renamed = restore(2);
  renamed.accounts[0].id = migratingAccount;
  [...renamed.balance_history, ...renamed.expiries].forEach(row => { row.account_id = migratingAccount; });
  renamed.expiries[0].id = canonicalExpiry;
  assert.throws(() => reached('android-link', snapshot(renamed, owner), previous('android-mismatch', 1)), /ID changed/);
  const rewritten = restore(3);
  rewritten.balance_history[0].id = owner;
  assert.throws(() => reached('ios-refresh', snapshot(rewritten, owner), previous('android-link', 2)), /row identity changed/);
  rewritten.balance_history[0].id = rewritten.balance_history[1].id;
  assert.throws(() => snapshot(rewritten, owner), /Duplicate/);
});

test('only SQL write bookkeeping can change on existing history rows after an appended observation', () => {
  for (const [stage, predecessor, n] of [
    ['android-link', 'android-mismatch', 2], ['ios-refresh', 'android-link', 3], ['android-refresh', 'android-saw-a', 4],
  ]) {
    const before = previous(predecessor, n - 1);
    const current = restore(n);
    // The actual enrichment RPC bumps both columns on every replayed row.
    for (const row of current.balance_history.slice(0, -1)) {
      row.revision += 1;
      row.updated_at = at(n);
    }
    assert.equal(reached(stage, snapshot(current, owner), before), true);
    for (const [key, value, diagnosis] of [
      ['balance', 20000, /Unexpected account balance or history/],
      ['observed_at', at(0), /observation time changed/],
      ['balance_date', '2029-12-31', /balance date changed/],
      ['ordinal', 9, /ordinal order/],
      ['tombstone_at', at(n), /deleted balance history/],
      ['account_id', owner, /different account/],
      ['other_field', 'different', /history content changed/],
    ]) {
      const altered = structuredClone(current);
      altered.balance_history[0][key] = value;
      assert.throws(() => reached(stage, snapshot(altered, owner), before), diagnosis);
    }
  }
});

test('an observed balance is pending until exact-date BA expiry covers that balance', () => {
  const interim = restore(2);
  const baseline = previous('android-mismatch', 1);
  interim.expiries[0].amount = 14500;
  assert.equal(reached('android-link', snapshot(interim, owner), baseline), false);
  interim.expiries[0].amount = 15600;
  assert.equal(reached('android-link', snapshot(interim, owner), baseline), true);
  interim.expiries[0].amount = 200;
  assert.throws(() => reached('android-link', snapshot(interim, owner), baseline), /expiry/);
  interim.expiries[0].expires_on = '2030-11-08';
  assert.throws(() => snapshot(interim, owner), /exact fixture expiry/);
});

test('derive UUIDv8 expiry keys even when the cloud account is UUIDv4', () => {
  assert.deepEqual(allowedExpiryIds(account), { initial: defaultExpiry, canonical: defaultExpiry });
  assert.deepEqual(allowedExpiryIds(migratingAccount), { initial: initialExpiry, canonical: canonicalExpiry });
  assert.deepEqual(allowedExpiryIds('ffffffff-1111-4111-ff11-fffffff2ffff'), {
    initial: 'ffffffff-1111-8111-bf11-fffffff20001',
    canonical: 'ffffffff-1111-8111-bf11-fffffff00001',
  });
});

test('first enrichment may retire only the exact initial expiry key and must preserve that tombstone', () => {
  const migrated = n => {
    const w = restore(n);
    w.accounts[0].id = migratingAccount;
    [...w.balance_history, ...w.expiries].forEach(row => { row.account_id = migratingAccount; });
    w.expiries[0].id = n === 1 ? initialExpiry : canonicalExpiry;
    if (n > 1) w.expiries.push({
      ...w.expiries[0], id: initialExpiry, amount: 14500,
      tombstone_at: at(2), revision: 2, updated_at: at(2),
    });
    return w;
  };
  const initial = snapshot(migrated(1), owner);
  const before = { stage: 'android-mismatch', snapshot: initial };
  const linked = migrated(2);
  assert.equal(reached('ios-connect', initial, null), true);
  assert.equal(reached('android-link', snapshot(linked, owner), before), true);
  assert.equal(reached('ios-refresh', snapshot(migrated(3), owner), {
    stage: 'android-link', snapshot: snapshot(linked, owner),
  }), true);
  const alteredTombstone = migrated(2);
  alteredTombstone.expiries[1].amount = 14400;
  assert.throws(() => reached('android-link', snapshot(alteredTombstone, owner), before), /expiry identity change/);
  assert.throws(() => reached('ios-refresh', snapshot(migrated(3), owner), {
    stage: 'android-link', snapshot: snapshot(alteredTombstone, owner),
  }), /Retired cloud expiry changed/);
  const noTombstone = structuredClone(linked);
  noTombstone.expiries.pop();
  assert.throws(() => reached('android-link', snapshot(noTombstone, owner), before), /expiry identity change/);
  const duplicate = structuredClone(linked);
  duplicate.expiries[1].tombstone_at = null;
  assert.throws(() => snapshot(duplicate, owner), /one live/);
  const unknown = structuredClone(linked);
  unknown.expiries[0].id = owner;
  assert.throws(() => snapshot(unknown, owner), /Unknown fixture expiry identity/);
  const readOnly = migrated(3);
  readOnly.expiries[1].revision = 8;
  assert.throws(() => reached('android-saw-a', snapshot(readOnly, owner), {
    stage: 'ios-refresh', snapshot: snapshot(migrated(3), owner),
  }), /changed the cloud Wallet: expiry/);
});

test('wrong membership and device-only disconnect cannot modify account metadata, expiries or history', () => {
  for (const [stage, priorStage, n] of [['android-mismatch', 'ios-connect', 1], ['android-saw-a', 'ios-refresh', 3], ['android-disconnect', 'ios-saw-b', 4]]) {
    for (const change of [
      w => { w.accounts[0].revision = 99; },
      w => { w.balance_history[0].updated_at = at(50); },
      w => { w.expiries[0].revision += 1; },
      w => { w.expiries[0].amount -= 5; },
    ]) {
      const wallet = restore(n);
      change(wallet);
      assert.throws(() => reached(stage, snapshot(wallet, owner), previous(priorStage, n)), /changed/);
    }
  }
});

test('incorrect owner, tombstones, extra rows, and nested/private fields are refused without logging their values', () => {
  for (const key of ['identity_hash', 'syncMemberKey', 'verifier', 'access_token', 'cookie']) {
    const w = restore(1);
    w.profile = { nested: [{ [key]: 'sensitive-test-canary' }] };
    assert.throws(() => snapshot(w, owner), err => /private/.test(err.message) && !err.message.includes('canary'));
  }
  const w = restore(1);
  assert.throws(() => snapshot(w, account), /owner/);
  w.accounts.push({ ...w.accounts[0], tombstone_at: at(4) });
  assert.throws(() => snapshot(w, owner), /exactly one/);
});

test('evidence includes only limited metadata and no raw restore, ownership, identity, or profile', () => {
  const wallet = restore(1);
  wallet.profile = { theme: 'private-test-canary' };
  wallet.accounts[0].account_name = 'private-test-canary';
  const evidence = JSON.stringify(snapshot(wallet, owner));
  assert.ok(!evidence.includes('private-test-canary'));
  assert.ok(!evidence.includes(owner));
});

test('credentials are sent only to the loopback endpoint allocated to this exact disposable CLI stack', t => {
  const temp = mkdtempSync(join(tmpdir(), 'checkpoint-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const dir = join(temp, 'libremiles-db-ci.Qa123456');
  mkdirSync(join(dir, 'supabase'), { recursive: true });
  const env = {
    DB_TEST_WORKDIR: dir, DB_TEST_PROJECT: 'libremiles_ci_qa123456', DB_TEST_STATUS: join(dir, 'status.json'),
    DISPOSABLE_SUPABASE_URL: 'http://127.0.0.1:40501', DISPOSABLE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
  };
  writeFileSync(join(dir, 'api-port'), '40501');
  writeFileSync(join(dir, 'supabase/config.jsonc'), '{"project_id": "libremiles_ci_qa123456","api":{"port":40501}}');
  writeFileSync(env.DB_TEST_STATUS, JSON.stringify({ API_URL: env.DISPOSABLE_SUPABASE_URL, PUBLISHABLE_KEY: env.DISPOSABLE_SUPABASE_PUBLISHABLE_KEY }));
  assert.equal(disposableEndpoint(env).base, env.DISPOSABLE_SUPABASE_URL);
  const macDir = temp + '//libremiles-db-ci.Qa123456';
  assert.equal(disposableEndpoint({ ...env, DB_TEST_WORKDIR: macDir, DB_TEST_STATUS: macDir + '/status.json' }).base,
    env.DISPOSABLE_SUPABASE_URL);
  for (const override of [
    { DISPOSABLE_SUPABASE_URL: 'https://project.example.test' }, { DISPOSABLE_SUPABASE_URL: 'http://127.0.0.1:54321' },
    { DB_TEST_PROJECT: 'milesapp' }, { DB_TEST_STATUS: join(temp, 'developer.json') },
    { DB_TEST_STATUS: dir + '/nested/../status.json' }, { DB_TEST_WORKDIR: temp + '/./libremiles-db-ci.Qa123456' },
    { DISPOSABLE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_canary' },
  ]) assert.throws(() => disposableEndpoint({ ...env, ...override }));
  writeFileSync(join(dir, 'supabase/config.jsonc'), '{"project_id":"milesapp"}');
  assert.throws(() => disposableEndpoint(env), /configuration/);
  const target = join(temp, 'real-status.json');
  writeFileSync(target, readFileSync(env.DB_TEST_STATUS));
  rmSync(env.DB_TEST_STATUS);
  symlinkSync(target, env.DB_TEST_STATUS);
  assert.throws(() => disposableEndpoint(env), /Missing disposable CLI status/);
  const link = join(temp, 'external', 'libremiles-db-ci.Qa123456');
  mkdirSync(join(temp, 'external'));
  symlinkSync(dir, link);
  assert.throws(() => disposableEndpoint({ ...env, DB_TEST_WORKDIR: link, DB_TEST_STATUS: link + '/status.json' }),
    /Not a disposable Wallet test project/);
});

test('the CLI binds checkpoints to a single run and only writes allowlisted evidence', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'checkpoint-cli-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const fixture = join(temp, 'libremiles-db-ci.Ab123456'), evidence = join(temp, 'evidence');
  mkdirSync(join(fixture, 'supabase'), { recursive: true });
  const sessionToken = 'synthetic-token-not-for-evidence';
  let nextWallet = restore(1), requests = 0;
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/auth/v1/token?grant_type=password') {
      res.end(JSON.stringify({ access_token: sessionToken, user: { id: owner } }));
    } else if (req.url === '/rest/v1/rpc/wallet_restore' && req.headers.authorization === 'Bearer ' + sessionToken) {
      requests++;
      res.end(JSON.stringify(nextWallet));
    } else { res.writeHead(403); res.end('{}'); }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = String(server.address().port), base = 'http://127.0.0.1:' + port;
  const env = { DB_TEST_PROJECT: 'libremiles_ci_ab123456', DB_TEST_WORKDIR: fixture, DB_TEST_STATUS: join(fixture, 'status.json'),
    DISPOSABLE_SUPABASE_URL: base, DISPOSABLE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' };
  writeFileSync(join(fixture, 'api-port'), port);
  writeFileSync(join(fixture, 'supabase/config.jsonc'), JSON.stringify({ project_id: env.DB_TEST_PROJECT, api: { port: Number(port) } }));
  writeFileSync(env.DB_TEST_STATUS, JSON.stringify({ API_URL: base, PUBLISHABLE_KEY: env.DISPOSABLE_SUPABASE_PUBLISHABLE_KEY }));
  const invoke = stage => promisify(execFile)(process.execPath, [fileURLToPath(new URL('./checkpoint.mjs', import.meta.url)), stage, evidence], { env, timeout: 5000 });
  await assert.rejects(invoke('android-link'));
  assert.equal(requests, 0, 'out-of-order call made a Wallet request');
  for (const stage of ['ios-connect', 'android-mismatch']) {
    const { stdout } = await invoke(stage);
    const report = readFileSync(join(evidence, stage + '.json'), 'utf8');
    assert.ok(stdout.includes('Cloud verified'));
    assert.equal(JSON.parse(report).snapshot.balance, 14500);
    for (const secret of [sessionToken, owner, env.DISPOSABLE_SUPABASE_PUBLISHABLE_KEY]) assert.ok(!(report + stdout).includes(secret));
  }
  assert.equal(requests, 3, 'read-only stage requires two independent snapshots');
  await assert.rejects(invoke('ios-connect'), /already exists/);
  nextWallet = restore(2);
  nextWallet.balance_history[0].balance = 20000;
  await assert.rejects(invoke('android-link'), /Unexpected account balance or history/);
  const invalidFile = join(evidence, 'android-link.failure.json');
  const invalid = JSON.parse(readFileSync(invalidFile, 'utf8'));
  assert.deepEqual(invalid.expected.historyBalances, [14500, 15600]);
  assert.equal(invalid.observed.history[0].balance, 20000);
  assert.equal(invalid.expected.priorAccountId, account);
  // A separate failure case uses the same mock server/evidence baseline.
  rmSync(invalidFile);
  nextWallet = restore(2);
  nextWallet.accounts[0].identity_hash = 'synthetic-secret-in-response';
  await assert.rejects(invoke('android-link'), error => error.stderr.includes('private membership') && !error.stderr.includes('synthetic-secret-in-response'));
  const rejected = readFileSync(join(evidence, 'android-link.failure.json'), 'utf8');
  assert.equal(JSON.parse(rejected).observed, null);
  assert.ok(!rejected.includes('synthetic-secret-in-response'));
  assert.ok(!rejected.includes(sessionToken));
});
