import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import test from 'node:test';

test('provider asset bytes match the extensions used by native packaging', () => {
  const directory = join(process.cwd(), 'assets/providers');
  const signatures = new Map([
    ['.png', Buffer.from('89504e470d0a1a0a', 'hex')],
    ['.jpg', Buffer.from('ffd8ff', 'hex')],
    ['.jpeg', Buffer.from('ffd8ff', 'hex')],
  ]);
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const signature = signatures.get(extname(entry.name));
    if (!signature) continue;
    const bytes = readFileSync(join(directory, entry.name));
    assert.ok(
      bytes.subarray(0, signature.length).equals(signature),
      `${entry.name}: image signature does not match its extension`,
    );
  }
});
