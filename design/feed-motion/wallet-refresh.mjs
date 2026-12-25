import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const [stage, exportDir, output] = process.argv.slice(2);
assert(['before', 'after'].includes(stage) && exportDir && output,
  'Usage: node wallet-refresh.mjs before|after EXPO_WEB_EXPORT OUTPUT_DIR');
const { chromium } = await (process.env.LIBREMILES_PLAYWRIGHT_PATH
  ? import(pathToFileURL(process.env.LIBREMILES_PLAYWRIGHT_PATH))
  : import('playwright'));
const folder = resolve(exportDir);
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = resolve(folder, '.' + (path === '/' ? '/index.html' : path));
    assert(file.startsWith(folder + sep));
    const types = { '.js': 'application/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.ttf': 'font/ttf' };
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;
const ownerId = '10000000-0000-4000-8000-000000000001';
const fixtureAccounts = [
  { id: 'qa-hdfc', remoteId: '30000000-0000-4000-8000-000000000002', programName: 'HDFC Infinia', providerId: 'hdfc', balance: 45750 },
  { id: 'qa-axis', remoteId: '30000000-0000-4000-8000-000000000001', programName: 'Axis EDGE', providerId: 'axis', balance: 27500 },
];
const storedAt = '2026-12-01T09:00:00Z';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  await mkdir(output, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 402, height: 874 }, deviceScaleFactor: 1, locale: 'en-IN', timezoneId: 'Asia/Kolkata',
    colorScheme: 'light', reducedMotion: 'reduce',
  });
  await context.addInitScript(({ ownerId, fixtureAccounts, storedAt }) => {
    if (window.localStorage.getItem('wallet-refresh-qa')) return;
    window.localStorage.setItem('wallet-refresh-qa', '1');
    window.localStorage.setItem('libremiles.wallet.user.v1:' + ownerId, JSON.stringify({
      version: 2,
      ownerUserId: ownerId,
      hasCompletedOnboarding: true,
      settings: { theme: 'light', expiryReminders: true, syncIssues: true, monthlySummary: false },
      savedFeedIds: [],
      personalAccounts: fixtureAccounts.map(({ remoteId, ...account }) => ({
        ...account, category: 'card', unit: 'Points', source: 'manual', syncStatus: 'manual',
        statusText: 'Manual · Synced', expiryDate: null, expiryConfirmed: false, updatedAt: storedAt,
      })),
    }));
    window.localStorage.setItem('libremiles.wallet.cloud.v1:' + ownerId, JSON.stringify({
      noticeAcceptedAt: storedAt, restoredAt: storedAt, lastSyncedAt: storedAt, jobs: [],
      remoteIds: Object.fromEntries(fixtureAccounts.map((a) => [a.id, a.remoteId])),
    }));
  }, { ownerId, fixtureAccounts, storedAt });
  const user = {
    id: ownerId, aud: 'authenticated', role: 'authenticated', email: 'wallet-qa@example.invalid',
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { full_name: 'Synthetic QA' },
    identities: [], created_at: storedAt, updated_at: storedAt,
  };
  const segment = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = segment({ alg: 'HS256', typ: 'JWT' }) + '.' +
    segment({ sub: ownerId, role: 'authenticated', exp }) + '.' + segment('test-only');
  const restores = [];
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === origin) return route.continue();
    if (u.origin !== 'http://127.0.0.1:55721') return route.abort();
    const respond = (json, status = 200) => route.fulfill({
      status, json, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
    });
    if (route.request().method() === 'OPTIONS') return respond({});
    if (u.pathname === '/auth/v1/token') return respond({
      access_token: token, refresh_token: 'test-only', token_type: 'bearer', expires_in: 3600, expires_at: exp, user,
    });
    if (u.pathname === '/auth/v1/user') return respond(user);
    if (u.pathname === '/rest/v1/rpc/wallet_restore') {
      assert.equal(route.request().postDataJSON()?.p_owner_id, ownerId);
      const [data, status] = await new Promise((returnFixture) => restores.push(returnFixture));
      return respond(data, status);
    }
    if (u.pathname === '/rest/v1/rpc/feed_is_editor_v1') return respond(false);
    return respond({ message: 'Unrecognized synthetic request' }, 404);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Give both exports the same UI clock. No transport requests reach anything but the fixture.
  await page.clock.setFixedTime(new Date('2026-12-25T06:30:00Z'));
  await page.goto(origin);
  await page.getByRole('button', { name: 'Continue with Local Dev Auth' }).click();
  const hdfc = (balance) => page.getByRole('button', { name: new RegExp('^HDFC Infinia,.*' + balance + ' Points') });
  const axis = (balance) => page.getByRole('button', { name: new RegExp('^Axis EDGE,.*[, ]' + balance + ' Points') });
  const top = (row) => row.evaluate((node) => node.getBoundingClientRect().top);
  const order = async (a, b) => (await top(a)) < (await top(b));
  const screenshot = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(output, stage + '-wallet-' + name + '.png') });
  };
  const waitForRestore = async (n) => {
    for (let attempt = 0; restores.length < n && attempt < 80; attempt++) await new Promise((done) => setTimeout(done, 50));
    assert.equal(restores.length, n, 'Expected a pending restore request');
    return restores[n - 1];
  };
  const firstRestore = await waitForRestore(1);
  await hdfc('45,750').waitFor();
  assert.equal(await order(hdfc('45,750'), axis('27,500')), true);
  const originalTop = await top(hdfc('45,750'));
  await screenshot('in-flight');
  firstRestore([{ message: 'Synthetic offline failure', code: 'TEST_OFFLINE' }, 503]);

  await page.waitForFunction((id) => JSON.parse(localStorage.getItem(
    'libremiles.wallet.cloud.v1:' + id,
  ) ?? '{}').lastErrorCode === 'TEST_OFFLINE', ownerId);
  assert.equal(await order(hdfc('45,750'), axis('27,500')), true);
  // Drive the same AppState path as returning to the foreground; there is
  // deliberately no new sync button or screen as part of this polish.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const secondRestore = await waitForRestore(2);
  await hdfc('45,750').waitFor();
  assert.equal(await order(hdfc('45,750'), axis('27,500')), true);
  assert.equal(await top(hdfc('45,750')), originalTop);
  secondRestore([{
    owner_id: ownerId,
    profile: { owner_id: ownerId, theme: 'light', revision: 1 },
    // The server orders by UUID, not the saved order displayed on this device.
    accounts: [...fixtureAccounts].reverse().map((account) => ({
      id: account.remoteId, owner_id: ownerId, account_name: account.programName, provider: account.providerId,
      category: 'card', unit: 'Points', source: 'manual', balance: account.providerId === 'axis' ? 0 : account.balance,
      revision: 2, updated_at: storedAt,
    })),
    expiries: [], balance_history: [],
  }, 200]);
  await axis('0').waitFor();
  const hdfcFirst = await order(hdfc('45,750'), axis('0'));
  assert.equal(hdfcFirst, stage === 'after', 'The fixed refresh must retain the saved row positions');
  if (stage === 'after') assert.equal(await top(hdfc('45,750')), originalTop);
  await screenshot('settled');
  assert.deepEqual(errors, []);
  console.log(stage, 'pending/retry kept the same last known balances and first row; confirmed zero accepted; HDFC still first:', hdfcFirst);
} finally {
  await browser.close();
  server.close();
}
