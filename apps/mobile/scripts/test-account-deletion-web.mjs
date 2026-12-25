import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const [exportPath, playwright] = process.argv.slice(2);
assert(exportPath && playwright, 'Usage: node scripts/test-account-deletion-web.mjs EXPO_EXPORT PLAYWRIGHT_INDEX_MJS');
const { chromium } = await import(pathToFileURL(resolve(playwright)));
const root = resolve(exportPath);
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path));
    assert(file.startsWith(root + sep));
    const types = { '.js': 'application/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.ttf': 'font/ttf' };
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;
const fixtureHost = 'http://127.0.0.1:55731';
const owner = '40000000-0000-4000-8000-000000000001';
const other = '40000000-0000-4000-8000-000000000002';
const newOwnerSameEmail = '40000000-0000-4000-8000-000000000003';
const remote = '41000000-0000-4000-8000-000000000001';
const email = 'dev@libremiles.local';
const localId = 'synthetic-wallet-row';
const now = '2026-12-25T09:00:00Z';
const uidWalletKey = (id) => 'libremiles.wallet.user.v1:' + id;
const cloudKey = 'libremiles.wallet.cloud.v1:' + owner;
const reportingKey = 'libremiles:community-sync:v1:' + owner;
const legacyKey = 'libremiles.wallet.state.v1';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const outcome = process.argv.includes('--unconfirmed') ? 'unconfirmed' :
  process.argv.includes('--cleanup-error') ? 'cleanup-error' : 'success';
try {
  const guest = await browser.newPage({ viewport: { width: 402, height: 874 } });
  await guest.route('**/*', (route) => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  await guest.goto(origin);
  await guest.getByRole('button', { name: 'Explore as guest' }).click();
  await guest.getByRole('tab', { name: 'Profile', exact: true }).click();
  assert.equal(await guest.getByText('Danger Zone', { exact: true }).count(), 0);
  await guest.close();

  const context = await browser.newContext({ viewport: { width: 402, height: 874 } });
  const wallet = { version: 2, ownerUserId: owner, hasCompletedOnboarding: true,
    settings: { theme: 'light', expiryReminders: true, syncIssues: true, monthlySummary: false },
    savedFeedIds: [], personalAccounts: [{ id: localId, programName: 'Synthetic HDFC only', providerId: 'hdfc',
      category: 'card', unit: 'Points', balance: 12345, source: 'manual', syncStatus: 'manual', statusText: 'Manual',
      expiryDate: null, expiryConfirmed: false, updatedAt: now }],
  };
  await context.addInitScript(({ wallet, originalKey, otherKey, cloudKey, reportingKey, legacyKey, now, other, localId, remote, cleanupError }) => {
    if (localStorage.getItem('deletion-fixture-ready')) return;
    localStorage.setItem('deletion-fixture-ready', '1');
    localStorage.setItem(originalKey, JSON.stringify(wallet));
    localStorage.setItem(otherKey, JSON.stringify({ ...wallet, ownerUserId: other }));
    localStorage.setItem(legacyKey, 'unowned data stays intact');
    localStorage.setItem(cloudKey, JSON.stringify({ noticeAcceptedAt: now, restoredAt: now, jobs: [], remoteIds: { [localId]: remote } }));
    localStorage.setItem(reportingKey, 'on');
    if (cleanupError) {
      window.failFixtureCleanup = true;
      const set = Storage.prototype.setItem;
      const remove = Storage.prototype.removeItem;
      Storage.prototype.setItem = function (key, value) {
        if (window.failFixtureCleanup && key === 'libremiles.wallet.erasure.v1:' + wallet.ownerUserId) {
          throw Error('Synthetic retry receipt write failure');
        }
        return set.call(this, key, value);
      };
      Storage.prototype.removeItem = function (key) {
        if (window.failFixtureCleanup && key === originalKey) throw Error('Synthetic wallet removal failure');
        return remove.call(this, key);
      };
    }
  }, { wallet, originalKey: uidWalletKey(owner), otherKey: uidWalletKey(other), cloudKey, reportingKey, legacyKey, now, other, localId, remote,
    cleanupError: outcome === 'cleanup-error' });

  const issued = [];
  const deletions = [];
  let serverDeleted = false;
  const segment = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== fixtureHost) return route.abort();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    const reply = (json, status = 200) => route.fulfill({ status, json, headers });
    if (req.method() === 'OPTIONS') return reply({});
    const bearer = req.headers().authorization;
    const session = issued.find((item) => 'Bearer ' + item.access_token === bearer);
    if (url.pathname === '/auth/v1/token') {
      const userId = serverDeleted ? newOwnerSameEmail : issued.length === 1 ? other : owner;
      const sessionId = '42000000-0000-4000-8000-' + String(issued.length + 1).padStart(12, '0');
      const user = { id: userId, aud: 'authenticated', role: 'authenticated', email, identities: [], created_at: now,
        app_metadata: { provider: 'email' }, user_metadata: { full_name: 'Synthetic QA' } };
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const access_token = segment({ alg: 'HS256', typ: 'JWT' }) + '.' +
        segment({ sub: userId, role: 'authenticated', session_id: sessionId, exp }) + '.fixture-only';
      const data = { access_token, refresh_token: 'fixture-' + sessionId, expires_in: 3600, expires_at: exp, token_type: 'bearer', user };
      issued.push(data);
      return reply(data);
    }
    if (url.pathname === '/auth/v1/user') return session && !(serverDeleted && session.user.id === owner)
      ? reply(session.user) : reply({ code: 'user_not_found', message: 'Synthetic account not found' }, 401);
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers });
    if (url.pathname === '/rest/v1/rpc/feed_is_editor_v1') return reply(false);
    if (url.pathname === '/rest/v1/rpc/wallet_restore') {
      const id = req.postDataJSON()?.p_owner_id;
      assert.equal(session?.user.id, id);
      const accounts = id === owner ? [{ id: remote, owner_id: owner, account_name: 'Synthetic HDFC only', provider: 'hdfc',
        category: 'card', unit: 'Points', balance: 12345, source: 'manual', revision: 1, updated_at: now }] : [];
      return reply({ owner_id: id, profile: { owner_id: id, theme: 'light', revision: 1 }, accounts, expiries: [], balance_history: [] });
    }
    if (url.pathname === '/functions/v1/delete-account') {
      assert.equal(req.method(), 'POST');
      assert.equal(session?.user.id, owner);
      assert.deepEqual(req.postDataJSON(), { confirm: true });
      deletions.push(bearer);
      if (outcome === 'unconfirmed') return reply({ code: 'delete_unconfirmed' }, 502);
      if (deletions.length === 1) return reply({ code: 'reauth_required' }, 403);
      assert.equal(session, issued[2], 'Final tap must use the fresh same-account JWT');
      serverDeleted = true;
      return reply({ deleted: true });
    }
    return reply({ message: 'Unrecognized synthetic request' }, 404);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const keys = async () => page.evaluate((keys) => Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])),
    [uidWalletKey(owner), uidWalletKey(other), cloudKey, reportingKey, legacyKey]);
  await page.goto(origin);
  await button('Continue with Local Dev Auth').click();
  await page.getByText('Synthetic HDFC only', { exact: true }).waitFor();
  await page.getByRole('tab', { name: 'Profile', exact: true }).click();
  const danger = () => button('Permanently delete LibreMiles account').click();
  await danger();
  await button('Cancel').click();
  await danger();
  await button('Continue').click();
  await page.getByText(email, { exact: true }).last().waitFor();
  await button('Cancel').click();
  assert.equal(deletions.length, 0);
  await danger();
  await button('Continue').click();
  await button('Permanently delete my account').click();
  if (outcome === 'unconfirmed') {
    await page.getByText(/couldn’t confirm whether the account was deleted/i).waitFor();
    assert.equal(deletions.length, 1);
    assert.ok((await keys())[uidWalletKey(owner)]);
    assert.ok((await keys())[cloudKey]);
    assert.equal((await keys())[reportingKey], 'on');
    assert.equal(await page.getByText(/your LibreMiles account was deleted/i).count(), 0);
    console.log('Unconfirmed deletion preserves the original wallet and does not announce success.');
  } else {
    await button('Sign in again').click();
    await page.getByText(/different account/i).waitFor();
    assert.equal(deletions.length, 1);
    await button('Sign in again').click();
    await button('Permanently delete my account').waitFor();
    assert.equal(deletions.length, 1);
    await button('Permanently delete my account').click();
    await page.getByText(/your LibreMiles account was deleted/i).waitFor();
    assert.equal(deletions.length, 2);
    if (outcome === 'cleanup-error') {
      await page.getByText(/this device couldn’t save the retry record/i).waitFor();
      assert.ok((await keys())[uidWalletKey(owner)], 'Synthetic local removal failed');
      await page.evaluate(() => { window.failFixtureCleanup = false; });
      await button('Retry local cleanup').click();
      await page.getByText(/saved wallet data was removed from this device/i).waitFor();
      assert.equal(deletions.length, 2, 'Retry is device-only; it must not POST another deletion');
    }
    const stored = await keys();
    for (const key of [uidWalletKey(owner), cloudKey, reportingKey]) assert.equal(stored[key], null, key);
    assert.ok(stored[uidWalletKey(other)]);
    assert.equal(stored[legacyKey], 'unowned data stays intact');
    await button('Continue with Local Dev Auth').click();
    await page.getByText('Your wallet is empty', { exact: true }).waitFor();
    assert.equal(await page.getByText('Synthetic HDFC only', { exact: true }).count(), 0);
    console.log('Confirmed deletion fences reauthentication, clears only the old owner, and a new UID with the same email sees an empty Wallet.');
  }
} finally {
  await browser.close();
  server.close();
}
