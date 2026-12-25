import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextVersion } from './bump-version.mjs';

test('patch/minor/major bumps', () => {
  assert.equal(nextVersion('0.1.5', 'patch'), '0.1.6');
  assert.equal(nextVersion('0.1.5', 'minor'), '0.2.0');
  assert.equal(nextVersion('0.1.5', 'major'), '1.0.0');
  assert.equal(nextVersion('1.9.9', 'minor'), '1.10.0');
});

test('rejects bad input', () => {
  assert.throws(() => nextVersion('0.1', 'patch'));
  assert.throws(() => nextVersion('0.1.5', 'huge'));
});
