import test from 'node:test';
import assert from 'node:assert/strict';
import { apkBuildId, buildVariant } from './android-smoke-build-id.mjs';

test('nightly Wallet add and restore reuse one stock APK, never the partner fixture APK', async () => {
  const fixture = {
    abi: 'x86_64',
    project: 'synthetic-db',
    api: 'http://127.0.0.1:54321',
    key: 'sb_publishable_fixture',
    apkPath: new URL('./android-smoke-build-id.test.mjs', import.meta.url),
  };
  const id = (scenario, overrides) =>
    apkBuildId({ ...fixture, ...overrides, variant: buildVariant(scenario) });
  const add = await id('wallet-add');
  assert.equal(await id('wallet-restore'), add);
  assert.equal(await id('guest-light'), add);
  assert.equal(await id('wallet'), add);
  assert.notEqual(await id('partner-synthetic'), add);
  assert.equal(await id('partner-matrix'), await id('partner-synthetic'));
  assert.notEqual(await id('wallet-restore', { abi: 'arm64-v8a' }), add);
  assert.notEqual(await id('wallet-restore', { api: 'http://127.0.0.1:54322' }), add);
  assert.notEqual(await id('wallet-restore', { project: 'next-db' }), add);
  assert.notEqual(await id('wallet-restore', { key: 'sb_publishable_next' }), add);
  assert.notEqual(await id('wallet-restore', { apkPath: new URL(import.meta.url.replace('.test.mjs', '.mjs')) }), add);
  assert.throws(() => buildVariant('partner-live'));
});
