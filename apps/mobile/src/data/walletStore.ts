import { AppSettings, PersistedWalletState, RewardAccount } from '../types/wallet';
import { inferProviderAndCategory } from '../utils/format';

export const STORAGE_KEY = 'libremiles.wallet.state.v1';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  hideBalances: false,
  expiryReminders: true,
  syncIssues: true,
  monthlySummary: false,
};

export const DEFAULT_PERSISTED_STATE: PersistedWalletState = {
  version: 1,
  hasCompletedOnboarding: false,
  walletMode: 'personal',
  personalAccounts: [],
  settings: DEFAULT_SETTINGS,
  savedFeedIds: ['feed-marriott-weekend'],
};

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface LoadWalletResult {
  state: PersistedWalletState;
  ok: boolean;
  error?: string;
}

export interface SaveWalletResult {
  ok: boolean;
  error?: string;
}

export interface ManualAccountInput {
  id?: string;
  programName: string;
  balance: number;
  unit: string;
  expiryDate: string | null;
  providerId?: RewardAccount['providerId'];
  category?: RewardAccount['category'];
}

export function sanitizePersistedState(raw: unknown): PersistedWalletState {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_PERSISTED_STATE;
  }
  const obj = raw as Partial<PersistedWalletState>;
  const settingsObj = (obj.settings ?? {}) as Partial<AppSettings>;

  const personalAccounts: RewardAccount[] = Array.isArray(obj.personalAccounts)
    ? obj.personalAccounts.filter(
        (acc): acc is RewardAccount =>
          Boolean(
            acc &&
              typeof acc === 'object' &&
              typeof acc.id === 'string' &&
              typeof acc.programName === 'string' &&
              typeof acc.balance === 'number' &&
              Number.isFinite(acc.balance) &&
              typeof acc.unit === 'string'
          )
      )
    : [];

  return {
    version: 1,
    hasCompletedOnboarding: Boolean(obj.hasCompletedOnboarding),
    walletMode: obj.walletMode === 'demo' ? 'demo' : 'personal',
    personalAccounts,
    settings: {
      theme:
        settingsObj.theme === 'dark' || settingsObj.theme === 'light' || settingsObj.theme === 'system'
          ? settingsObj.theme
          : DEFAULT_SETTINGS.theme,
      hideBalances: Boolean(settingsObj.hideBalances),
      expiryReminders:
        typeof settingsObj.expiryReminders === 'boolean'
          ? settingsObj.expiryReminders
          : DEFAULT_SETTINGS.expiryReminders,
      syncIssues:
        typeof settingsObj.syncIssues === 'boolean'
          ? settingsObj.syncIssues
          : DEFAULT_SETTINGS.syncIssues,
      monthlySummary: Boolean(settingsObj.monthlySummary),
    },
    savedFeedIds: Array.isArray(obj.savedFeedIds)
      ? obj.savedFeedIds.filter((id): id is string => typeof id === 'string')
      : DEFAULT_PERSISTED_STATE.savedFeedIds,
  };
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Storage unavailable';
}

export async function loadWalletStateWithStore(store: KeyValueStore): Promise<LoadWalletResult> {
  try {
    const raw = await store.getItem(STORAGE_KEY);
    if (!raw) {
      return { state: DEFAULT_PERSISTED_STATE, ok: true };
    }
    const parsed: unknown = JSON.parse(raw);
    return { state: sanitizePersistedState(parsed), ok: true };
  } catch (error) {
    return {
      state: DEFAULT_PERSISTED_STATE,
      ok: false,
      error: toErrorMessage(error),
    };
  }
}

export async function saveWalletStateWithStore(
  state: PersistedWalletState,
  store: KeyValueStore
): Promise<SaveWalletResult> {
  try {
    await store.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: toErrorMessage(error),
    };
  }
}

export function createPersistenceQueue(
  store: KeyValueStore,
  onError?: (error: string | null) => void
) {
  let pending: Promise<SaveWalletResult> = Promise.resolve({ ok: true });

  return {
    enqueue(state: PersistedWalletState): Promise<SaveWalletResult> {
      pending = pending
        .catch((): SaveWalletResult => ({ ok: true }))
        .then(async () => {
          const result = await saveWalletStateWithStore(state, store);
          if (onError) {
            onError(result.ok ? null : (result.error ?? 'Could not save changes locally.'));
          }
          return result;
        });
      return pending;
    },
    flush(): Promise<SaveWalletResult> {
      return pending;
    },
  };
}

export function upsertPersonalAccount(
  accounts: RewardAccount[],
  draft: {
    id?: string;
    programName: string;
    providerId: RewardAccount['providerId'];
    category: RewardAccount['category'];
    balance: number;
    unit: string;
    expiryDate: string | null;
  },
  nowIso: string = new Date().toISOString()
): { accounts: RewardAccount[]; saved: RewardAccount } {
  if (draft.id) {
    let updatedAccount: RewardAccount | null = null;
    const nextAccounts = accounts.map((acc) => {
      if (acc.id !== draft.id) return acc;
      const prevHistory = acc.history && acc.history.length > 0 ? acc.history : [acc.balance];
      const lastRecorded = prevHistory[prevHistory.length - 1];
      const history =
        lastRecorded === draft.balance ? prevHistory : [...prevHistory.slice(-5), draft.balance];
      updatedAccount = {
        ...acc,
        programName: draft.programName,
        providerId: draft.providerId,
        category: draft.category,
        balance: draft.balance,
        unit: draft.unit,
        expiryDate: draft.expiryDate,
        expiryConfirmed: Boolean(draft.expiryDate),
        statusText: 'Manual · Updated locally',
        updatedAt: nowIso,
        history,
      };
      return updatedAccount;
    });
    if (updatedAccount) {
      return { accounts: nextAccounts, saved: updatedAccount };
    }
  }

  const created: RewardAccount = {
    id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    programName: draft.programName,
    providerId: draft.providerId,
    category: draft.category,
    balance: draft.balance,
    unit: draft.unit,
    expiryDate: draft.expiryDate,
    expiryConfirmed: Boolean(draft.expiryDate),
    source: 'manual',
    syncStatus: 'manual',
    statusText: 'Manual · Saved locally',
    updatedAt: nowIso,
    history: [draft.balance],
  };

  return {
    accounts: [created, ...accounts],
    saved: created,
  };
}

export function applySaveManualAccount(
  prevState: PersistedWalletState,
  input: ManualAccountInput,
  nowIso: string = new Date().toISOString()
): { nextState: PersistedWalletState; saved: RewardAccount } {
  const inferred = inferProviderAndCategory(input.programName);
  const providerId =
    input.providerId && input.providerId !== 'custom' ? input.providerId : inferred.providerId;
  const category =
    input.category && input.category !== 'other' ? input.category : inferred.category;

  const result = upsertPersonalAccount(
    prevState.personalAccounts,
    {
      id: input.id,
      programName: input.programName,
      providerId,
      category,
      balance: input.balance,
      unit: input.unit,
      expiryDate: input.expiryDate,
    },
    nowIso
  );

  return {
    nextState: {
      ...prevState,
      hasCompletedOnboarding: true,
      walletMode: 'personal',
      personalAccounts: result.accounts,
    },
    saved: result.saved,
  };
}

export function deletePersonalAccount(accounts: RewardAccount[], accountId: string): RewardAccount[] {
  return accounts.filter((acc) => acc.id !== accountId);
}
