import { readFile, mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
// Test only. Supply an Expo web bundle built with the documented loopback test configuration.
const [exportDir, playwrightModule, pgliteModule] = process.argv.slice(2);
if (!exportDir || !playwrightModule || !pgliteModule)
  throw new Error(
    'Usage: node scripts/test-feed-publish-web.mjs EXPORT_DIR PLAYWRIGHT_INDEX_MJS PGLITE_DIST_INDEX_JS',
  );
const { chromium } = await import(pathToFileURL(resolve(playwrightModule)));
const { PGlite } = await import(pathToFileURL(resolve(pgliteModule)));
const base = resolve(exportDir);
const appRoot = fileURLToPath(new URL('../../../', import.meta.url));
const evidence = await mkdtemp(join(tmpdir(), 'libremiles-feed-ui-'));
console.log('Synthetic screenshots:', evidence);
const db = new PGlite();
await db.exec(
  `create role anon nologin; create role authenticated nologin;create role service_role nologin bypassrls;create schema auth; create table auth.users(id uuid primary key);`,
);
await db.exec(await readFile(appRoot + '/supabase/migrations/20261222215742_feed_baseline.sql', 'utf8'));
const worker = '10000000-0000-0000-0000-000000000004';
await db.query('insert into auth.users values ($1)', [worker]);
await db.query('insert into libremiles_feed.reporters(user_id) values ($1)', [worker]);
const ids = [
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002',
  '10000000-0000-0000-0000-000000000003',
];
for (const id of ids) await db.query('insert into auth.users values ($1)', [id]);
await db.query('insert into libremiles_feed.editors(user_id) values ($1)', [ids[0]]);
const staticServer = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  try {
    const data = await readFile(base + (path === '/' ? '/index.html' : path));
    res.writeHead(200, {
      'Content-Type':
        {
          '.html': 'text/html',
          '.js': 'application/javascript',
          '.png': 'image/png',
          '.ttf': 'font/ttf',
        }[extname(path)] ?? (path === '/' ? 'text/html' : 'application/octet-stream'),
    });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => staticServer.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + staticServer.address().port;
const browser = await chromium.launch({
  channel: process.env.FEED_TEST_CHROME_CHANNEL || 'chrome',
  headless: true,
});
const contexts = [];
const rpcLog = [];
const testAvatarUrl = 'https://avatar.example.invalid/test-reader.svg';
const testAvatarSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="#96ddd1"/><circle cx="32" cy="25" r="16" fill="#b87956"/><path d="M16 23c0-10 7-16 16-16s16 6 16 16c-6-8-17-11-26-6z" fill="#273f50"/><path d="M5 64c1-19 12-26 27-26s26 7 27 26z" fill="#26495d"/><circle cx="26" cy="25" r="1.7" fill="#273f50"/><circle cx="38" cy="25" r="1.7" fill="#273f50"/><path d="M28 32q4 4 8 0" fill="none" stroke="#713d32" stroke-width="1.6" stroke-linecap="round"/></svg>';
let chain = Promise.resolve();
async function open(who, program) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
  });
  contexts.push(context);
  const pg = await context.newPage();
  pg.setDefaultTimeout(5500);
  pg.on('pageerror', (e) => console.log('PAGE ERROR:', e.message));
  const user = {
    id: ids[who],
    aud: 'authenticated',
    role: 'authenticated',
    email: 'local-' + who + '@example.invalid',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { full_name: 'Local test user', ...(who === 0 ? { avatar_url: testAvatarUrl } : {}) },
    identities: [],
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
  };
  const segment = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token =
    segment({ alg: 'HS256', typ: 'JWT' }) +
    '.' +
    segment({ sub: user.id, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 }) +
    '.' +
    segment('local-transport-only');
  await context.route('**/*', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.origin === url) return route.continue();
    if (u.href === testAvatarUrl) return route.fulfill({
      status: 200, contentType: 'image/svg+xml', body: testAvatarSvg,
    });
    if (u.hostname !== '127.0.0.1' || u.port !== '55721') return route.abort();
    const resp = (data, status = 200) =>
      route.fulfill({
        status,
        json: data,
        headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
      });
    if (req.method() === 'OPTIONS') return resp({});
    if (u.pathname === '/auth/v1/token')
      return resp({
        access_token: token,
        refresh_token: 'local-only-' + who,
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user,
      });
    if (u.pathname === '/auth/v1/user') return resp(user);
    const name = u.pathname.split('/').pop();
    if (!u.pathname.startsWith('/rest/v1/rpc/feed_')) return resp({ message: 'not a feed mock' }, 404);
    const a = req.postDataJSON() ?? {};
    const auth = req.headers().authorization;
    if (name === 'feed_list_published_v1') {
      assert.equal(auth, undefined);
      assert.deepEqual(a, { p_locale: 'en-IN', p_limit: 50 });
    } else assert.equal(auth, 'Bearer ' + token);
    const deadlineParams = ['p_deadline_kind', 'p_deadline_on', 'p_deadline_at', 'p_deadline_zone'];
    const params = {
      feed_list_published_v1: ['p_locale', 'p_limit'],
      feed_is_editor_v1: [],
      feed_list_drafts_v1: ['p_limit'],
      feed_list_editor_published_v1: ['p_limit', 'p_offset'],
      feed_create_draft_v1: [
        'p_story_key',
        'p_topic',
        'p_provider_ids',
        'p_title',
        'p_summary',
        'p_source_name',
        'p_source_url',
        'p_details',
        'p_tags',
        'p_image_id',
        'p_locale',
        ...deadlineParams,
      ],
      feed_revise_draft_v1: [
        'p_id', 'p_expected_revision', 'p_topic', 'p_provider_ids', 'p_title',
        'p_summary', 'p_source_name', 'p_source_url', 'p_details', 'p_tags', 'p_image_id',
        ...deadlineParams,
      ],
      feed_correct_published_v1: [
        'p_id', 'p_expected_revision', 'p_topic', 'p_provider_ids', 'p_title',
        'p_summary', 'p_source_name', 'p_source_url', 'p_details', 'p_tags', 'p_image_id',
        ...deadlineParams,
      ],
      feed_approve_draft_v1: ['p_id', 'p_expected_revision'],
      feed_reject_draft_v1: ['p_id', 'p_expected_revision', 'p_reason'],
    }[name];
    if (!params) return resp({}, 404);
    const work = chain.then(async () => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claims', $1, false)", [
        JSON.stringify(auth ? { sub: user.id } : {}),
      ]);
      await db.exec('set role ' + (auth ? 'authenticated' : 'anon'));
      try {
        const r = await db.query(
          'select * from public.' +
            name +
            '(' +
            params.map((p, i) => p + ' => $' + (i + 1)).join(',') +
            ')',
          params.map((p) => a[p]),
        );
        rpcLog.push([who, name, r.rows.length]);
        return resp(name === 'feed_is_editor_v1' ? r.rows[0].feed_is_editor_v1 : r.rows);
      } catch (e) {
        console.log('SQL', name, e.code, e.message);
        return resp({ code: e.code, message: e.message }, 400);
      }
    });
    chain = work.catch(() => {});
    return work;
  });
  await pg.addInitScript(
    ({ id, program }) => {
      if (program)
        localStorage.setItem(
          'libremiles.wallet.user.v1:' + id,
          JSON.stringify({
            version: 2,
            ownerUserId: id,
            hasCompletedOnboarding: true,
            personalAccounts: [
              {
                id: 'synthetic-wallet-row',
                programName: program,
                providerId: program,
                category: 'airline',
                balance: 10,
                unit: 'points',
                expiryDate: null,
                expiryConfirmed: false,
                source: 'manual',
                syncStatus: 'manual',
                statusText: 'Manual',
                updatedAt: '2026-12-01T00:00:00Z',
              },
            ],
            settings: { theme: 'light', expiryReminders: true, syncIssues: true, monthlySummary: false },
            savedFeedIds: [],
          }),
        );
    },
    { id: user.id, program },
  );
  await pg.goto(url);
  return pg;
}
const tab = (p, n) => p.getByRole('tab', { name: n, exact: true }).click();
const btn = (p, n) => p.getByRole('button', { name: n, exact: true }).click();
let last;
try {
  const p = (last = await open(0));
  await btn(p, 'Continue with Local Dev Auth');
  const profileTab = p.getByRole('tab', { name: 'Profile', exact: true });
  await profileTab.locator(`img[src="${testAvatarUrl}"]`).waitFor({ state: 'attached' });
  await p.waitForFunction((src) => {
    const img = document.querySelector(`[role="tab"][aria-label="Profile"] img[src="${src}"]`);
    return img?.complete && img.naturalWidth > 0;
  }, testAvatarUrl);
  await p.screenshot({ path: evidence + '/signed-in-avatar.jpg' });
  await tab(p, 'Profile');
  await p.getByRole('radio', { name: 'Dark', exact: true }).click();
  await p.getByText('Feed editor', { exact: true }).click();
  const set = (n, t) => p.getByRole('textbox', { name: n, exact: true }).fill(t);
  await p.getByRole('button', { name: 'Refresh queue', exact: true }).waitFor();
  assert.equal(await p.getByRole('button', { name: 'Source inbox', exact: true }).count(), 0);
  assert.equal(await p.getByRole('button', { name: 'New source-linked draft', exact: true }).count(), 0);
  const editorBar = p.getByRole('tablist', { name: 'Feed editor navigation' });
  const editorTab = (name) => editorBar.getByRole('tab', { name, exact: true });
  assert.deepEqual(await editorBar.getByRole('tab').allTextContents(), ['Queue', 'New draft', 'Published']);
  assert.equal(await editorTab('Queue').getAttribute('aria-selected'), 'true');
  for (const width of [390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    const dock = await editorBar.boundingBox();
    assert.ok(dock && dock.y + dock.height <= 844 && dock.y >= 720, 'Editor navigation must stay at the bottom');
    for (const name of ['Queue', 'New draft', 'Published']) {
      const item = await editorTab(name).boundingBox();
      assert.ok(item && item.width >= 44 && item.height >= 44, 'Editor tabs need tappable targets');
    }
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await editorTab('New draft').click();
  await set('Headline', 'Unsaved draft kept when switching tabs');
  await editorTab('Published').click();
  await p.getByText('No stories have been published yet.', { exact: true }).waitFor();
  assert.equal(await editorTab('Published').getAttribute('aria-selected'), 'true');
  await editorTab('New draft').click();
  assert.equal(await p.getByRole('textbox', { name: 'Headline', exact: true }).inputValue(), 'Unsaved draft kept when switching tabs');
  await editorTab('Queue').click();

  await chain;
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: worker })]);
  await db.exec('set role authenticated');
  await db.query("select * from public.feed_submit_reporter_draft_v1('synthetic-worker-brief', " +
    "'transfers', array['air-india'], 'Synthetic worker brief', 'Synthetic worker summary', " +
    "'Synthetic official publisher', 'https://partner.example.com/official-terms')");
  await btn(p, 'Refresh queue');
  await p.getByText('Synthetic worker brief', { exact: true }).waitFor();
  await p.getByText('PRIVATE DRAFT · TRANSFERS', { exact: true }).waitFor();
  await p.screenshot({ path: evidence + '/editor-feed-lead-dark.jpg' });
  await btn(p, 'Raise editor story sheet');
  assert.equal(await p.getByText('PRIVATE DRAFT · TRANSFERS', { exact: true }).count(), 0);
  assert.equal(await p.getByText('Synthetic worker brief', { exact: true }).count(), 1);
  const editorSearch = p.getByRole('textbox', { name: 'Search editor stories' });
  await editorSearch.fill('no matching story');
  await p.getByText('No stories match your search or filter.', { exact: true }).waitFor();
  await btn(p, 'Clear editor search');
  await btn(p, 'Filter editor stories');
  await btn(p, 'Hotels');
  await p.getByText('No stories match your search or filter.', { exact: true }).waitFor();
  await btn(p, 'Transfers');
  await p.getByText('Synthetic worker brief', { exact: true }).waitFor();
  await p.screenshot({ path: evidence + '/editor-feed-search-dark.jpg' });
  await btn(p, 'All');
  await btn(p, 'Filter editor stories');
  await btn(p, 'Lower editor story sheet');
  await p.getByText('PRIVATE DRAFT · TRANSFERS', { exact: true }).waitFor();
  await p.getByText('Synthetic worker brief', { exact: true }).click();
  await p.getByText('https://partner.example.com/official-terms', { exact: true }).waitFor();
  await p.screenshot({ path: evidence + '/editor-reporter-draft.jpg' });
  await btn(p, 'Reject draft');
  assert.equal(await p.getByRole('button', { name: 'Confirm rejection' }).isDisabled(), true);
  await set('Rejection reason (private)', 'Official terms do not support the brief.');
  await btn(p, 'Confirm rejection');
  await p.getByText('Draft rejected', { exact: true }).waitFor();
  await btn(p, 'Back to review queue');
  await p.getByText('The queue is clear.', { exact: true }).waitFor();
  await editorTab('New draft').click();
  await set('Official source name', 'Synthetic partner');
  await set('Official HTTPS source link', 'https://example.com/local-pilot');
  await set('Headline', 'Synthetic miles brief');
  await set('Brief', 'Synthetic editorial test only. This is not a real partner offer.');
  await set('Article details (optional)', 'Additional test detail.');
  await btn(p, 'Air India Maharaja Club');
  await btn(p, 'Save private draft');
  await p.getByText('Draft · Revision 1', { exact: true }).waitFor();
  assert.equal(
    await p.getByRole('button', { name: 'Approve and publish revision 1' }).isDisabled(),
    true,
  );
  await btn(p, 'Open reader preview');
  await p.getByText('PRIVATE PREVIEW', { exact: true }).waitFor();
  await p.screenshot({ path: evidence + '/editor-preview.jpg' });
  await p.getByText('Review', { exact: true }).click();
  await p.getByRole('checkbox').click();
  await btn(p, 'Edit draft');
  await set('Brief', 'Edited brief. This is still private until approved.');
  await btn(p, 'Save new private revision');
  await p.getByText('Draft · Revision 2', { exact: true }).waitFor();
  assert.equal(await p.getByRole('button', { name: 'Approve and publish revision 2' }).isDisabled(), true);
  await btn(p, 'Open reader preview');
  await p.getByText('Edited brief. This is still private until approved.', { exact: true }).waitFor();
  await p.getByText('Review', { exact: true }).click();
  await p.getByRole('checkbox').click();
  const r = (last = await open(1, 'air-india'));
  await btn(r, 'Continue with Local Dev Auth');
  await tab(r, 'Feed');
  await r.getByText('No stories have been published yet.').waitFor();
  await tab(r, 'Profile');
  await r.getByText('Appearance', { exact: true }).waitFor();
  assert.equal(await r.getByText('Feed editor', { exact: true }).count(), 0);
  assert.equal(await r.getByRole('tablist', { name: 'Feed editor navigation' }).count(), 0);
  last = p;
  await btn(p, 'Approve and publish revision 2');
  await p.getByText('Story published', { exact: true }).waitFor();
  await p.screenshot({ path: evidence + '/published.jpg' });
  last = r;
  await tab(r, 'Feed');
  await r.getByText('Synthetic miles brief', { exact: true }).waitFor();
  await tab(r, 'For You');
  await r.getByText('Synthetic miles brief', { exact: true }).waitFor();
  await r.screenshot({ path: evidence + '/reader-match.jpg' });
  await r.getByRole('textbox', { name: /Search feed by/ }).fill('nothingmatches');
  await r.getByText('No stories match.', { exact: false }).waitFor();
  await btn(r, 'Clear filters');
  await btn(r, 'Filter feed');
  await btn(r, 'Hotels');
  await r.getByText('No stories match.', { exact: false }).waitFor();
  await btn(r, 'Clear filters');
  const r2 = (last = await open(2, 'indigo'));
  await btn(r2, 'Continue with Local Dev Auth');
  await tab(r2, 'Feed');
  await r2.getByText('Synthetic miles brief', { exact: true }).waitFor();
  await tab(r2, 'For You');
  await r2.getByText('No published stories match your wallet programs yet.').waitFor();
  await r2.screenshot({ path: evidence + '/reader-no-match.jpg' });
  const g = (last = await open(2));
  await btn(g, 'Explore as guest');
  await tab(g, 'Feed');
  await g.getByText('Guest demo · Sample stories', { exact: true }).waitFor();
  const guestForYou = g.getByRole('tab', { name: 'For You', exact: true });
  await guestForYou.waitFor({ state: 'visible' });
  const guestProfile = g.getByRole('tab', { name: 'Profile', exact: true });
  assert.equal(await guestProfile.locator('img').count(), 0, 'guest tab must not display a user photo');
  for (const width of [390, 320]) {
    await g.setViewportSize({ width, height: 844 });
    const title = await g.getByText('Feed', { exact: true }).first().boundingBox();
    const search = await g.getByRole('button', { name: 'Search feed', exact: true }).boundingBox();
    const debug = g.getByRole('button', { name: 'Debug diagnostics' });
    const firstRight = await debug.count() ? await debug.boundingBox() : search;
    assert.ok(title && firstRight && title.width > 20 && title.x + title.width <= firstRight.x,
      `header title must not collide with actions at ${width}px`);
  }
  await g.setViewportSize({ width: 390, height: 844 });
  await btn(g, 'Read public feed');
  await g.getByText('Synthetic miles brief', { exact: true }).waitFor();
  assert.equal(await guestForYou.count(), 0, 'guest public feed must only show Latest');
  await btn(g, 'Return to guest demo');
  await guestForYou.waitFor({ state: 'visible' });
  last = p;
  await btn(p, 'Back to review queue');
  await editorTab('Published').click();
  await p.getByText('Synthetic miles brief', { exact: true }).click();
  await set('Headline', 'Corrected public headline');
  await btn(p, 'Review correction');
  assert.equal(await p.getByRole('button', { name: 'Publish correction', exact: true }).isDisabled(), true);
  await btn(p, 'Open reader preview');
  await p.getByText('Corrected public headline', { exact: true }).waitFor();
  await p.screenshot({ path: evidence + '/editor-correction-preview.jpg' });
  await p.getByText('Review', { exact: true }).click();
  await p.getByRole('checkbox').click();
  await tab(r, 'Profile');
  await tab(r, 'Feed');
  await r.getByText('Synthetic miles brief', { exact: true }).waitFor();
  assert.equal(await r.getByText('Corrected public headline', { exact: true }).count(), 0);
  await btn(p, 'Publish correction');
  await p.getByText('Correction published', { exact: true }).waitFor();
  await tab(r, 'Profile');
  await tab(r, 'Feed');
  last = r;
  await r.getByText('Corrected public headline', { exact: true }).waitFor();
  assert.equal(await r.getByText('Synthetic miles brief', { exact: true }).count(), 0);
  console.log(
    'PASS: Editor featured story, sheet, search and inline filters; Editor bottom navigation, tab state, draft preservation, compact layout and access; direct Reporter draft is visible in the editor’s only queue with official source; editor preview + source confirmation → approval, anonymous RPC does not expose draft or identify reader; two signed-in profiles same Latest and different For You; search, inline filter, bounded empty state; guest demo → anonymous catalog; rejected draft leaves the private queue; correction stays private until published, then replaces the original.',
  );
  console.log(JSON.stringify(rpcLog));
} catch (e) {
  if (last) {
    console.error((await last.locator('body').innerText()).slice(0, 2300));
    await last.screenshot({ path: evidence + '/failure.jpg' });
  }
  throw e;
} finally {
  await browser.close();
  staticServer.close();
  await db.close();
}
