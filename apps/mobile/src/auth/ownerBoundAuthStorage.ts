import type { AuthStorageAdapter } from './chunkedStorage';

type CachedSession = { user?: { id?: unknown }; access_token?: unknown };
type CrossTabLock = <T>(task: () => Promise<T>) => Promise<T>;

// Supabase's public signOut API always targets the *current* session. Deletion
// has already revoked A on the server, and must never sign out B if B signs in
// while recovery is running. Compare and erase the one persisted session inside
// the same queue that serializes all SDK storage access for this client.
export function createOwnerBoundAuthStorage(
  base: AuthStorageAdapter,
  sessionKey: string,
  lock?: CrossTabLock,
) {
  let pending: Promise<void> = Promise.resolve();
  const retired = new Set<string>();
  function run<T>(task: () => Promise<T>): Promise<T> {
    const next = pending.then(() => (lock ? lock(task) : task()));
    pending = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
  function parse(raw: string): CachedSession | null {
    try {
      const value = JSON.parse(raw);
      return typeof value?.user?.id === 'string' &&
        typeof value?.access_token === 'string'
        ? value
        : null;
    } catch {
      return null;
    }
  }
  async function discard(
    matches: (session: CachedSession) => boolean,
    allowed: () => boolean,
  ): Promise<boolean> {
    const stored = await base.getItem(sessionKey);
    if (stored === null) return true;
    const session = parse(stored);
    if (!session) return false;
    if (!matches(session)) return true;
    if (!allowed()) return false;
    await base.removeItem(sessionKey);
    return true;
  }
  return {
    getItem: (key: string) => run(() => base.getItem(key)),
    setItem: (key: string, value: string) =>
      run(async () => {
        const id = key === sessionKey ? parse(value)?.user?.id : null;
        // A refresh initiated before erasure may complete after it. Its result
        // must not restore the retired owner or overwrite the new owner's login.
        if (typeof id === 'string' && retired.has(id)) return;
        await base.setItem(key, value);
      }),
    removeItem: (key: string) => run(() => base.removeItem(key)),
    retireOwner(ownerId: string, allowed: () => boolean) {
      retired.add(ownerId);
      return run(() =>
        discard((session) => session.user?.id === ownerId, allowed),
      );
    },
    discardToken(token: string) {
      return run(() =>
        discard(
          (session) => session.access_token === token,
          () => true,
        ),
      );
    },
  };
}
