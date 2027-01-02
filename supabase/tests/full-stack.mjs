// Real Supabase Auth + PostgREST contract tests for the disposable test stack only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const { DB_TEST_PROJECT, DB_TEST_WORKDIR, DB_TEST_STATUS, DISPOSABLE_SUPABASE_URL, DISPOSABLE_SUPABASE_PUBLISHABLE_KEY } = process.env;
assert.match(DB_TEST_PROJECT ?? '', /^libremiles_ci_[a-z0-9]{8}$/);
assert.match(DISPOSABLE_SUPABASE_URL ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
const status = JSON.parse(readFileSync(DB_TEST_STATUS));
const publishable = DISPOSABLE_SUPABASE_PUBLISHABLE_KEY;
const service = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
assert.ok(publishable && service, 'Disposable project keys required');
const walletBaseline = '20261222203621';
const membershipBaseline = '20270101154500';

function sql(input) {
  return execFileSync('docker', ['exec', '-i', 'supabase_db_' + DB_TEST_PROJECT,
    'psql', '-XqAt', '--username', 'postgres', '--dbname', 'postgres',
    '--set', 'ON_ERROR_STOP=1'], { input, encoding: 'utf8' }).trim();
}

function supabase(...args) {
  execFileSync('npx', ['--yes', 'supabase@3.8.0', '--workdir', DB_TEST_WORKDIR, ...args], { stdio: 'inherit' });
}

async function api(path, { method = 'GET', body, token, admin = false, expect = [200, 201] } = {}) {
  const headers = { apikey: admin ? service : publishable };
  if (token) headers.Authorization = 'Bearer ' + token;
  // Legacy local service-role keys also require bearer auth.
  if (admin && !service.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + service;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(DISPOSABLE_SUPABASE_URL + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error', signal: AbortSignal.timeout(10_000),
  });
  const payload = await response.json().catch(() => null);
  assert.ok(expect.includes(response.status), `${method} ${path} returned ${response.status} (${payload?.code ?? payload?.error_code ?? 'no code'}); expected ${expect.join('/')}`);
  return payload;
}

const rpc = (name, body, actor, expect) =>
  api('/rest/v1/rpc/' + name, { method: 'POST', body, token: actor?.token, expect });
const table = (name, actor, expect) => api('/rest/v1/' + name, { token: actor?.token, expect });
const denied = (name, body, actor) => rpc(name, body, actor, actor ? [403] : [401, 403, 404]);

async function expectRpcError(name, body, actor, code) {
  const failure = await rpc(name, body, actor, [400, 409]);
  assert.equal(failure.code, code, name);
}

const walletTables = ['wallet_accounts', 'wallet_expiries', 'wallet_account_balance_history', 'wallet_profile'];
const walletRowCount = (tableName, actor) =>
  Number(sql(`select count(*) from public.${tableName} where owner_id = '${actor.id}';`));

async function expectDirectWalletDeleteDenied(actor, accountId) {
  const failure = await api('/rest/v1/wallet_accounts?id=eq.' + accountId, {
    method: 'DELETE', token: actor.token, expect: [403],
  });
  assert.equal(failure.code, '42501');
  sql(`do $$
    begin
      delete from public.wallet_accounts
      where owner_id = '${actor.id}' and id = '${accountId}';
      raise exception 'direct wallet delete unexpectedly succeeded'
        using errcode = 'P0004';
    exception when insufficient_privilege then
      if sqlerrm is distinct from 'direct wallet writes are not permitted' then
        raise;
      end if;
    end;
  $$;`);
}

async function expectAuthWalletCascade(actor) {
  for (const name of walletTables) assert.ok(walletRowCount(name, actor) > 0, `${name} was not seeded`);
  await api('/auth/v1/admin/users/' + actor.id, { method: 'DELETE', admin: true, expect: [200, 204] });
  assert.equal(sql(`select count(*) from auth.users where id = '${actor.id}';`), '0');
  for (const name of walletTables) assert.equal(walletRowCount(name, actor), 0, name);
}

async function waitFor(label, probe) {
  let last;
  for (let i = 0; i < 30; i += 1) {
    try {
      return await probe();
    } catch (error) {
      last = error;
      await sleep(1000);
    }
  }
  throw new Error(label + ' did not become ready', { cause: last });
}

async function signUp(label) {
  const email = `${label}-${randomUUID()}@example.test`;
  const password = randomUUID();
  const result = await api('/auth/v1/signup', { method: 'POST', body: { email, password } });
  assert.match(result.user.id, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.ok(result.access_token, 'Email confirmation must be disabled in the local test profile');
  return { id: result.user.id, token: result.access_token, email, password };
}

async function restore(actor) {
  return rpc('wallet_restore', { p_owner_id: actor.id }, actor);
}

function makeWallet(actor, balance) {
  const id = randomUUID();
  return {
    p_owner_id: actor.id, p_expected_revision: 0,
    p_account: { id, account_name: 'Synthetic wallet row', provider: 'air-india',
      category: 'airline', unit: 'points', balance, source: 'manual' },
    p_expiries: [
      { id: randomUUID(), account_id: id, amount: 10, unit: 'points', expires_on: '2099-11-19', confirmed: true },
      { id: randomUUID(), account_id: id, amount: 30, unit: 'points', expiry_month: 11, expiry_year: 2099, confirmed: false },
    ],
    p_balance_history: [],
  };
}

const byId = (snapshot, id) => snapshot.accounts.find(row => row.id === id);

async function walletContracts() {
  const racer = await signUp('wallet-partner-race');
  const candidates = [100, 200].map((balance) => {
    const candidate = makeWallet(racer, balance);
    candidate.p_account.source = 'synced';
    candidate.p_balance_history.push({ balance, balance_date: '2025-01-15' });
    return candidate;
  });
  const attempts = await Promise.all(candidates.map((candidate) =>
    rpc('wallet_write_account', candidate, racer, [200, 400])
  ));
  assert.equal(attempts.filter((item) => item?.code === 'LM001').length, 1);
  const storedRace = await restore(racer);
  assert.equal(storedRace.accounts.length, 1);
  assert.deepEqual(storedRace.balance_history.map((entry) => entry.balance), [storedRace.accounts[0].balance]);

  const one = await signUp('wallet-a');
  const two = await signUp('wallet-b');
  const first = makeWallet(one, 100);
  const second = makeWallet(two, 200);
  function seedHistory(wallet, balance) {
    wallet.p_balance_history.push({
      id: randomUUID(), account_id: wallet.p_account.id, balance,
      balance_date: '2025-01-15', observed_at: '2025-01-15T10:00:00Z',
    });
  }
  seedHistory(second, 190);
  first.p_account.source = 'synced';
  await rpc('wallet_write_account', first, one);
  await rpc('wallet_write_account', second, two);
  await rpc('wallet_write_profile', { p_owner_id: one.id, p_expected_revision: 0, p_theme: 'dark',
    p_expiry_reminders: true, p_sync_issues: true, p_monthly_summary: false }, one);
  await rpc('wallet_write_profile', { p_owner_id: two.id, p_expected_revision: 0, p_theme: 'light',
    p_expiry_reminders: false, p_sync_issues: false, p_monthly_summary: true }, two);
  const id = first.p_account.id;
  const otherWallet = await restore(two);
  assert.equal(otherWallet.profile.theme, 'light');
  assert.deepEqual(otherWallet.balance_history.map(row => row.id), [second.p_balance_history[0].id]);
  assert.deepEqual(otherWallet.expiries.map(row => row.id).sort(), second.p_expiries.map(row => row.id).sort());
  assert.equal(byId(await restore(one), id).balance, 100);
  assert.equal(byId(otherWallet, second.p_account.id).balance, 200);
  assert.deepEqual((await table('wallet_accounts?select=id', two)).map(row => row.id), [second.p_account.id]);
  await table('wallet_accounts?select=id', null, [401, 403]);
  await denied('wallet_restore', { p_owner_id: one.id }, two);
  await denied('wallet_write_account', first, two);

  const before = await restore(one);
  assert.equal(before.profile.theme, 'dark');
  const dates = before.expiries.map(row => [row.expires_on, row.expiry_month, row.expiry_year, row.confirmed]);
  assert.ok(dates.some(d => JSON.stringify(d) === JSON.stringify(['2099-11-19', null, null, true])));
  assert.ok(dates.some(d => JSON.stringify(d) === JSON.stringify([null, 11, 2099, false])));
  const reauth = await api('/auth/v1/token?grant_type=password', {
    method: 'POST', body: { email: one.email, password: one.password },
  });
  assert.deepEqual(await restore({ ...one, token: reauth.access_token }), before);

  const observe = (balance, date) => rpc('wallet_write_account', {
    ...first, p_account: { id, balance, observed_at: date, partner_balance_observation: true },
  }, one);
  const now = Date.now();
  const newer = new Date(now - 1_000).toISOString();
  const older = new Date(now - 2_000).toISOString();
  const accepted = await observe(90, newer);
  assert.equal(accepted.balance_observation.applied, true);
  const newest = await restore(one);
  assert.equal(byId(newest, id).balance, 90, 'Lower balance from the newer partner observation wins');
  const stale = await observe(800, older);
  assert.equal(stale.balance_observation.reason, 'older_or_equal');
  assert.deepEqual(await restore(one), newest, 'Late arrival of an older observation is a no-op');
  const enrich = (observedAt, revision, tier, expiries = []) => rpc('wallet_write_account', {
    ...first,
    p_expected_revision: revision,
    p_account: {
      ...first.p_account, balance: 90, last_partner_sync_at: observedAt, tier,
      partner_observation_enrichment: true,
    },
    p_expiries: expiries,
    p_balance_history: [],
  }, one);
  const observationRevision = byId(newest, id).revision;
  await enrich(older, observationRevision, 'Stale tier');
  assert.deepEqual(await restore(one), newest, 'Enrichment for an older timestamp is a no-op even at the current revision');
  await enrich(newer, observationRevision, 'Gold');
  const enriched = await restore(one);
  assert.equal(byId(enriched, id).tier, 'Gold');
  assert.equal(byId(enriched, id).last_partner_sync_at, byId(newest, id).last_partner_sync_at);
  assert.deepEqual(enriched.expiries, newest.expiries, 'Tier-only patch keeps all expiry rows');
  assert.deepEqual(enriched.balance_history, newest.balance_history, 'Tier-only patch keeps all balance observations');
  const newExpiry = { id: randomUUID(), amount: 15, unit: 'Points', expires_on: '2099-06-30', confirmed: true };
  await enrich(newer, byId(enriched, id).revision, null, [newExpiry]);
  const withExpiry = await restore(one);
  assert.equal(byId(withExpiry, id).tier, 'Gold', 'Omitted tier is not cleared by expiry enrichment');
  assert.deepEqual(withExpiry.expiries.filter(row => row.id !== newExpiry.id), newest.expiries);
  assert.ok(withExpiry.expiries.some(row => row.id === newExpiry.id));
  assert.deepEqual(withExpiry.balance_history, newest.balance_history);
  const conflict = await rpc('wallet_write_account', {
    ...first, p_expected_revision: 1, p_account: { ...first.p_account, account_name: 'Stale rename' },
  }, one, [400, 409, 500]);
  assert.equal(conflict.code, '40001');
  await rpc('wallet_delete_account', {
    p_owner_id: one.id, p_account_id: id, p_expected_revision: byId(withExpiry, id).revision,
  }, one);
  const deleted = await restore(one);
  assert.ok(!byId(deleted, id) || byId(deleted, id).tombstone_at);
  const replay = await rpc('wallet_write_account', first, one, [400, 409, 500]);
  assert.ok(['40001', '23505'].includes(replay.code));
  assert.deepEqual(await restore(one), deleted);
  for (const provider of ['british-airways', 'qatar-airways']) {
    const partner = makeWallet(one, 1200);
    const partnerId = partner.p_account.id;
    // The final retained nibble must differ from zero to exercise both writer IDs.
    partner.p_account.id = partnerId.slice(0, 31) + 'a' + partnerId.slice(32);
    const remoteHex = partner.p_account.id.replaceAll('-', '');
    const child = prefix => {
      const digits = (prefix + '0001').split('');
      digits[12] = '8';
      digits[16] = ((Number.parseInt(digits[16], 16) & 3) | 8).toString(16);
      return digits.join('').replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5');
    };
    const initialId = child(remoteHex.slice(0, 28));
    const fullId = child(remoteHex.slice(0, 27) + '0');
    assert.notEqual(initialId, fullId);
    Object.assign(partner.p_account, { provider, unit: 'Avios', source: 'synced', last_partner_sync_at: newer });
    const olderExpiry = { id: fullId, amount: 1100, unit: 'Avios', expires_on: '2099-06-30', confirmed: true };
    const otherExpiry = { id: randomUUID(), amount: 100, unit: 'Avios', expires_on: '2099-04-30', confirmed: true };
    partner.p_expiries = provider === 'qatar-airways'
      ? [olderExpiry, { ...olderExpiry, id: initialId }, otherExpiry]
      : [olderExpiry, otherExpiry];
    await rpc('wallet_write_account', partner, one);
    const beforePatch = await restore(one);
    const patch = {
      ...partner,
      p_expected_revision: byId(beforePatch, partner.p_account.id).revision,
      p_account: { ...partner.p_account, partner_observation_enrichment: true },
      p_expiries: [{ ...olderExpiry, id: initialId, amount: 1200, expires_on: '2099-07-31' }],
      p_balance_history: [],
    };
    await rpc('wallet_write_account', patch, one);
    const afterPatch = await restore(one);
    const exactRows = afterPatch.expiries.filter(row => row.account_id === partner.p_account.id && !row.tombstone_at);
    assert.equal(exactRows.length, 2, `${provider} does not add a duplicate exact expiry`);
    assert.equal(exactRows.find(row => row.id === fullId)?.expires_on, '2099-07-31');
    assert.equal(exactRows.find(row => row.id === fullId)?.amount, 1200);
    assert.deepEqual(exactRows.find(row => row.id === otherExpiry.id), beforePatch.expiries.find(row => row.id === otherExpiry.id));
  }
  const liveAccount = makeWallet(one, 110);
  seedHistory(liveAccount, 105);
  await rpc('wallet_write_account', liveAccount, one);
  await expectDirectWalletDeleteDenied(one, liveAccount.p_account.id);
  await expectAuthWalletCascade(one);
  assert.deepEqual(await restore(two), otherWallet, 'Deleting one Auth user must not change any other owner Wallet rows');
  console.log('Wallet: real sign-in and restore, owner isolation, date precision, stale observations, revisions and deletion passed.');
}

async function feedContracts() {
  const editor = await signUp('feed-editor');
  const reporter = await signUp('feed-reporter');
  const reader = await signUp('feed-reader');
  sql(`insert into libremiles_feed.editors(user_id) values ('${editor.id}');
       insert into libremiles_feed.reporters(user_id) values ('${reporter.id}');`);
  const draftBody = {
    p_story_key: 'synthetic-ci-guide', p_topic: 'guides', p_provider_ids: ['air-india'],
    p_title: 'Synthetic CI read test', p_summary: 'Not a live offer',
    p_source_name: 'Test source', p_source_url: 'https://example.test/ci-feed',
  };
  await denied('feed_submit_reporter_draft_v1', draftBody, reader);
  await expectRpcError('feed_submit_reporter_draft_v1', { ...draftBody, p_tags: [''] }, reporter, '22023');
  const [draft] = await rpc('feed_submit_reporter_draft_v1', draftBody, reporter);
  const approval = { p_id: draft.id, p_expected_revision: draft.revision };
  await denied('feed_list_drafts_v1', {}, reporter);
  await denied('feed_approve_draft_v1', approval, reporter);
  await denied('feed_approve_draft_v1', approval, reader);
  assert.deepEqual(await rpc('feed_list_published_v1', {}, reader), []);
  assert.deepEqual(await rpc('feed_list_published_v1', {}), []);
  const [pending] = await rpc('feed_list_drafts_v1', {}, editor);
  assert.equal(pending.id, draft.id);
  const { p_story_key: _storyKey, ...fields } = draftBody;
  const edit = { ...fields, ...approval, p_title: 'Reviewed synthetic CI guide' };
  await denied('feed_revise_draft_v1', edit, reporter);
  const [revised] = await rpc('feed_revise_draft_v1', edit, editor);
  assert.equal(revised.revision, draft.revision + 1);
  await expectRpcError('feed_approve_draft_v1', approval, editor, 'P0001');
  const exactApproval = { ...approval, p_expected_revision: revised.revision };
  await rpc('feed_approve_draft_v1', exactApproval, editor);
  await expectRpcError('feed_approve_draft_v1', exactApproval, editor, 'P0001');
  const [story] = await rpc('feed_list_published_v1', {});
  assert.equal(story.id, draft.id);
  assert.equal('revision' in story, false);
  assert.equal(story.title, edit.p_title);
  assert.deepEqual(await rpc('feed_list_published_v1', {}, reader), [story]);

  const [live] = await rpc('feed_list_editor_published_v1', {}, editor);
  const correction = { ...edit, p_title: 'Corrected synthetic CI guide', p_expected_revision: live.revision };
  await denied('feed_correct_published_v1', correction, reader);
  await expectRpcError('feed_correct_published_v1', { ...correction, p_expected_revision: revised.revision }, editor, 'P0001');
  // Verify an audit-write failure rolls the correction back on the real stack.
  sql("alter table libremiles_feed.editorial_events add constraint ci_reject_correction check (action <> 'published_corrected');");
  try {
    await expectRpcError('feed_correct_published_v1', correction, editor, '23514');
    assert.deepEqual(await rpc('feed_list_published_v1', {}), [story]);
  } finally {
    sql('alter table libremiles_feed.editorial_events drop constraint ci_reject_correction;');
  }
  const [corrected] = await rpc('feed_correct_published_v1', correction, editor);
  assert.equal(corrected.revision, live.revision + 1);
  const [publicCorrection] = await rpc('feed_list_published_v1', {});
  assert.equal(publicCorrection.id, story.id);
  assert.equal(publicCorrection.published_at, story.published_at);
  assert.equal(publicCorrection.title, correction.p_title);
  assert.equal('revision' in publicCorrection, false);
  assert.equal('before_story' in publicCorrection, false);
  await expectRpcError('feed_correct_published_v1', correction, editor, 'P0001');

  const [declined] = await rpc('feed_submit_reporter_draft_v1', { ...draftBody, p_story_key: 'synthetic-ci-reject' }, reporter);
  const rejection = { p_id: declined.id, p_expected_revision: declined.revision, p_reason: 'Incomplete source' };
  await denied('feed_reject_draft_v1', rejection, reporter);
  await expectRpcError('feed_reject_draft_v1', { ...rejection, p_reason: ' ' }, editor, '22023');
  await expectRpcError('feed_reject_draft_v1', { ...rejection, p_expected_revision: declined.revision + 1 }, editor, 'P0001');
  const [rejected] = await rpc('feed_reject_draft_v1', rejection, editor);
  assert.equal(rejected.revision, declined.revision + 1);
  assert.deepEqual(await rpc('feed_list_drafts_v1', {}, editor), []);
  await expectRpcError('feed_approve_draft_v1', { p_id: declined.id, p_expected_revision: rejected.revision }, editor, 'P0001');
  assert.deepEqual(await rpc('feed_list_published_v1', {}), [publicCorrection]);

  // A contribution is shared editorial material, not a Wallet row. Deleting its
  // submitter must neither publish/destroy the draft nor retain their access.
  const [privateDraft] = await rpc('feed_submit_reporter_draft_v1', {
    ...draftBody, p_story_key: 'synthetic-ci-retained-draft',
  }, reporter);
  // Reporters cannot read the queue even with an Editor row. Exercise account
  // deletion for each independently authorized role, without weakening that split.
  await denied('feed_list_drafts_v1', {}, reporter);
  const departingEditor = await signUp('feed-departing-editor');
  sql(`insert into libremiles_feed.editors(user_id) values ('${departingEditor.id}');`);
  assert.ok((await rpc('feed_list_drafts_v1', {}, departingEditor)).some(row => row.id === privateDraft.id));
  assert.equal(sql(`select count(*) from libremiles_feed.editorial_events
    where story_id = '${privateDraft.id}' and actor_id = '${reporter.id}';`), '1');
  for (const actor of [reporter, departingEditor]) {
    await api('/auth/v1/admin/users/' + actor.id, { method: 'DELETE', admin: true, expect: [200, 204] });
  }
  const queue = await rpc('feed_list_drafts_v1', {}, editor);
  assert.equal(queue.find(row => row.id === privateDraft.id)?.title, draftBody.p_title);
  assert.deepEqual(await rpc('feed_list_published_v1', {}), [publicCorrection]);
  assert.equal(sql(`select count(*) from libremiles_feed.editorial_events
    where story_id = '${privateDraft.id}' and actor_id is null;`), '1');
  assert.equal(sql(`select count(*) from libremiles_feed.reporters where user_id = '${reporter.id}';`), '0');
  assert.equal(sql(`select count(*) from libremiles_feed.editors where user_id = '${departingEditor.id}';`), '0');
  // Even an unexpired access token has no editorial rights after account deletion.
  await rpc('feed_list_drafts_v1', {}, departingEditor, [401, 403]);
  await rpc('feed_approve_draft_v1', { p_id: privateDraft.id, p_expected_revision: privateDraft.revision }, departingEditor, [401, 403]);
  await rpc('feed_submit_reporter_draft_v1', { ...draftBody, p_story_key: 'synthetic-ci-deleted-author' }, reporter, [401, 403]);
  assert.deepEqual(await rpc('feed_list_published_v1', {}, reader), [publicCorrection]);

  sql(`update libremiles_feed.editors set enabled = false where user_id = '${editor.id}';`);
  await denied('feed_list_drafts_v1', {}, editor);
  assert.equal(sql(`select count(*) from pg_catalog.pg_auth_members m
    join pg_catalog.pg_roles role on m.roleid = role.oid
    join pg_catalog.pg_roles member on m.member = member.oid
    where role.rolname in ('libremiles_feed_rpc', 'libremiles_wallet_rpc')
      and member.rolname in ('anon', 'authenticated', 'service_role', 'authenticator');`), '0');
  console.log('Feed: real Reporter draft, stale approvals, Editor rejection and correction, audit rollback, validation, public projection, retained private draft and revoked account access passed.');
}

await walletContracts();
await feedContracts();

// Rehearse adding Feed, partner status, and membership verification to a populated Wallet.
supabase('db', 'reset', '--no-seed', '--version', walletBaseline);
assert.equal(sql("select to_regnamespace('libremiles_feed') is null;"), 't');
await waitFor('Auth after reset', () => api('/auth/v1/health'));
const owner = await signUp('upgrade-owner');
const fixture = makeWallet(owner, 321);
fixture.p_account.source = 'synced';
fixture.p_balance_history.push({
  id: randomUUID(), account_id: fixture.p_account.id, balance: 310,
  balance_date: '2025-01-15', observed_at: '2025-01-15T10:00:00Z',
});
await rpc('wallet_write_account', fixture, owner);
await rpc('wallet_write_profile', { p_owner_id: owner.id, p_expected_revision: 0, p_theme: 'dark',
  p_expiry_reminders: true, p_sync_issues: true, p_monthly_summary: false }, owner);
const legacyBank = makeWallet(owner, 75);
legacyBank.p_account = { ...legacyBank.p_account, provider: 'hdfc', category: 'card' };
await rpc('wallet_write_account', legacyBank, owner);
const beforeUpgrade = await restore(owner);
const applied = (version) => sql(`select count(*) from supabase_migrations.schema_migrations where version = '${version}';`);
assert.equal(applied(membershipBaseline), '0');
supabase('db', 'push', '--skip-vault', '--yes');
assert.equal(applied(membershipBaseline), '1');
sql("notify pgrst, 'reload schema';");
await waitFor('Feed API after migration', () => rpc('feed_list_published_v1', {}));
assert.deepEqual(await rpc('feed_list_published_v1', {}), []);
const afterMigration = await restore(owner);
for (const account of afterMigration.accounts) assert.equal(account.membership_enrolled, false);
assert.deepEqual({
  ...afterMigration,
  accounts: afterMigration.accounts.map(({ membership_enrolled, ...account }) => account),
}, beforeUpgrade);
assert.equal(sql(`select count(*) from libremiles_private.wallet_membership_legacy
  where owner_id = '${owner.id}' and account_id = '${fixture.p_account.id}';`), '1');
assert.equal(sql(`select count(*) from libremiles_private.wallet_membership_legacy
  where owner_id = '${owner.id}' and account_id = '${legacyBank.p_account.id}';`), '0');
const newCatalog = makeWallet(owner, 42);
newCatalog.p_account = { ...newCatalog.p_account, provider: 'british-airways' };
await rpc('wallet_write_account', newCatalog, owner);
await rpc('wallet_write_account', {
  ...newCatalog, p_expected_revision: 1,
  p_account: { ...newCatalog.p_account, provider: 'custom', account_name: 'Edited by older client' },
}, owner);
const upgraded = await restore(owner);
assert.equal(upgraded.accounts.find((row) => row.id === newCatalog.p_account.id)?.provider, 'british-airways');
await expectDirectWalletDeleteDenied(owner, fixture.p_account.id);
assert.deepEqual(await restore(owner), upgraded);
await expectAuthWalletCascade(owner);
console.log('Baseline upgrade: Wallet rows and history survived, old synced memberships stayed unverified, and Auth deletion still cascaded.');
