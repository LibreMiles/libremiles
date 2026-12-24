import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

// The app's loopback-only dev sign-in uses this synthetic identity.
const email = 'dev@libremiles.local';
const password = 'libremiles-local-dev-only';
const base = process.env.DISPOSABLE_SUPABASE_URL ?? '';
const key = process.env.DISPOSABLE_SUPABASE_PUBLISHABLE_KEY;
const expiryDate = process.argv[2];
assert.match(base, /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/);
assert.match(key ?? '', /^sb_publishable_[\w-]+$/);
assert.match(expiryDate ?? '', /^\d{4}-\d{2}-\d{2}$/);

async function post(path, body, accessToken) {
  const headers = { apikey: key, 'content-type': 'application/json' };
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  const response = await fetch(base + path, {
    method: 'POST',
    redirect: 'error',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  assert.ok(response.ok, `${path.split('?')[0]} returned HTTP ${response.status}`);
  return response.json();
}

const session = await post('/auth/v1/token?grant_type=password', { email, password });
assert.ok(session.access_token && session.user?.id, 'Local dev sign-in did not issue a session');

for (let attempt = 0; attempt < 30; attempt += 1) {
  const wallet = await post('/rest/v1/rpc/wallet_restore', { p_owner_id: session.user.id }, session.access_token);
  const account = wallet.accounts.find((row) => row.account_name === 'Native Smoke Rewards' && !row.tombstone_at);
  if (account) {
    assert.equal(Number(account.balance), 1234);
    assert.equal(account.unit, 'points');
    if (wallet.expiries.some((row) =>
      row.account_id === account.id && row.expires_on === expiryDate && !row.tombstone_at)) {
      console.log('Disposable Supabase has the manual balance and exact expiry; proceeding to clean restore.');
      process.exit(0);
    }
  }
  await wait(1000);
}
assert.fail('The manual wallet account and exact expiry did not reach disposable Supabase');
