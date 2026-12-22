#!/usr/bin/env node
import { readFile } from 'node:fs/promises';

const required = ['story_key', 'topic', 'provider_ids', 'title', 'summary', 'source_name', 'source_url'];
const optional = ['details', 'tags', 'image_id', 'deadline_kind', 'deadline_on', 'deadline_at', 'deadline_zone'];
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const present = (value, max) => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max;

async function main() {
  const [filename, mode, ...extra] = process.argv.slice(2);
  if (!filename || (mode !== undefined && mode !== '--submit') || extra.length)
    throw new Error('Usage: node submit-draft.mjs <draft.json> [--submit]');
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
  if (!/^https:\/\/(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}(?:[/?#][^\s\\]*)?$/.test(draft.source_url) ||
      /[\x00-\x1f\x7f]/.test(draft.source_url))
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
  if (!mode) {
    console.log('Draft format OK. No request sent.');
    return;
  }

  const base = process.env.LIBREMILES_FEED_SUBMIT_URL;
  const key = process.env.LIBREMILES_FEED_PUBLISHABLE_KEY;
  const token = process.env.LIBREMILES_FEED_AGENT_ACCESS_TOKEN;
  let origin;
  try { origin = new URL(base); } catch { throw new Error('Set LIBREMILES_FEED_SUBMIT_URL to the intended Supabase API origin.'); }
  if ((base !== origin.origin && base !== origin.origin + '/') ||
      (origin.protocol !== 'https:' && !(origin.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))))
    throw new Error('Submit only to an explicit HTTPS origin or local loopback HTTP.');
  const jwtRole = (value) => {
    try { return JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString('utf8')).role; }
    catch { return undefined; }
  };
  if ((!key?.startsWith('sb_publishable_') && jwtRole(key) !== 'anon') || jwtRole(token) !== 'authenticated')
    throw new Error('Use a publishable key and the dedicated submitter access token, not a service key.');

  let response;
  try {
    response = await fetch(origin.origin + '/rest/v1/rpc/feed_submit_agent_draft_v1', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(Object.entries(draft).map(([key, value]) => ['p_' + key, value]))),
    });
  } catch {
    throw new Error('Submission not confirmed. Check the editor queue for this story key before retrying.');
  }
  const body = await response.json().catch(() => null);
  if (body?.code === '23505') throw new Error('Story key already exists. Ask an editor to check the queue; do not retry under a new key.');
  if (!response.ok) throw new Error('Draft not confirmed (HTTP ' + response.status +
    (/^[0-9A-Z]{5}$/.test(body?.code) ? ', ' + body.code : '') + ').');
  if (!Array.isArray(body) || body.length !== 1 || typeof body[0].id !== 'string' || body[0].revision !== 1)
    throw new Error('Unexpected receipt. Check the queue before retrying.');
  console.log(JSON.stringify({ id: body[0].id, revision: 1, status: 'private draft' }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
