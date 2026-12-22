#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { feedRpc, publicHttps } from '../../libremiles-source-inbox/scripts/feed-rpc.mjs';

const required = ['story_key', 'topic', 'provider_ids', 'title', 'summary', 'source_name', 'source_url'];
const optional = ['details', 'tags', 'image_id', 'deadline_kind', 'deadline_on', 'deadline_at', 'deadline_zone'];
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const present = (value, max) => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max;

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function readDraft(filename) {
  let draft;
  try { draft = JSON.parse(await readFile(filename, 'utf8')); }
  catch { throw new Error('Cannot read draft JSON.'); }
  if (!draft || typeof draft !== 'object' || Array.isArray(draft) ||
      Object.keys(draft).some((key) => !required.includes(key) && !optional.includes(key)) ||
      required.some((key) => !Object.hasOwn(draft, key)))
    throw new Error('Draft must contain the documented fields only.');
  if (!present(draft.story_key, 120) || !slug.test(draft.story_key) ||
      !['transfers', 'hotels', 'cards', 'guides'].includes(draft.topic) ||
      !present(draft.title, 160) || !present(draft.summary, 600) ||
      !present(draft.source_name, 120) || !present(draft.source_url, 2048) ||
      !Array.isArray(draft.provider_ids) || draft.provider_ids.length < 1 ||
      draft.provider_ids.length > 8 || draft.provider_ids.some((id) => !present(id, 48) || !slug.test(id)) ||
      new Set(draft.provider_ids).size !== draft.provider_ids.length)
    throw new Error('Check the story key, topic, providers and required text lengths.');
  if (!publicHttps(draft.source_url))
    throw new Error('Use a plain public HTTPS source link without credentials or ports.');
  if (draft.details != null && !present(draft.details, 6000))
    throw new Error('Details must be nonempty and at most 6,000 characters, or omitted.');
  if (draft.image_id != null && (!present(draft.image_id, 80) || !slug.test(draft.image_id)))
    throw new Error('Choose a catalog image ID or omit it.');
  if (draft.tags != null && (!Array.isArray(draft.tags) || draft.tags.length > 12 ||
      draft.tags.some((tag) => !present(tag, 48) || !slug.test(tag))))
    throw new Error('Use up to 12 tags, each a lowercase slug of 1–48 characters.');
  const { deadline_kind: kind, deadline_on: on, deadline_at: at, deadline_zone: zone } = draft;
  if ([kind, on, at, zone].some((value) => value != null) && (
      !['registration', 'transfer', 'booking', 'travel', 'other'].includes(kind) ||
      !(on != null ? typeof on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(on) && at == null && zone == null
        : typeof at === 'string' && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(at) && Number.isFinite(Date.parse(at)) &&
          present(zone, 80) && /^(?:UTC|[a-zA-Z_]+(?:\/[a-zA-Z0-9_+-]+)+)$/.test(zone))))
    throw new Error('Use a date only, or a timestamp with offset and an IANA time zone.');
  return draft;
}

async function main() {
  const [command, id, claimToken, value, ...extra] = process.argv.slice(2);
  if (command === 'claim' && !id) {
    const rows = await feedRpc('feed_claim_source_v1');
    if (rows.length > 1 || (rows.length && (!uuid.test(rows[0]?.id) ||
        !uuid.test(rows[0]?.claim_token) || !publicHttps(rows[0]?.discovery_url) ||
        !Number.isFinite(Date.parse(rows[0]?.lease_expires_at))))) {
      throw new Error('Unexpected claim receipt. Repeat the claim command to recover it.');
    }
    console.log(JSON.stringify(rows[0] ?? { status: 'empty' }));
    return;
  }
  if (command === 'validate' && id && !claimToken) {
    await readDraft(id);
    console.log('Draft format OK. No request sent.');
    return;
  }
  if (!['submit', 'fail'].includes(command) || !uuid.test(id) || !uuid.test(claimToken) || !value || extra.length) {
    throw new Error('Usage: node submit-draft.mjs claim | validate <draft.json> | submit <id> <claim_token> <draft.json> | fail <id> <claim_token> <reason>');
  }
  const claim = { p_id: id, p_claim_token: claimToken };
  if (command === 'fail') {
    const reason = value.trim();
    if (!present(reason, 300) || /[\x00-\x1f\x7f]/.test(reason)) {
      throw new Error('Use a single-line reason of at most 300 characters.');
    }
    const rows = await feedRpc('feed_fail_source_v1', { ...claim, p_reason: reason });
    if (rows.length !== 1 || rows[0]?.id !== id || rows[0].status !== 'needs_attention') {
      throw new Error('Unexpected failure receipt. Repeat the same command to check the outcome.');
    }
    console.log(JSON.stringify(rows[0]));
    return;
  }

  const draft = await readDraft(value);
  const fields = Object.fromEntries(Object.entries(draft).map(([key, field]) => ['p_' + key, field]));
  const rows = await feedRpc('feed_submit_source_draft_v1', { ...claim, ...fields });
  if (rows.length !== 1 || !uuid.test(rows[0]?.id) || rows[0].revision !== 1) {
    throw new Error('Unexpected draft receipt. Repeat the same command to check the outcome.');
  }
  console.log(JSON.stringify({ ...rows[0], status: 'in_review' }));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
