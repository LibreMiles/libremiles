// Runs the exact Feed migration in a fresh, in-memory PostgreSQL engine.
// PostgREST request claims model Supabase's role boundary; no HTTP,
// Supabase project, credentials, service endpoint, or persistent DB is involved.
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
const editor = '10000000-0000-0000-0000-000000000001';
const readerOne = '10000000-0000-0000-0000-000000000002';
const readerTwo = '10000000-0000-0000-0000-000000000003';
const agent = '10000000-0000-0000-0000-000000000004';
const baseline = new URL('../migrations/20261222213422_feed_baseline.sql', import.meta.url);
const createDraft = `
  select * from public.feed_create_draft_v1(
    'synthetic-air-india-transfer-local-test', 'transfers', array['air-india', 'hdfc'],
    'Synthetic transfer notice (local test only)', 'Synthetic summary. This is not a real offer.',
    'Synthetic source', 'https://example.com/synthetic-feed-test', 'Synthetic details.', array['transfer-bonus'],
    'transfer-plane', 'en-IN', 'transfer', date '2099-12-22'
  )`;
const read = 'select * from public.feed_list_published_v1()';
const queue = 'select * from public.feed_list_drafts_v1()';
const canEdit = 'select public.feed_is_editor_v1() as can_edit';
const approve = 'select * from public.feed_approve_draft_v1($1::uuid, $2::integer)';

async function become(role, uid = '') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(uid ? { sub: uid } : {})]);
  await db.exec(`set role ${role}`);
}
async function fails(sql, code, params = []) {
  await assert.rejects(() => db.query(sql, params), error => {
    assert.equal(error.code, code, error.message);
    return true;
  });
}
const rows = async (sql, params = []) => (await db.query(sql, params)).rows;

try {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create role unrelated nologin;
    create schema auth;
    create table auth.users(id uuid primary key);
  `);
  await db.exec(await readFile(baseline, 'utf8'));
  await db.exec(await readFile(new URL('../migrations/20261222214700_feed_published_corrections.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../migrations/20261222215300_feed_draft_rejection.sql', import.meta.url), 'utf8'));
  await db.query('insert into auth.users (id) values ($1), ($2), ($3)', [editor, readerOne, readerTwo]);
  await db.query('insert into libremiles_feed.editors(user_id) values ($1)', [editor]);
  assert.deepEqual(await rows("select to_regclass('libremiles_feed.source_inbox') as inbox"), [{ inbox: null }]);
  // This fresh-only baseline must fail with its explicit guard on an existing schema.
  await assert.rejects(() => readFile(baseline, 'utf8').then(sql => db.exec(sql)), /Existing LibreMiles Feed schema/);
  await db.exec('rollback');
  await become('authenticated', editor);
  await fails("select * from public.feed_enqueue_source_v1('https://example.com/retired')", '42883');
  await fails('select * from public.feed_list_sources_v1()', '42883');
  await become('anon');
  assert.deepEqual(await rows(read), []);
  await fails(queue, '42501');
  await fails(createDraft, '42501');

  await become('authenticated', editor);
  assert.deepEqual(await rows(canEdit), [{ can_edit: true }]);
  const [draft] = await rows(createDraft);
  assert.equal(draft.revision, 1);
  assert.equal(draft.published_at, null);
  assert.equal(draft.source_verified_at, null);
  assert.equal(draft.deadline_on.toISOString().slice(0, 10), '2099-12-22');
  assert.equal(draft.deadline_at, null);
  assert.equal((await rows(queue))[0].id, draft.id);
  assert.deepEqual(await rows(read), [], 'Editors never see drafts through the public reader RPC');
  await fails(createDraft, '23505');
  await fails(createDraft.replace('https://example.com/synthetic-feed-test', 'https://official.example@evil.example/foo'), '23514');
  await fails(createDraft.replace("'transfer-bonus'", "'Invalid Tag'"), '22023');
  await fails(createDraft.replace("'air-india', 'hdfc'", "'custom'"), '23514');

  await become('anon');
  assert.deepEqual(await rows(read), []);
  await fails(approve, '42501', [draft.id, 1]);
  for (const reader of [readerOne, readerTwo]) {
    await become('authenticated', reader);
    assert.deepEqual(await rows(canEdit), [{ can_edit: false }]);
    assert.deepEqual(await rows(read), []);
    await fails(queue, '42501');
    await fails(createDraft, '42501');
    await fails(approve, '42501', [draft.id, 1]);
    await fails("select * from libremiles_feed.stories", '42501');
    await fails("select * from libremiles_feed.editors", '42501');
    await fails("select * from libremiles_feed.editorial_events", '42501');
  }

  await become('authenticated', editor);
  await fails(approve, 'P0001', [draft.id, 2]);
  assert.deepEqual(await rows(read), []);
  assert.equal((await rows(queue))[0].revision, 1);
  await fails('update libremiles_feed.stories set revision = 5', '42501');
  await fails('insert into libremiles_feed.editors(user_id) values ($1)', '42501', [readerOne]);

  // A storage failure writing the audit must roll back publication itself.
  await db.exec("reset role; alter table libremiles_feed.editorial_events add constraint synthetic_publish_error check (action <> 'published');");
  await become('authenticated', editor);
  await fails(approve, '23514', [draft.id, 1]);
  assert.deepEqual(await rows(read), []);
  assert.equal((await rows(queue))[0].revision, 1);
  await db.exec("reset role; alter table libremiles_feed.editorial_events drop constraint synthetic_publish_error;");

  await become('authenticated', editor);
  const [published] = await rows(approve, [draft.id, 1]);
  assert.equal(published.id, draft.id);
  assert.ok(published.source_verified_at instanceof Date);
  assert.deepEqual(published.source_verified_at, published.published_at);
  assert.equal('revision' in published, false);
  assert.equal('story_key' in published, false);
  assert.deepEqual(await rows(queue), []);
  await fails(approve, 'P0001', [draft.id, 1]);
  await fails(approve, 'P0001', [draft.id, 2]);

  await become('anon');
  assert.deepEqual(await rows(read), [published]);
  for (const reader of [readerOne, readerTwo]) {
    await become('authenticated', reader);
    assert.deepEqual(await rows(read), [published]);
  }
  assert.deepEqual(await rows("select * from public.feed_list_published_v1('fr-FR', 100)"), []);

  await db.exec('reset role');
  const audit = await rows('select actor_id, action, revision from libremiles_feed.editorial_events order by id');
  assert.deepEqual(audit, [
    { actor_id: editor, action: 'draft_created', revision: 1 },
    { actor_id: editor, action: 'published', revision: 2 },
  ]);
  // Future published-at data must never leak to public callers (even an editor).
  await db.query("update libremiles_feed.stories set published_at = '2099-12-22T06:30Z' where id = $1", [draft.id]);
  await become('authenticated', editor);
  assert.deepEqual(await rows(read), []);
  await become('anon');
  assert.deepEqual(await rows(read), []);

  await db.exec('reset role');
  await db.query('update libremiles_feed.editors set enabled = false where user_id = $1', [editor]);
  await become('authenticated', editor);
  assert.deepEqual(await rows(canEdit), [{ can_edit: false }]);
  await fails(queue, '42501');
  await fails(createDraft, '42501');
  await fails(approve, '42501', [draft.id, 1]);

  // Independent list-bound fixture batch, not a default seed or another editor story.
  await db.exec(`
    reset role;
    insert into libremiles_feed.stories (
      story_key, topic, provider_ids, title, summary, source_name, source_url,
      source_verified_at, published_at
    )
    select 'synthetic-bound-' || i, 'guides', array['indigo'], 'Synthetic', 'Local only',
      'Synthetic source', 'https://example.com/local-list-bound',
      statement_timestamp(), statement_timestamp()
    from generate_series(1, 101) i
  `);
  await become('anon');
  assert.equal((await rows('select * from public.feed_list_published_v1(p_limit => 2000)')).length, 100);
  assert.equal((await rows('select * from public.feed_list_published_v1(p_limit => 0)')).length, 1);
  assert.equal((await rows(read)).length, 50);
  for (const role of ['unrelated', 'service_role']) {
    await become(role);
    await fails(read, '42501');
    await fails(queue, '42501');
    await fails('select * from libremiles_feed.stories', '42501');
  }

  await db.exec('reset role');
  await db.query('insert into auth.users values ($1)', [agent]);
  await db.query('insert into libremiles_feed.reporters values ($1, true)', [agent]);
  await db.query('update libremiles_feed.editors set enabled = true where user_id = $1', [editor]);
  // Accidentally granting this identity both roles must not grant editorial powers.
  await db.query('insert into libremiles_feed.editors values ($1, true)', [agent]);
  const submit = `select * from public.feed_submit_reporter_draft_v1(
    'synthetic-agent-draft', 'guides', array['indigo'], 'Agent draft', 'Private summary',
    'Example partner', 'https://example.com/agent-draft', p_deadline_kind => 'other',
    p_deadline_at => '2099-12-31T23:55:00+05:30', p_deadline_zone => 'Asia/Kolkata')`;
  const revise = `select * from public.feed_revise_draft_v1(
    $1, $2, 'guides', array['indigo'], 'Corrected draft', 'Reviewed copy',
    'Example partner', 'https://example.com/agent-draft', p_deadline_kind => 'other',
    p_deadline_on => '2099-12-30')`;
  const visibility = 'select count(*)::int as matches from public.feed_list_published_v1(p_limit => 100) where id = $1';
  for (const [role, uid] of [['anon'], ['service_role'], ['authenticated', readerOne]]) {
    await become(role, uid);
    await fails(submit, '42501');
  }
  await become('authenticated', editor);
  await fails(submit, '42501'); // Editors use their own draft action.
  await db.exec("reset role; alter table libremiles_feed.editorial_events add constraint synthetic_agent_audit_failure check (actor_id <> '" + agent + "');");
  await become('authenticated', agent);
  await fails('select * from public.feed_claim_source_v1()', '42883');
  await fails(submit, '23514');
  await db.exec("reset role; alter table libremiles_feed.editorial_events drop constraint synthetic_agent_audit_failure;");
  await become('authenticated', agent);
  const [receipt] = await rows(submit);
  assert.deepEqual(Object.keys(receipt).sort(), ['id', 'revision']);
  assert.equal(receipt.revision, 1);
  await fails(submit, '23505'); // A retry cannot create a duplicate story.
  assert.deepEqual(await rows(canEdit), [{ can_edit: false }]);
  await fails(queue, '42501');
  await fails(revise, '42501', [receipt.id, 1]);
  await fails(approve, '42501', [receipt.id, 1]);
  await fails(createDraft, '42501');
  await fails('select * from libremiles_feed.stories', '42501');
  for (const [role, uid] of [['anon'], ['authenticated', readerOne], ['authenticated', editor]]) {
    await become(role, uid);
    assert.deepEqual(await rows(visibility, [receipt.id]), [{ matches: 0 }]);
  }
  const [queued] = (await rows(queue)).filter(row => row.id === receipt.id);
  assert.equal(queued.title, 'Agent draft');
  assert.equal(queued.source_verified_at, null);
  assert.equal(queued.deadline_zone, 'Asia/Kolkata');
  const [revised] = await rows(revise, [receipt.id, 1]);
  assert.equal(revised.revision, 2);
  assert.equal(revised.title, 'Corrected draft');
  assert.equal(revised.deadline_on.toISOString().slice(0, 10), '2099-12-30');
  assert.equal(revised.published_at, null);
  await fails(revise, 'P0001', [receipt.id, 1]);
  await fails(approve, 'P0001', [receipt.id, 1]);
  const [approved] = await rows(approve, [receipt.id, 2]);
  assert.equal(approved.title, 'Corrected draft');
  await fails(revise, 'P0001', [receipt.id, 2]);
  await become('anon');
  assert.deepEqual(await rows(visibility, [receipt.id]), [{ matches: 1 }]);
  await db.exec('reset role');
  assert.deepEqual(await rows('select actor_id, action, revision from libremiles_feed.editorial_events where story_id = $1 order by id', [receipt.id]), [
    {actor_id: agent, action: 'draft_created', revision: 1},
    {actor_id: editor, action: 'draft_edited', revision: 2},
    {actor_id: editor, action: 'published', revision: 3},
  ]);
  const publishedList = 'select * from public.feed_list_editor_published_v1()';
  const correction = `select * from public.feed_correct_published_v1(
    $1, $2, 'guides', array['indigo'], 'Corrected live headline', 'Updated brief',
    'Example partner', 'https://example.com/agent-draft', p_deadline_kind => 'other',
    p_deadline_on => '2099-12-31')`;
  for (const [role, uid] of [['anon'], ['service_role'], ['authenticated', readerOne], ['authenticated', agent]]) {
    await become(role, uid);
    await fails(publishedList, '42501');
    await fails(correction, '42501', [receipt.id, 3]);
    await fails('select before_story, after_story from libremiles_feed.editorial_events', '42501');
  }
  await become('authenticated', editor);
  assert.ok((await rows(publishedList)).some((row) => row.id === receipt.id));
  assert.equal((await rows('select * from public.feed_list_editor_published_v1(1, 1)')).length, 1);
  await fails(correction, 'P0001', [receipt.id, 2]);
  await fails(correction, 'P0001', [draft.id, 2]); // Future-dated story is not live.
  await db.exec("reset role; alter table libremiles_feed.editorial_events add constraint force_correction_audit_failure check (action <> 'published_corrected');");
  await become('authenticated', editor);
  await fails(correction, '23514', [receipt.id, 3]);
  const [unchanged] = (await rows(publishedList)).filter((row) => row.id === receipt.id);
  assert.equal(unchanged.title, approved.title);
  assert.equal(unchanged.revision, 3);
  await db.exec('reset role; alter table libremiles_feed.editorial_events drop constraint force_correction_audit_failure;');
  await become('authenticated', editor);
  const [corrected] = await rows(correction, [receipt.id, 3]);
  assert.equal(corrected.title, 'Corrected live headline');
  assert.equal(corrected.revision, 4);
  assert.equal(corrected.id, receipt.id);
  assert.deepEqual(corrected.published_at, approved.published_at);
  assert.ok(corrected.updated_at >= unchanged.updated_at);
  await fails(correction, 'P0001', [receipt.id, 3]);
  await become('anon');
  const [publicCorrection] = (await rows(read)).filter((row) => row.id === receipt.id);
  assert.equal(publicCorrection.title, corrected.title);
  assert.equal('revision' in publicCorrection, false);
  assert.equal('before_story' in publicCorrection, false);
  await db.exec('reset role');
  const [auditCorrection] = await rows(`select actor_id, action, revision,
    before_story ->> 'title' as old_title, after_story ->> 'title' as new_title
    from libremiles_feed.editorial_events where story_id = $1 and revision = 4`, [receipt.id]);
  assert.deepEqual(auditCorrection, {
    actor_id: editor, action: 'published_corrected', revision: 4,
    old_title: approved.title, new_title: corrected.title,
  });
  console.log('Published corrections passed: privilege gates, stale edits, atomic audit, preserved publication, and public projection.');

  await db.query('update libremiles_feed.reporters set enabled = false where user_id = $1', [agent]);
  await become('authenticated', agent);
  await fails(submit, '42501');
  await fails(approve, '42501', [receipt.id, 2]);
  console.log('Reporter drafts passed: isolation, least privilege, audit rollback, human edit, stale approval and revocation.');

  await become('authenticated', editor);
  const [declined] = await rows(createDraft.replace('synthetic-air-india-transfer-local-test', 'synthetic-draft-to-reject'));
  const reject = 'select * from public.feed_reject_draft_v1($1, $2, $3)';
  const reason = 'Official evidence does not support the headline.';
  for (const [role, uid] of [['anon'], ['service_role'], ['authenticated', readerOne], ['authenticated', agent]]) {
    await become(role, uid);
    await fails(reject, '42501', [declined.id, 1, reason]);
  }
  await become('authenticated', editor);
  await fails(reject, 'P0001', [declined.id, 2, reason]);
  await fails(reject, 'P0001', [receipt.id, 4, reason]); // A live story cannot be rejected.
  await fails(reject, '22023', [declined.id, 1, ' ']);
  await db.exec("reset role; alter table libremiles_feed.editorial_events add constraint force_rejection_failure check (action <> 'draft_rejected');");
  await become('authenticated', editor);
  await fails(reject, '23514', [declined.id, 1, reason]);
  assert.ok((await rows(queue)).some((row) => row.id === declined.id && row.revision === 1));
  await db.exec('reset role; alter table libremiles_feed.editorial_events drop constraint force_rejection_failure;');
  await become('authenticated', editor);
  assert.deepEqual(await rows(reject, [declined.id, 1, reason]), [{ id: declined.id, revision: 2 }]);
  assert.ok(!(await rows(queue)).some((row) => row.id === declined.id));
  await fails(reject, 'P0001', [declined.id, 2, reason]);
  for (const revision of [1, 2]) {
    await fails(revise, 'P0001', [declined.id, revision]);
    await fails(approve, 'P0001', [declined.id, revision]);
  }
  await become('anon');
  assert.deepEqual(await rows(visibility, [declined.id]), [{ matches: 0 }]);
  await db.exec('reset role');
  assert.deepEqual(await rows("select actor_id, revision, rejection_reason from libremiles_feed.editorial_events where story_id = $1 and action = 'draft_rejected'", [declined.id]), [
    { actor_id: editor, revision: 2, rejection_reason: reason },
  ]);
  console.log('Draft rejection passed: role and revision checks, private retention, and audit rollback.');

  console.log('Feed migration passed: draft/approval, two signed-in readers, anonymous reader, default denial, audit rollback, revision/replay, future timestamps, revocation and input validation.');
} finally {
  await db.close();
}
