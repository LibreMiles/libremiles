#!/usr/bin/env node
import { feedRpc, publicHttps } from './feed-rpc.mjs';

async function main() {
  const [value, ...extra] = process.argv.slice(2);
  const url = value?.trim();
  if (!value || extra.length) throw new Error('Usage: node submit-source.mjs <discovery-url>');
  if (!publicHttps(url)) throw new Error('Enter a public HTTPS discovery link.');

  const rows = await feedRpc('feed_enqueue_source_v1', { p_url: url });
  if (rows.length !== 1 || typeof rows[0]?.duplicate !== 'boolean') {
    throw new Error('Unexpected receipt. Repeat the same submission to check for a duplicate.');
  }
  console.log(JSON.stringify({ status: rows[0].duplicate ? 'already_in_inbox' : 'queued' }));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
