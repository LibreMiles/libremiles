import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('./assert-partner-sync-preflight.mjs', import.meta.url));
const invoke = (input) => spawnSync(process.execPath, [helper], { input, encoding: 'utf8' });
const row = (partner_sync_preflight) => ({ partner_sync_preflight });

test('accepts the Supabase CLI array and agent envelope for exactly one ready row', () => {
  for (const payload of [[row('ready')], { rows: [row('ready')], boundary: 'fixture' }]) {
    const result = invoke(JSON.stringify(payload));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /preflight passed/);
  }
});

test('both supported CLI shapes still reject missing Cron and the legacy schema', () => {
  for (const [value, message] of [['missing_cron', /Enable Supabase Cron/], ['legacy_preview', /Legacy partner-sync preview/]]) {
    for (const payload of [[row(value)], { rows: [row(value)] }]) {
      const result = invoke(JSON.stringify(payload));
      assert.equal(result.status, 1);
      assert.match(result.stderr, message);
    }
  }
});

test('fails closed for malformed, ambiguous, or unexpected output', () => {
  for (const input of ['', 'not JSON', 'null', '[]', '{"rows":{}}', JSON.stringify([row('ready'), row('legacy_preview')]), JSON.stringify({ rows: [row('unknown')] })]) {
    const result = invoke(input);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Could not verify/);
  }
});
