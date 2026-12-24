interface PreferenceState {
  enabled?: boolean;
  revision: number;
  writes: Promise<void>;
  revocation: AbortController;
}

interface PreferenceStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export function createSyncReportingPreference(storage: PreferenceStorage) {
  const states = new Map<string, PreferenceState>();
  const keyFor = (ownerId: string) => 'libremiles:community-sync:v1:' + ownerId;

  function stateFor(ownerId: string): PreferenceState {
    let state = states.get(ownerId);
    if (!state) {
      state = { revision: 0, writes: Promise.resolve(), revocation: new AbortController() };
      states.set(ownerId, state);
    }
    return state;
  }

  async function getSyncReportingEnabled(ownerId: string): Promise<boolean> {
    if (!ownerId) return false;
    const state = stateFor(ownerId);
    if (state.enabled !== undefined) return state.enabled;
    try {
      const stored = await storage.getItem(keyFor(ownerId));
      // An off-switch may have been pressed while a storage read was pending.
      return state.enabled ?? stored === 'on';
    } catch {
      return state.enabled ?? false;
    }
  }

  function getSyncReportingRevocationSignal(ownerId: string): AbortSignal {
    return stateFor(ownerId).revocation.signal;
  }

  async function setSyncReportingEnabled(ownerId: string, enabled: boolean): Promise<void> {
    if (!ownerId) throw new Error('A signed-in account is required');
    const state = stateFor(ownerId);
    const revision = ++state.revision;
    state.enabled = false;
    state.revocation.abort();
    state.revocation = new AbortController();
    const write = state.writes.then(() => storage.setItem(keyFor(ownerId), enabled ? 'on' : 'off'));
    state.writes = write.catch(() => undefined);
    await write;
    if (state.revision === revision) state.enabled = enabled;
  }

  return { getSyncReportingEnabled, getSyncReportingRevocationSignal, setSyncReportingEnabled };
}
