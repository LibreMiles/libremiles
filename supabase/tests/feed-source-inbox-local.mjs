// Exercises the source lifecycle with synthetic data in an isolated PostgreSQL engine.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

const modulePath = process.argv[2];
if (!modulePath || !isAbsolute(modulePath)) {
  throw new Error('Pass the absolute path to a local @electric-sql/pglite package dist/index.js');
}
const { PGlite } = await import(pathToFileURL(modulePath));
const db = new PGlite();
const [editor, reader, submitter, worker, secondWorker] = [1, 2, 3, 4, 5]
  .map(n => '10000000-0000-0000-0000-00000000000' + n);

const enqueue = 'select * from public.feed_enqueue_source_v1($1)';
const inbox = 'select * from public.feed_list_sources_v1()';
const claim = 'select * from public.feed_claim_source_v1()';
const fail = 'select * from public.feed_fail_source_v1($1, $2, $3)';
const queue = 'select * from public.feed_list_drafts_v1()';
const read = 'select * from public.feed_list_published_v1()';
const approve = 'select * from public.feed_approve_draft_v1($1, $2)';
const fields = "'source-inbox-fixture', 'transfers', array['air-india'], 'Synthetic source brief', " +
  "'Synthetic summary for an isolated test.', 'Official fixture', 'https://official.example.com/terms'";
const submit = 'select * from public.feed_submit_source_draft_v1($1, $2, ' + fields + ')';
const direct = 'select * from public.feed_submit_agent_draft_v1(' + fields + ')';

async function become(uid) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(uid ? { sub: uid } : {})]);
  await db.exec('set role ' + (uid ? 'authenticated' : 'anon'));
}
async function rows(sql, params = []) {
  return (await db.query(sql, params)).rows;
}
function denied(sql, code = '42501', params = []) {
  return assert.rejects(() => rows(sql, params), { code });
}
async function expire(id) {
  await db.exec('reset role');
  await rows("update libremiles_feed.source_inbox set lease_expires_at = clock_timestamp() - interval '1 second' where id = $1", [id]);
}
const claimArgs = row => [row.id, row.claim_token];

try {
  await db.exec('create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; ' +
    'create schema auth; create table auth.users(id uuid primary key);');
  for (const migration of [
    '20261220150000_feed_publish_slice',
    '20261222193722_feed_agent_drafts',
    '20261222202405_feed_source_inbox',
  ]) {
    await db.exec(await readFile(new URL('../migrations/' + migration + '.sql', import.meta.url), 'utf8'));
  }
  for (const id of [editor, reader, submitter, worker, secondWorker]) {
    await rows('insert into auth.users values ($1)', [id]);
  }
  // Mistaken editor entries for the automation accounts must not grant editor access.
  await rows('insert into libremiles_feed.editors(user_id) values ($1), ($2), ($3)', [editor, submitter, worker]);
  await rows('insert into libremiles_feed.source_submitters(user_id) values ($1)', [submitter]);
  await rows('insert into libremiles_feed.draft_submitters(user_id) values ($1), ($2)', [worker, secondWorker]);

  for (const user of [null, reader]) {
    await become(user);
    await denied(enqueue, '42501', ['https://example.com/one']);
    await denied(inbox);
    await denied(claim);
  }
  await become(submitter);
  await denied(inbox);
  await denied(claim);
  await denied(queue);
  await denied('select * from libremiles_feed.source_inbox');
  for (const url of [
    'https://some.internal/path', 'https://127.0.0.1/path',
    'https://account@example.com/path', 'https://example.com:443/path', 'http://example.com/path',
  ]) await denied(enqueue, '22023', [url]);
  assert.deepEqual(await rows(enqueue, ['https://Example.com/discovery#social']), [{ duplicate: false }]);
  assert.deepEqual(await rows(enqueue, ['https://example.com/discovery#another']), [{ duplicate: true }]);

  await become(editor);
  await denied(claim);
  assert.equal((await rows(inbox))[0].status, 'queued');
  assert.deepEqual(await rows(enqueue, ['https://example.com/discovery']), [{ duplicate: true }]);
  assert.deepEqual(await rows(enqueue, ['https://example.com/discovery?offer=2']), [{ duplicate: false }]);
  assert.deepEqual(await rows(queue), []);

  await become(worker);
  await denied(inbox);
  await denied(queue);
  await denied(direct);
  await denied(enqueue, '42501', ['https://example.com/three']);
  const [first] = await rows(claim);
  assert.equal(first.discovery_url, 'https://example.com/discovery');
  assert.deepEqual(await rows(claim), [first]);

  await become(secondWorker);
  const [second] = await rows(claim);
  assert.equal(second.discovery_url, 'https://example.com/discovery?offer=2');
  await denied(submit, 'P0001', claimArgs(first));
  await denied(fail, 'P0001', [...claimArgs(first), 'Wrong worker']);

  await become(editor);
  assert.deepEqual((await rows(inbox)).map(r => r.status), ['processing', 'processing']);
  await expire(first.id);
  await become(editor);
  assert.equal((await rows(inbox)).find(r => r.id === first.id).status, 'queued');
  await become(worker);
  await denied(submit, 'P0001', claimArgs(first));
  const [reclaimed] = await rows(claim);
  assert.equal(reclaimed.id, first.id);
  assert.notEqual(reclaimed.claim_token, first.claim_token);
  await denied(submit, 'P0001', claimArgs(first));

  // Force the inbox link update to fail after draft creation and check rollback.
  await db.exec("reset role; alter table libremiles_feed.source_inbox add constraint inbox_fixture_reject_link check (draft_id is null);");
  await become(worker);
  await denied(submit, '23514', claimArgs(reclaimed));
  await become(editor);
  assert.deepEqual(await rows(queue), []);
  assert.equal((await rows(inbox)).find(r => r.id === first.id).status, 'processing');
  await db.exec('reset role; alter table libremiles_feed.source_inbox drop constraint inbox_fixture_reject_link;');
  await become(worker);
  const [draft] = await rows(submit, claimArgs(reclaimed));
  assert.equal(draft.revision, 1);
  assert.deepEqual(await rows(submit, claimArgs(reclaimed)), [draft]);
  await denied(approve, '42501', [draft.id, 1]);
  await denied(fail, 'P0001', [...claimArgs(reclaimed), 'Already submitted']);

  await become(secondWorker);
  await denied(submit, '23505', claimArgs(second));
  const reason = 'Official terms could not be verified.';
  const failure = [{ id: second.id, status: 'needs_attention' }];
  assert.deepEqual(await rows(fail, [...claimArgs(second), reason]), failure);
  assert.deepEqual(await rows(fail, [...claimArgs(second), 'Different retry note']), failure);
  await denied(submit, 'P0001', claimArgs(second));

  await become(editor);
  const items = await rows(inbox);
  const successful = items.find(r => r.id === first.id);
  assert.equal(successful.status, 'in_review');
  assert.equal(successful.draft_id, draft.id);
  assert.equal(successful.draft_title, 'Synthetic source brief');
  assert.equal(items.find(r => r.id === second.id).reason, reason);
  const [review] = await rows(queue);
  assert.equal(review.source_url, 'https://official.example.com/terms');
  assert.equal(review.published_at, null);
  assert.equal(review.source_verified_at, null);
  assert.notEqual(review.source_url, successful.discovery_url);
  assert.deepEqual(await rows(read), []);
  const [humanDraft] = await rows('select * from public.feed_create_draft_v1(' +
    fields.replace('source-inbox-fixture', 'manual-fixture') + ')');
  assert.equal(humanDraft.revision, 1);

  await become(null);
  assert.deepEqual(await rows(read), []);
  await denied(approve, '42501', [draft.id, 1]);
  await become(editor);
  await denied(approve, 'P0001', [draft.id, 2]);
  await rows(approve, [draft.id, 1]); // Synthetic publication in memory only.
  assert.equal((await rows(inbox)).find(r => r.id === first.id).status, 'published');
  await become(null);
  assert.deepEqual((await rows(read)).map(r => r.id), [draft.id]);

  await become(editor);
  assert.deepEqual(await rows(enqueue, ['https://example.com/unattended']), [{ duplicate: false }]);
  let abandoned;
  for (let attempt = 0; attempt < 3; attempt++) {
    await become(worker);
    [abandoned] = await rows(claim);
    assert.equal(abandoned.discovery_url, 'https://example.com/unattended');
    await expire(abandoned.id);
  }
  await become(worker);
  assert.deepEqual(await rows(claim), []);
  await denied(fail, 'P0001', [...claimArgs(abandoned), 'Too late']);
  await become(editor);
  const expired = (await rows(inbox)).find(r => r.id === abandoned.id);
  assert.equal(expired.status, 'needs_attention');
  assert.match(expired.reason, /three attempts/);

  await db.exec('reset role; update libremiles_feed.draft_submitters set enabled = false; update libremiles_feed.source_submitters set enabled = false;');
  await become(worker);
  await denied(claim);
  await denied(submit, '42501', claimArgs(reclaimed));
  await become(submitter);
  await denied(enqueue, '42501', ['https://example.com/four']);
  await denied(queue);
  console.log('PASS: private inbox, role separation, duplicates, leases, atomic and idempotent review handoff, failure reason, publication projection, manual drafts and revocation.');
} finally {
  await db.close();
}
