import test from 'node:test';
import assert from 'node:assert/strict';
import { DraftInput, feedFlags, feedService, matchedStories, sourceLink } from '../data/curatedFeed';
import { anonymousFeedRpc, editorialFeedRpc } from '../data/feedTransport';

const cfg = { url: 'http://localhost:54321', publishableKey: 'local-public-test' };
const row = {
  id: '29a8f234-e447-40ea-a69e-36eabc384cbe',
  topic: 'transfers',
  provider_ids: ['air-india', 'hdfc'],
  title: 'Synthetic change',
  summary: 'Test brief',
  details: null,
  tags: ['transfer-bonus'],
  image_id: 'transfer-plane',
  source_name: 'Test source',
  source_url: 'https://example.com/test',
  locale: 'en-IN',
  source_verified_at: '2026-12-20T10:00:00Z',
  published_at: '2026-12-20T10:00:00Z',
  updated_at: '2026-12-20T10:00:00Z',
  deadline_kind: 'booking',
  deadline_on: '2026-12-31',
  deadline_at: null,
  deadline_zone: null,
};
const draft = {
  ...row,
  story_key: 'test-key',
  revision: 1,
  published_at: null,
  source_verified_at: null,
};
const input: DraftInput = {
  key: 'test-key',
  title: 'Synthetic change',
  summary: 'Test brief',
  details: '',
  topic: 'transfers',
  tags: [],
  imageId: 'transfer-plane',
  providerIds: ['air-india'],
  sourceName: 'Test source',
  sourceUrl: 'https://example.com/test',
};
test('reader and editor builds fail closed unless flags explicitly true', () => {
  for (const value of ['', 'false', 'yes', '1', 'TRUE'])
    assert.deepEqual(feedFlags(value, 'true'), { reader: false, editor: false });
  assert.deepEqual(feedFlags('true', 'false'), { reader: true, editor: false });
  assert.deepEqual(feedFlags('true', 'true'), { reader: true, editor: true });
});
test('both readers use same anonymous HTTP request, local queries and program matching do not make any requests', async () => {
  const captured: RequestInit[] = [];
  const service = feedService(
    anonymousFeedRpc(cfg, async (url, options) => {
      assert.equal(String(url), cfg.url + '/rest/v1/rpc/feed_list_published_v1');
      captured.push(options!);
      return Response.json([row]);
    }),
  );
  const a = await service.latest(),
    b = await service.latest();
  assert.deepEqual(a, b);
  assert.equal(
    matchedStories(a, ['indigo', 'air-india'], 'for-you', 'transfers', 'maharaja bonus').length,
    1,
  );
  assert.equal(matchedStories(b, ['indigo', 'custom'], 'for-you', 'all', '').length, 0);
  assert.equal(matchedStories(b, [], 'latest', 'all', '').length, 1);
  assert.equal(matchedStories(a, ['air-india'], 'for-you', 'hotels', '').length, 0);
  assert.equal(a[0]?.deadline, 'Booking deadline: 2026-12-31');
  assert.equal(captured.length, 2);
  for (const req of captured) {
    assert.deepEqual(JSON.parse(req.body as string), { p_limit: 50, p_locale: 'en-IN' });
    assert.equal(req.credentials, 'omit');
    assert.equal(new Headers(req.headers).get('Authorization'), null);
    assert.equal(new Headers(req.headers).get('apikey'), cfg.publishableKey);
  }
  await assert.rejects(Promise.resolve(anonymousFeedRpc(cfg)('feed_create_draft_v1')), /Only published/);
});
test('reader never displays malformed or private rows, error is not an empty success', async () => {
  for (const input of [
    [draft],
    [{ ...row, source_url: 'file:///tmp' }],
    [{ ...row, published_at: null }],
    {},
    [{ ...row, deadline_at: row.published_at }],
  ]) {
    await assert.rejects(feedService(async () => ({ data: input, error: null })).latest(), /unexpected/);
  }
  await assert.rejects(
    feedService(async () => ({ data: null, error: { code: '503' } })).latest(),
    /failed/,
  );
  assert.deepEqual(await feedService(async () => ({ data: [], error: null })).latest(), []);
});
test('authorized draft creation includes selected thumbnail and exact checked revision in approval', async () => {
  const calls: { name: string; args?: Record<string, unknown> }[] = [];
  const s = feedService(async (name, args) => {
    calls.push({ name, args });
    return {
      data: name === 'feed_is_editor_v1' ? true : name === 'feed_approve_draft_v1' ? [row] : [draft],
      error: null,
    };
  });
  assert.equal(await s.isEditor(), true);
  const d = await s.create(input);
  assert.equal(d.revision, 1);
  assert.equal(d.publishedAt, null);
  await assert.rejects(s.approve(d, false), /official source/);
  assert.equal(calls.length, 2);
  assert.equal((await s.approve(d, true)).id, row.id);
  assert.deepEqual(calls.at(-1)?.args, { p_id: d.id, p_expected_revision: 1 });
  assert.equal(calls[1]?.args?.p_image_id, 'transfer-plane');
  assert.deepEqual(calls[1]?.args?.p_provider_ids, ['air-india']);
  await assert.rejects(s.create({ ...input, providerIds: [] }), /1 and 8/);
  await assert.rejects(s.create({ ...input, tags: ['a'.repeat(49)] }), /12 short tags/);
  await assert.rejects(
    feedService(async () => ({ error: { code: 'P0001' }, data: null })).approve(d, true),
    /revision is no longer/,
  );
});
test('editor uses exactly the checked session, stops on owner switch; literal true required for role', async () => {
  let owner = 'editor',
    token = 'local-A',
    sent = 0;
  const adapter = editorialFeedRpc(
    cfg,
    'editor',
    async () => ({ user: { id: owner }, access_token: token }),
    async (_, init) => {
      sent++;
      owner = 'other';
      token = 'local-B';
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer local-A');
      return Response.json(true);
    },
  );
  const s = feedService(adapter);
  assert.equal(await s.isEditor(), true);
  await assert.rejects(s.drafts(), /session changed/);
  assert.equal(sent, 1);
  assert.equal(await feedService(async () => ({ data: 'true', error: null })).isEditor(), false);
});
test('source URLs agree with public HTTPS domain-only contract', () => {
  assert.ok(sourceLink('https://www.example.com/terms?id=1#offer'));
  for (const denied of [
    'http://test.example',
    'https://127.0.0.1/probe',
    'https://a.example:8443/',
    'https://a.example/b c',
    'https://a.example@b.example',
    'javascript:go()',
  ])
    assert.equal(sourceLink(denied), false);
});
