import assert from 'node:assert/strict';
import test from 'node:test';
import { createOwnerBoundAuthStorage } from '../auth/ownerBoundAuthStorage';

const key = 'fixture-auth';
const session = (id: string, token = id) =>
  JSON.stringify({ user: { id }, access_token: token });

function fixture() {
  const entries = new Map<string, string>();
  const store = createOwnerBoundAuthStorage(
    {
      getItem: async (k) => entries.get(k) ?? null,
      setItem: async (k, v) => {
        entries.set(k, v);
      },
      removeItem: async (k) => {
        entries.delete(k);
      },
    },
    key,
  );
  return { entries, store };
}

test('retiring a deleted UID never revokes a concurrent login or its PKCE verifier', async () => {
  for (const recoveryFirst of [false, true]) {
    const { store, entries } = fixture();
    const replacement = session('new-uid-same-email');
    await store.setItem(key, session('old-uid'));
    await store.setItem(`${key}-code-verifier`, 'new-login');
    const signIn = () => store.setItem(key, replacement);
    const erase = () => store.retireOwner('old-uid', () => true);
    await Promise.all(
      recoveryFirst ? [erase(), signIn()] : [signIn(), erase()],
    );
    await store.setItem(key, session('old-uid', 'late-refresh'));
    assert.equal(entries.get(key), replacement);
    assert.equal(entries.get(`${key}-code-verifier`), 'new-login');
  }
});

test('conditional cleanup is exact, refuses unreadable sessions and never revokes a returning owner after stale restore', async () => {
  const { entries, store } = fixture();
  await store.setItem(key, session('old-uid', 'active-session'));
  await store.discardToken('stale-session');
  assert.equal(entries.get(key), session('old-uid', 'active-session'));
  await store.discardToken('active-session');
  assert.equal(entries.has(key), false);
  await store.setItem(key, session('old-uid'));
  assert.equal(await store.retireOwner('old-uid', () => false), false);
  assert.equal(entries.has(key), true);
  assert.equal(await store.retireOwner('old-uid', () => true), true);
  assert.equal(entries.has(key), false);
  await store.setItem(key, 'unrecognized-storage-format');
  assert.equal(await store.retireOwner('old-uid', () => true), false);
  assert.equal(entries.get(key), 'unrecognized-storage-format');
});
