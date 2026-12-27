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
const locatorKey = 'libremiles.wallet.deletion-check.v1:' + owner;
const ticketKey = 'libremiles.delete-check.' + owner;
const cloudKey = 'libremiles.wallet.cloud.v1:' + owner;
const reportingKey = 'libremiles:community-sync:v1:' + owner;
const legacyKey = 'libremiles.wallet.state.v1';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const modes = new Set(['success', 'unconfirmed', 'still-exists', 'cleanup-error', 'lost-response', 'signed-in-retry', 'confirmed-retry', 'local-only', 'local-only-committed', 'journal-failure', 'read-failure']);
const outcome = process.argv[4]?.replace(/^--/, '') ?? 'success';
assert(modes.has(outcome), 'Unknown deletion scenario');
const localOnly = outcome === 'local-only' || outcome === 'local-only-committed';
const noProof = localOnly || ['unconfirmed', 'still-exists'].includes(outcome);
const requireReauth = !noProof && outcome !== 'journal-failure';
const interrupted = outcome === 'lost-response' || outcome === 'signed-in-retry';
const otherCloud = 'libremiles.wallet.cloud.v1:' + other;
const otherReporting = 'libremiles:community-sync:v1:' + other;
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
  await context.addInitScript(({ wallet, originalKey, otherKey, cloudKey, reportingKey, legacyKey, now, other, localId, remote, outcome }) => {
    // Install the injected disk failure on every new document, including a cold start.
    if (outcome === 'read-failure') {
      window.failFixtureRead = true;
      const key = Storage.prototype.key;
      Storage.prototype.key = function (i) {
        if (window.failFixtureRead) throw Error('Synthetic cleanup record listing failure');
        return key.call(this, i);
      };
    }
    const failRemoval = outcome === 'cleanup-error' || outcome === 'confirmed-retry';
    if (failRemoval || outcome === 'journal-failure') {
      window.failFixtureCleanup = true;
      const set = Storage.prototype.setItem;
      const remove = Storage.prototype.removeItem;
      Storage.prototype.setItem = function (key, value) {
        if (window.failFixtureCleanup && (
          (outcome === 'cleanup-error' && key === 'libremiles.wallet.erasure.v1:' + wallet.ownerUserId) ||
          (outcome === 'journal-failure' && key === 'libremiles.delete-check.' + wallet.ownerUserId)
        )) throw Error('Synthetic receipt write failure');
        return set.call(this, key, value);
      };
      Storage.prototype.removeItem = function (key) {
        if (failRemoval && window.failFixtureCleanup && key === originalKey) throw Error('Synthetic wallet removal failure');
        return remove.call(this, key);
      };
    }
    if (localStorage.getItem('deletion-fixture-ready')) return;
    localStorage.setItem('deletion-fixture-ready', '1');
    localStorage.setItem(originalKey, JSON.stringify(wallet));
    localStorage.setItem(otherKey, JSON.stringify({ ...wallet, ownerUserId: other,
      personalAccounts: [{ ...wallet.personalAccounts[0], programName: 'Different owner’s wallet' }] }));
    localStorage.setItem('libremiles.wallet.cloud.v1:' + other, JSON.stringify({ jobs: [], remoteIds: {} }));
    localStorage.setItem('libremiles:community-sync:v1:' + other, 'on');
    localStorage.setItem(legacyKey, 'unowned data stays intact');
    localStorage.setItem(cloudKey, JSON.stringify({ noticeAcceptedAt: now, restoredAt: now, jobs: [], remoteIds: { [localId]: remote } }));
    localStorage.setItem(reportingKey, 'on');
  }, { wallet, originalKey: uidWalletKey(owner), otherKey: uidWalletKey(other), cloudKey, reportingKey, legacyKey, now, other, localId, remote, outcome });

  const issued = [];
  const deletions = [];
  const preparations = [];
  const statusReads = [];
  let serverDeleted = false;
  let statusUnavailable = localOnly || ['unconfirmed', 'signed-in-retry'].includes(outcome);
  let holdStatus = false;
  let releaseStatus;
  const heldStatus = new Promise((resolve) => { releaseStatus = resolve; });
  const tickets = new Set();
  // Hold the response in the transport so closing the page really interrupts
  // the JS process after the mock server commits, not after a cleanup callback.
  let reachCommit, releaseResponse;
  const committed = new Promise((resolve) => { reachCommit = resolve; });
  const heldResponse = new Promise((resolve) => { releaseResponse = resolve; });
  const segment = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  function issueSession(userId) {
    const sessionId = '42000000-0000-4000-8000-' + String(issued.length + 1).padStart(12, '0');
    const user = { id: userId, aud: 'authenticated', role: 'authenticated', email: userId === other ? 'other@example.test' : email,
      identities: [], created_at: now, app_metadata: { provider: 'email' }, user_metadata: { full_name: 'Synthetic QA' } };
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const access_token = segment({ alg: 'HS256', typ: 'JWT' }) + '.' +
      segment({ sub: userId, role: 'authenticated', session_id: sessionId, exp: expires }) + '.fixture-only';
    const data = { access_token, refresh_token: 'fixture-' + sessionId, expires_in: 3600, expires_at: expires, token_type: 'bearer', user };
    issued.push(data);
    return data;
  }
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
      const userId = serverDeleted ? newOwnerSameEmail : !localOnly && issued.length === 1 ? other : owner;
      return reply(issueSession(userId));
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
      const data = req.postDataJSON();
      assert.equal(req.headers().apikey, 'sb_publishable_local_fixture_only');
      if ('status' in data) {
        assert.deepEqual(Object.keys(data), ['status']);
        assert.ok(tickets.has(data.status), 'Status request must use a previously issued receipt');
        assert.equal(bearer, undefined, 'Read-only recovery must work without a surviving user session');
        statusReads.push(data.status);
        if (holdStatus) await heldStatus;
        return statusUnavailable ? reply({ code: 'unavailable' }, 503) : reply({ deleted: serverDeleted });
      }
      assert.equal(session?.user.id, owner);
      if (data.prepare === true) {
        assert.deepEqual(data, { prepare: true });
        preparations.push(bearer);
        if (requireReauth && preparations.length === 1) return reply({ code: 'reauth_required' }, 403);
        if (requireReauth) assert.equal(session, issued[2], 'Preparing must use a fresh same-owner grant');
        const ticket = 'v1.' + owner + '.' + Math.floor(Date.now() / 1000) + '.' + 'A'.repeat(43);
        tickets.add(ticket);
        return reply({ ticket });
      }
      assert.deepEqual(data, { confirm: true });
      assert.ok(tickets.size, 'Deletion must not be sent before a recovery ticket is issued');
      deletions.push(bearer);
      if (noProof) {
        // The destructive confirmation reached the backend, but the client
        // can't distinguish an actual commit from a failure yet.
        if (outcome === 'local-only-committed') {
          serverDeleted = true;
          return route.abort('failed');
        }
        return reply({ code: 'delete_unconfirmed' }, 502);
      }
      assert.equal(session, issued[2], 'Final tap must use the fresh same-account JWT');
      serverDeleted = true;
      if (interrupted) {
        reachCommit();
        await heldResponse;
        // The browser page was terminated; discard its HTTP response.
        return route.abort().catch(() => {});
      }
      return reply({ deleted: true });
    }
    return reply({ message: 'Unrecognized synthetic request' }, 404);
  });
  let page = await context.newPage();
  page.setDefaultTimeout(9000);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const keys = async () => page.evaluate((keys) => Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])),
    [uidWalletKey(owner), uidWalletKey(other), cloudKey, reportingKey, otherCloud, otherReporting, legacyKey]);
  await page.goto(origin);
  if (outcome === 'read-failure') {
    await button('Retry reading this device').waitFor();
    assert.ok(await button('Continue with Local Dev Auth').isDisabled(), 'Unreadable deletion records must block sign-in');
    assert.ok(await button('Continue with Google').isDisabled(), 'Google sign-in must be presented as disabled');
    await button('Explore as guest').click();
    await page.getByText('Guest preview · Read-only', { exact: true }).waitFor();
    assert.equal(await page.getByText('Synthetic HDFC only', { exact: true }).count(), 0, 'Guest mode must show demo data only');
    await page.getByRole('tab', { name: 'Profile', exact: true }).click();
    await button('Back to sign-in screen').click();
    await button('Retry reading this device').waitFor();
    assert.equal(issued.length, 0);
    assert.equal(deletions.length, 0);
    assert.ok((await keys())[uidWalletKey(owner)]);
    await page.evaluate(() => { window.failFixtureRead = false; });
    await button('Retry reading this device').click();
    await button('Retry reading this device').waitFor({ state: 'hidden' });
  }
  await button('Continue with Local Dev Auth').click();
  await page.getByText('Synthetic HDFC only', { exact: true }).waitFor();
  const authKey = await page.evaluate((token) => Object.keys(localStorage).find((key) => {
    try { return JSON.parse(localStorage.getItem(key))?.access_token === token; } catch { return false; }
  }), issued[0].access_token);
  assert.ok(authKey, 'Fixture could not locate the original SDK session');
  async function restartWithOtherOwner(timeout = 9000) {
    await page.close();
    releaseResponse(); // No-op if the original request already completed.
    const restored = issueSession(other);
    await context.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: authKey, session: restored });
    page = await context.newPage();
    page.setDefaultTimeout(9000);
    await page.goto(origin);
    await page.getByText('Different owner’s wallet', { exact: true }).waitFor({ timeout });
  }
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
  if (outcome === 'journal-failure') {
    await page.getByText(/Deletion couldn’t be confirmed right now/i).waitFor();
    assert.equal(preparations.length, 1);
    assert.equal(deletions.length, 0, 'Do not transmit a destructive request without a durable receipt');
    assert.equal(statusReads.length, 0);
    assert.ok((await keys())[uidWalletKey(owner)]);
    assert.ok((await keys())[cloudKey]);
    assert.equal((await keys())[reportingKey], 'on');
    console.log('Failed durable receipt write prevents the destructive request entirely and leaves the wallet intact.');
  } else if (noProof) {
    await page.getByText(/couldn’t confirm whether the account was deleted/i).waitFor();
    assert.equal(deletions.length, 1);
    assert.ok((await keys())[uidWalletKey(owner)]);
    assert.ok((await keys())[cloudKey]);
    assert.equal((await keys())[reportingKey], 'on');
    assert.equal(await page.getByText(/your LibreMiles account was deleted/i).count(), 0);
    assert.ok(statusReads.length > 0, 'Ambiguous response must trigger a read-only status check');
    if (localOnly) {
      assert.equal(await button('Remove this wallet from this device only').count(), 0);
      await button('Cancel').click();
      await button('Sign out').click();
      await button('Remove this wallet from this device only').click();
      assert.ok((await keys())[uidWalletKey(owner)], 'The first disclosure must not erase data');
      await button('Cancel').click();
      assert.ok((await keys())[uidWalletKey(owner)], 'Cancelling must preserve data');
      await button('Remove this wallet from this device only').click();
      await button('Confirm removal from this device only').click();
      await page.getByText(/Cloud account deletion is still unconfirmed/i).waitFor();
      assert.equal(deletions.length, 1, 'Local-only consent must not retry the server deletion');
      assert.equal(serverDeleted, outcome === 'local-only-committed');
      const saved = await keys();
      for (const key of [uidWalletKey(owner), cloudKey, reportingKey]) assert.equal(saved[key], null, key);
      for (const key of [uidWalletKey(other), otherCloud, otherReporting, legacyKey]) assert.ok(saved[key], key);
      const proof = () => page.evaluate(([locator, ticket]) => ({
        removed: JSON.parse(localStorage.getItem(locator) ?? '{}').localWalletRemoved,
        ticket: localStorage.getItem(ticket),
      }), [locatorKey, ticketKey]);
      assert.deepEqual(await proof(), { removed: true, ticket: [...tickets][0] });
      assert.equal(await button('Remove this wallet from this device only').count(), 0);
      if (outcome === 'local-only-committed') {
        holdStatus = true;
        // The new owner reaches Wallet while the historical network read
        // remains unresolved; original capability and sign-in are distinct.
        await restartWithOtherOwner(4000);
        assert.deepEqual(await proof(), { removed: true, ticket: [...tickets][0] });
        releaseStatus();
        holdStatus = false;
        await page.getByRole('tab', { name: 'Profile', exact: true }).click();
        await button('Check deletion status').waitFor();
        statusUnavailable = false;
        await button('Check deletion status').click();
        await page.getByText(/account from the deletion request was deleted/i).waitFor();
        assert.deepEqual(await proof(), { removed: undefined, ticket: null });
        assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).user.id, authKey), other);
        for (const key of [uidWalletKey(other), otherCloud, otherReporting, legacyKey]) assert.ok((await keys())[key], key);
      } else {
        await page.reload();
        await page.getByText(/Cloud account deletion is still unconfirmed/i).waitFor();
        await button('Check deletion status').waitFor();
        statusUnavailable = false;
        await button('Check deletion status').click();
        await page.getByText(/cloud account still existed/i).waitFor();
        assert.deepEqual(await proof(), { removed: true, ticket: [...tickets][0] });
        await button('Continue with Local Dev Auth').click();
        await page.getByText('Synthetic HDFC only', { exact: true }).waitFor();
        assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).user.id, authKey), owner);
      }
      assert.equal(deletions.length, 1, 'All recovery after device-only removal must stay read-only');
      console.log(outcome + ': device-only removal confirmation survived restart, isolated owner data, and retained only the original read-only status proof until resolution.');
    } else {
      console.log(outcome + ': unconfirmed deletion preserves the original wallet and does not announce success.');
    }
  } else {
    await button('Sign in again').click();
    await page.getByText(/different account/i).waitFor();
    assert.equal(deletions.length, 0);
    await button('Sign in again').click();
    await button('Permanently delete my account').waitFor();
    assert.equal(deletions.length, 0);
    await button('Permanently delete my account').click();
    if (interrupted) {
      let limit;
      try {
        await Promise.race([committed, new Promise((_, fail) => {
          limit = setTimeout(() => fail(new Error('The confirmed deletion request never reached the fixture')), 9000);
        })]);
      } finally { clearTimeout(limit); }
      // Simulate a cold start under a different *already signed-in* user. Change only
      // the SDK session in fixture setup: the receipts and wallets come from the app.
      assert.ok((await keys())[uidWalletKey(owner)], 'Local cleanup must not precede confirmation');
      await restartWithOtherOwner();
      if (outcome === 'signed-in-retry') {
        await page.getByRole('tab', { name: 'Profile', exact: true }).click();
        await button('Check deletion status').waitFor();
        assert.ok((await keys())[uidWalletKey(owner)], 'Uncertain status must retain the old wallet');
        statusUnavailable = false;
        await button('Check deletion status').click();
      }
      await page.waitForFunction((key) => localStorage.getItem(key) === null, uidWalletKey(owner), { timeout: 10000 });
      assert.ok(statusReads.length > 0, 'Cold start must reconcile with the server');
      assert.equal(deletions.length, 1, 'Restoring a receipt may never re-submit deletion');
      assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).user.id, authKey), other);
    } else {
      await page.getByText(/your LibreMiles account was deleted/i).waitFor();
      assert.equal(deletions.length, 1);
    }
    if (outcome === 'cleanup-error' || outcome === 'confirmed-retry') {
      if (outcome === 'confirmed-retry') {
        await button('Retry local cleanup').waitFor();
        assert.ok(await page.evaluate((key) => localStorage.getItem(key), 'libremiles.wallet.erasure.v1:' + owner));
        await restartWithOtherOwner();
        await page.getByRole('tab', { name: 'Profile', exact: true }).click();
      }
      await button('Retry local cleanup').waitFor();
      assert.ok((await keys())[uidWalletKey(owner)], 'Synthetic local removal failed');
      await page.evaluate(() => { window.failFixtureCleanup = false; });
      await button('Retry local cleanup').click();
      await page.getByText(/saved wallet data was removed from this device/i).waitFor();
      assert.equal(deletions.length, 1, 'Retry is device-only; it must not POST another deletion');
    }
    const stored = await keys();
    for (const key of [uidWalletKey(owner), cloudKey, reportingKey]) assert.equal(stored[key], null, key);
    assert.ok(stored[uidWalletKey(other)]);
    assert.equal(stored[legacyKey], 'unowned data stays intact');
    assert.ok(stored[otherCloud], 'Different owner’s cloud metadata is retained');
    assert.equal(stored[otherReporting], 'on');
    if (outcome === 'confirmed-retry') {
      assert.equal(statusReads.length, 0, 'A confirmed receipt needs only local cleanup');
      assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).user.id, authKey), other);
      console.log('Confirmed erasure survived restart and was retried from a different signed-in Profile; no server checks/deletes or sign-out.');
    } else if (interrupted) {
      console.log(outcome + ': a dropped deletion response and cold start under a different signed-in UID reconciled and purged only the old UID, without a second deletion.');
    } else {
      await button('Continue with Local Dev Auth').click();
      await page.getByText('Your wallet is empty', { exact: true }).waitFor();
      assert.equal(await page.getByText('Synthetic HDFC only', { exact: true }).count(), 0);
      console.log('Confirmed deletion fences reauthentication, clears only the old owner, and a new UID with the same email sees an empty Wallet.');
    }
  }
} finally {
  await browser.close();
  server.close();
}
