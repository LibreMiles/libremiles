// Real Edge, Auth, and PostgREST contract. Never point this at a hosted or
// developer stack: the tests deliberately hard-delete synthetic users.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const { DB_TEST_PROJECT, DB_TEST_STATUS, DISPOSABLE_SUPABASE_URL, DISPOSABLE_SUPABASE_PUBLISHABLE_KEY } = process.env;
assert.match(DB_TEST_PROJECT ?? '', /^libremiles_ci_[a-z0-9]{8}$/);
assert.match(DISPOSABLE_SUPABASE_URL ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(DISPOSABLE_SUPABASE_PUBLISHABLE_KEY, 'Disposable project key required');
const status = JSON.parse(readFileSync(DB_TEST_STATUS));
assert.equal(status.API_URL, DISPOSABLE_SUPABASE_URL);

function sql(input) {
  return execFileSync('docker', ['exec', '-i', 'supabase_db_' + DB_TEST_PROJECT,
    'psql', '-XqAt', '--username', 'postgres', '--dbname', 'postgres', '--set', 'ON_ERROR_STOP=1'],
  { input, encoding: 'utf8' }).trim();
}

async function api(path, { method = 'POST', token, body, expect = [200], code } = {}) {
  const headers = { apikey: DISPOSABLE_SUPABASE_PUBLISHABLE_KEY };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(DISPOSABLE_SUPABASE_URL + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  const payload = await response.json().catch(() => null);
  assert.ok(expect.includes(response.status), `${method} ${path} returned ${response.status}; code ${payload?.code ?? payload?.error_code ?? 'none'}, expected ${expect}`);
  if (code) assert.equal(payload?.code, code);
  return payload;
}

const endpoint = '/functions/v1/delete-account';
const deleteRequest = (token, body, expect, code) => api(endpoint, { body, token, expect, code });
const rpc = (name, body, token, expect) => api('/rest/v1/rpc/' + name, { body, token, expect });
const restore = (user) => rpc('wallet_restore', { p_owner_id: user.id }, user.token);
const signIn = (user) => api('/auth/v1/token?grant_type=password', {
  body: { email: user.email, password: user.password },
});
const claims = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
const session = (p) => {
  assert.match(p.user.id, /^[0-9a-f-]{36}$/);
  assert.ok(p.access_token);
  return { id: p.user.id, token: p.access_token, refresh: p.refresh_token };
};
async function signUp(email = `account-deletion-${randomUUID()}@example.test`, password = randomUUID()) {
  const p = await api('/auth/v1/signup', { body: { email, password }, expect: [200, 201] });
  return { ...session(p), email, password };
}
const tables = ['wallet_accounts', 'wallet_expiries', 'wallet_account_balance_history', 'wallet_profile'];
const count = (table, owner) => Number(sql(`select count(*) from public.${table} where owner_id = '${owner.id}';`));

async function seedWallet(user, balance) {
  const id = randomUUID();
  await rpc('wallet_write_account', {
    p_owner_id: user.id, p_expected_revision: 0,
    p_account: { id, account_name: 'Synthetic Wallet', provider: 'air-india', category: 'airline', unit: 'points', balance, source: 'manual' },
    p_expiries: [{ id: randomUUID(), account_id: id, amount: 10, unit: 'points', expires_on: '2099-11-19', confirmed: true }],
    p_balance_history: [{ id: randomUUID(), account_id: id, balance, balance_date: '2025-01-15', observed_at: '2025-01-15T10:00:00Z' }],
  }, user.token);
  await rpc('wallet_write_profile', {
    p_owner_id: user.id, p_expected_revision: 0, p_theme: 'dark',
    p_expiry_reminders: true, p_sync_issues: true, p_monthly_summary: false,
  }, user.token);
}
const report = (user, p_partner = 'accor', expect = [204]) => rpc('sync_event_ingest_v1', {
  p_partner, p_outcome: 'success', p_app_version: '0.1.5',
}, user.token, expect);

const owner = await signUp();
const other = await signUp();
await seedWallet(owner, 100);
await seedWallet(other, 200);
assert.deepEqual(tables.map((name) => count(name, owner)), [1, 1, 1, 1]);
const otherWallet = await restore(other);
await report(owner);
await report(owner, 'indigo');
await report(other);
const storyKey = 'account-deletion-synthetic-' + randomUUID();
const story = sql(`insert into libremiles_feed.stories (story_key, topic, provider_ids, title, summary, source_name, source_url, source_verified_at, published_at)
 values ('${storyKey}', 'guides', array['accor'], 'Synthetic retained story', 'Fixture', 'Example', 'https://example.test/editors', now(), now()) returning id;`);
assert.match(story, /^[0-9a-f-]{36}$/);
sql(`insert into libremiles_feed.editors (user_id) values ('${owner.id}'), ('${other.id}');
 insert into libremiles_feed.reporters (user_id) values ('${owner.id}'), ('${other.id}');
 insert into libremiles_feed.editorial_events (story_id, actor_id, action, revision)
 values ('${story}', '${owner.id}', 'draft_created', 1), ('${story}', '${other.id}', 'published', 2);`);
const telemetry = () => sql('select count(*) from libremiles_private.sync_events;');
const beforeTelemetry = telemetry();
assert.equal(beforeTelemetry, '3');

await api(endpoint, { method: 'OPTIONS', expect: [204] });
await api(endpoint, { method: 'GET', expect: [405], code: 'method_not_allowed' });
await deleteRequest(null, { confirm: true }, [401], 'unauthorized');
await deleteRequest(null, { prepare: true }, [401], 'unauthorized');
await deleteRequest(owner.token, { prepare: true, user_id: other.id }, [400], 'invalid_confirmation');
await deleteRequest(owner.token, { confirm: false }, [400], 'invalid_confirmation');
await deleteRequest(other.token, { confirm: true, user_id: owner.id }, [400], 'invalid_confirmation');
await deleteRequest(other.token, { confirm: true, email: owner.email }, [400], 'invalid_confirmation');
await deleteRequest(owner.token, { confirm: true, unknown: 'a'.repeat(300) }, [400], 'invalid_confirmation');
assert.equal((await restore(owner)).accounts.length, 1);

const initialSession = claims(owner.token).session_id;
assert.match(initialSession, /^[0-9a-f-]{36}$/);
sql(`update auth.mfa_amr_claims set updated_at = now() - interval '10 minutes' where session_id = '${initialSession}';`);
const refreshed = await api('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: owner.refresh } });
assert.equal(claims(refreshed.access_token).session_id, initialSession);
assert.ok(claims(refreshed.access_token).iat > claims(refreshed.access_token).amr[0].timestamp + 300);
await deleteRequest(refreshed.access_token, { prepare: true }, [403], 'reauth_required');
await deleteRequest(refreshed.access_token, { confirm: true }, [403], 'reauth_required');

const cancelled = await signIn(owner);
await api('/auth/v1/logout?scope=local', { token: cancelled.access_token, expect: [204] });
await deleteRequest(cancelled.access_token, { confirm: true }, [401], 'unauthorized');
assert.equal((await restore(owner)).accounts.length, 1);

const reauth = await signIn(owner);
assert.equal(reauth.user.id, owner.id);
assert.notEqual(claims(reauth.access_token).session_id, initialSession);
const { ticket } = await deleteRequest(reauth.access_token, { prepare: true }, [200]);
assert.ok(typeof ticket === 'string' && ticket.startsWith('v1.' + owner.id + '.'));
const statusOf = (t) => deleteRequest(null, { status: t }, [200]);
// A crash after persisting the intent but before sending DELETE is not success.
assert.deepEqual(await statusOf(ticket), { deleted: false });
await deleteRequest(null, { status: ticket.replace(owner.id, other.id) }, [403], 'invalid_status_ticket');
// Deliberately discard the successful delete response, as after a connection loss.
// Read-only recovery can still prove the result, with no live access token.
await deleteRequest(reauth.access_token, { confirm: true }, [200]);
assert.deepEqual(await statusOf(ticket), { deleted: true });
assert.deepEqual(tables.map((name) => count(name, owner)), [0, 0, 0, 0]);
assert.equal(sql(`select count(*) from auth.users where id = '${owner.id}';`), '0');
assert.equal(sql(`select count(*) from auth.sessions where user_id = '${owner.id}';`), '0');
assert.equal(sql(`select count(*) from auth.identities where user_id = '${owner.id}';`), '0');
assert.equal(sql(`select count(*) from libremiles_feed.reporters where user_id = '${owner.id}';`), '0');
assert.equal(sql(`select count(*) from libremiles_feed.editors where user_id = '${owner.id}';`), '0');
assert.equal(sql(`select actor_id is null from libremiles_feed.editorial_events where story_id = '${story}' and revision = 1;`), 't');
assert.equal(sql(`select actor_id from libremiles_feed.editorial_events where story_id = '${story}' and revision = 2;`), other.id);
assert.equal(sql(`select count(*) from libremiles_feed.stories where id = '${story}' and published_at is not null;`), '1');
assert.equal(sql('select count(*) from libremiles_private.sync_account_votes;'), '1');
assert.equal(sql(`select count(*) from libremiles_private.sync_account_votes where scope_key = libremiles_private.sync_scope_key('${other.id}', 'accor');`), '1');
assert.equal(telemetry(), beforeTelemetry);
assert.deepEqual(await restore(other), otherWallet);

await deleteRequest(reauth.access_token, { confirm: true }, [401], 'unauthorized');
await report({ token: reauth.access_token }, 'indigo', [401, 403]);
assert.equal(sql('select count(*) from libremiles_private.sync_account_votes;'), '1');
assert.equal(telemetry(), beforeTelemetry);
await api('/auth/v1/token?grant_type=password', { body: { email: owner.email, password: owner.password }, expect: [400] });
const replacement = await signUp(owner.email, owner.password);
assert.notEqual(replacement.id, owner.id);
assert.deepEqual(await statusOf(ticket), { deleted: true }, 'Original receipt is not a query by email');
const next = await deleteRequest(replacement.token, { prepare: true }, [200]);
assert.deepEqual(await statusOf(next.ticket), { deleted: false });
const empty = await restore(replacement);
for (const collection of ['accounts', 'expiries', 'balance_history']) assert.deepEqual(empty[collection], []);
assert.deepEqual(tables.map((name) => count(name, replacement)), [0, 0, 0, 0]);
console.log('Delete account: real Edge/Auth authorization, read-only recovery before/after commit and same-email recreation, stale refresh, signed-out session, Wallet/identity/vote removal, shared audit and other owner preservation, empty same-email replacement passed.');
