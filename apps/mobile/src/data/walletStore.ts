import { originalDeviceEnrollmentRetryAt } from './partnerMembershipEnrollment';
import type {
  AppSettings,
  PersistedWalletState,
  RewardAccount,
} from '../types/wallet';
import {
  formatIsoCalendarDate,
  isValidIsoTimestamp,
  parseCalendarDate,
  sanitizePointsExpiry,
} from '../utils/dates';
import {
  appendBalanceHistoryEntry,
  inferProviderAndCategory,
  MAX_BALANCE_HISTORY_ENTRIES,
  sanitizeHistoryEntries,
} from '../utils/format';
import { CLOUD_COPY_VIEW_ONLY_STATUS } from '../utils/walletMessages';

export const LEGACY_UNOWNED_STORAGE_KEY = 'libremiles.wallet.state.v1';
export const USER_STORAGE_KEY_PREFIX = 'libremiles.wallet.user.v1:';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  expiryReminders: true,
  syncIssues: true,
  monthlySummary: false,
};

export function normalizeOwnerUserId(
  userId: string | null | undefined,
): string | null {
  if (typeof userId !== 'string') return null;
  const trimmed = userId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function getUserWalletStorageKey(userId: string): string {
  const normalized = normalizeOwnerUserId(userId);
  if (!normalized) {
    throw new Error(
      'Cannot derive wallet storage key without a verified user ID.',
    );
  }
  return `${USER_STORAGE_KEY_PREFIX}${encodeURIComponent(normalized)}`;
}

export function createDefaultUserWalletState(
  ownerUserId: string,
): PersistedWalletState {
  const normalized = normalizeOwnerUserId(ownerUserId);
  if (!normalized) {
    throw new Error('Cannot create wallet state without a verified user ID.');
  }
  return {
    version: 2,
    ownerUserId: normalized,
    hasCompletedOnboarding: true,
    personalAccounts: [],
    settings: { ...DEFAULT_SETTINGS },
    savedFeedIds: [],
  };
}

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface LoadWalletResult {
  state: PersistedWalletState;
  ok: boolean;
  error?: string;
  stale?: boolean;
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
  pointsExpiry?: RewardAccount['pointsExpiry'];
  providerId?: RewardAccount['providerId'];
  category?: RewardAccount['category'];
}

export interface SanitizedUserStateResult {
  state: PersistedWalletState;
  ownerMismatch: boolean;
}

function isPartnerProvider(providerId: RewardAccount['providerId']): boolean {
  return (
    providerId === 'air-india' ||
    providerId === 'indigo' ||
    providerId === 'accor' ||
    providerId === 'marriott' ||
    providerId === 'singapore-airlines' ||
    providerId === 'qatar-airways' ||
    providerId === 'virgin-atlantic' ||
    providerId === 'emirates' ||
    providerId === 'british-airways'
  );
}

function isLinkedSyncedAccount(account: RewardAccount): boolean {
  return (
    account.source === 'synced' &&
    isPartnerProvider(account.providerId) &&
    typeof account.syncMemberKey === 'string' &&
    /^[a-f0-9]{64}$/.test(account.syncMemberKey)
  );
}

function isCloudCopySyncedAccount(account: RewardAccount): boolean {
  return (
    account.source === 'synced' &&
    isPartnerProvider(account.providerId) &&
    (account.syncMemberKey == null || account.syncMemberKey === '')
  );
}

function canPersistAccount(account: RewardAccount): boolean {
  return (
    account.source === 'manual' ||
    isLinkedSyncedAccount(account) ||
    isCloudCopySyncedAccount(account)
  );
}

function sanitizePersistedAccount(acc: RewardAccount): RewardAccount {
  const historyEntries = sanitizeHistoryEntries(acc.historyEntries);
  if (acc.source !== 'synced') {
    return { ...acc, historyEntries, pendingMembershipEnrollmentAt: undefined };
  }
  const pointsExpiry = sanitizePointsExpiry(acc.pointsExpiry);
  const exactExpiry =
    (acc.providerId === 'qatar-airways' ||
      acc.providerId === 'british-airways') &&
    typeof acc.expiryDate === 'string'
      ? parseCalendarDate(acc.expiryDate)
      : null;
  const membershipId =
    typeof acc.membershipId === 'string' &&
    /^[A-Za-z0-9 -]{4,32}$/.test(acc.membershipId.trim())
      ? acc.membershipId.trim()
      : undefined;
  const membershipTier =
    typeof acc.membershipTier === 'string' &&
    acc.membershipTier.trim().length > 0
      ? acc.membershipTier.trim()
      : undefined;
  const lastSyncedAt = isValidIsoTimestamp(acc.lastSyncedAt)
    ? acc.lastSyncedAt.trim()
    : undefined;
  return {
    ...acc,
    ...(isCloudCopySyncedAccount(acc)
      ? { syncStatus: 'stale', statusText: CLOUD_COPY_VIEW_ONLY_STATUS }
      : {}),
    expiryDate: exactExpiry ? formatIsoCalendarDate(exactExpiry) : null,
    expiryConfirmed: Boolean(exactExpiry && acc.expiryConfirmed),
    pointsExpiry: exactExpiry ? undefined : pointsExpiry,
    membershipId,
    membershipTier,
    lastSyncedAt,
    historyEntries,
    membershipEnrolled: acc.membershipEnrolled === true ? true : undefined,
    pendingMembershipEnrollmentAt: originalDeviceEnrollmentRetryAt(acc),
  };
}

export function sanitizeUserWalletState(
  raw: unknown,
  expectedUserId: string,
): SanitizedUserStateResult {
  const normalizedOwner = normalizeOwnerUserId(expectedUserId);
  if (!normalizedOwner) {
    throw new Error('Expected user ID is required to sanitize wallet state.');
  }

  const fallback = createDefaultUserWalletState(normalizedOwner);
  if (!raw || typeof raw !== 'object') {
    return { state: fallback, ownerMismatch: false };
  }

  const obj = raw as Partial<PersistedWalletState>;
  if (typeof obj.ownerUserId === 'string') {
    const storedOwner = normalizeOwnerUserId(obj.ownerUserId);
    if (!storedOwner || storedOwner !== normalizedOwner) {
      return { state: fallback, ownerMismatch: true };
    }
  }

  const settingsObj = (obj.settings ?? {}) as Partial<AppSettings>;

  const personalAccounts: RewardAccount[] = Array.isArray(obj.personalAccounts)
    ? obj.personalAccounts
        .filter((acc): acc is RewardAccount =>
          Boolean(
            acc &&
              typeof acc === 'object' &&
              typeof acc.id === 'string' &&
              typeof acc.programName === 'string' &&
              typeof acc.balance === 'number' &&
              Number.isFinite(acc.balance) &&
              typeof acc.unit === 'string' &&
              canPersistAccount(acc),
          ),
        )
        .map(sanitizePersistedAccount)
    : [];

  return {
    ownerMismatch: false,
    state: {
      version: 2,
      ownerUserId: normalizedOwner,
      hasCompletedOnboarding:
        typeof obj.hasCompletedOnboarding === 'boolean'
          ? obj.hasCompletedOnboarding
          : true,
      personalAccounts,
      pendingWalletRemovals: Array.isArray(obj.pendingWalletRemovals)
        ? obj.pendingWalletRemovals.filter(
            (removal) =>
              removal &&
              typeof removal.id === 'string' &&
              typeof removal.accountId === 'string' &&
              isValidIsoTimestamp(removal.removedAt),
          )
        : undefined,
      settings: {
        theme:
          settingsObj.theme === 'dark' ||
          settingsObj.theme === 'light' ||
          settingsObj.theme === 'system'
            ? settingsObj.theme
            : DEFAULT_SETTINGS.theme,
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
        : [],
    },
  };
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Storage unavailable';
}

export async function loadUserWalletStateWithStore(
  userId: string,
  store: KeyValueStore,
): Promise<LoadWalletResult> {
  const normalizedUserId = normalizeOwnerUserId(userId);
  if (!normalizedUserId) {
    return {
      state: {
        version: 2,
        ownerUserId: '',
        hasCompletedOnboarding: false,
        personalAccounts: [],
        settings: { ...DEFAULT_SETTINGS },
        savedFeedIds: [],
      },
      ok: false,
      error: 'Missing authenticated user ID.',
    };
  }

  const fallback = createDefaultUserWalletState(normalizedUserId);
  try {
    const key = getUserWalletStorageKey(normalizedUserId);
    const raw = await store.getItem(key);
    if (!raw) {
      return { state: fallback, ok: true };
    }
    const parsed: unknown = JSON.parse(raw);
    const sanitized = sanitizeUserWalletState(parsed, normalizedUserId);
    if (sanitized.ownerMismatch) {
      return {
        state: fallback,
        ok: false,
        error: 'Saved wallet belongs to a different account.',
      };
    }
    return { state: sanitized.state, ok: true };
  } catch (error) {
    return {
      state: fallback,
      ok: false,
      error: toErrorMessage(error),
    };
  }
}

export async function saveUserWalletStateWithStore(
  userId: string,
  state: PersistedWalletState,
  store: KeyValueStore,
): Promise<SaveWalletResult> {
  const normalizedUserId = normalizeOwnerUserId(userId);
  const stateOwner = normalizeOwnerUserId(state.ownerUserId);
  if (!normalizedUserId || !stateOwner || normalizedUserId !== stateOwner) {
    return {
      ok: false,
      error: 'Refusing to write wallet state without matching owner identity.',
    };
  }

  const sanitizedState: PersistedWalletState = {
    ...state,
    version: 2,
    ownerUserId: normalizedUserId,
    personalAccounts: state.personalAccounts
      .filter(canPersistAccount)
      .map(sanitizePersistedAccount),
  };

  try {
    const key = getUserWalletStorageKey(normalizedUserId);
    await store.setItem(key, JSON.stringify(sanitizedState));
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: toErrorMessage(error),
    };
  }
}

export function createScopedPersistenceQueue(
  store: KeyValueStore,
  onError?: (error: string | null) => void,
) {
  let pending: Promise<SaveWalletResult> = Promise.resolve({ ok: true });

  return {
    enqueue(
      userId: string,
      state: PersistedWalletState,
    ): Promise<SaveWalletResult> {
      const normalizedUserId = normalizeOwnerUserId(userId);
      const stateOwner = normalizeOwnerUserId(state.ownerUserId);
      if (!normalizedUserId || !stateOwner || normalizedUserId !== stateOwner) {
        const failure: SaveWalletResult = {
          ok: false,
          error: 'Refusing to queue write for mismatched wallet owner.',
        };
        if (onError) {
          onError(failure.error ?? null);
        }
        return Promise.resolve(failure);
      }

      const snapshot: PersistedWalletState = {
        ...state,
        ownerUserId: normalizedUserId,
        personalAccounts: [...state.personalAccounts],
        settings: { ...state.settings },
        savedFeedIds: [...state.savedFeedIds],
      };

      pending = pending
        .catch((): SaveWalletResult => ({ ok: true }))
        .then(async () => {
          const result = await saveUserWalletStateWithStore(
            normalizedUserId,
            snapshot,
            store,
          );
          if (onError) {
            onError(
              result.ok
                ? null
                : (result.error ?? 'Could not save changes locally.'),
            );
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
    pointsExpiry?: RewardAccount['pointsExpiry'];
  },
  nowIso: string = new Date().toISOString(),
): { accounts: RewardAccount[]; saved: RewardAccount } {
  if (draft.id) {
    let updatedAccount: RewardAccount | null = null;
    const nextAccounts = accounts.map((acc) => {
      if (acc.id !== draft.id) return acc;
      const prevHistory =
        acc.history && acc.history.length > 0 ? acc.history : [acc.balance];
      const lastRecorded = prevHistory[prevHistory.length - 1];
      const history =
        lastRecorded === draft.balance
          ? prevHistory
          : [
              ...prevHistory.slice(-(MAX_BALANCE_HISTORY_ENTRIES - 1)),
              draft.balance,
            ];
      const historyEntries = appendBalanceHistoryEntry(
        acc.historyEntries,
        draft.balance,
        nowIso,
      );
      updatedAccount = {
        ...acc,
        programName: draft.programName,
        providerId: draft.providerId,
        category: draft.category,
        balance: draft.balance,
        unit: draft.unit,
        expiryDate: draft.expiryDate,
        pointsExpiry: draft.pointsExpiry,
        expiryConfirmed: Boolean(draft.expiryDate || draft.pointsExpiry),
        source: 'manual',
        syncStatus: 'manual',
        statusText: 'Manual · Updated locally',
        updatedAt: nowIso,
        history,
        historyEntries,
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
    pointsExpiry: draft.pointsExpiry,
    expiryConfirmed: Boolean(draft.expiryDate || draft.pointsExpiry),
    source: 'manual',
    syncStatus: 'manual',
    statusText: 'Manual · Saved locally',
    updatedAt: nowIso,
    history: [draft.balance],
    historyEntries: appendBalanceHistoryEntry(undefined, draft.balance, nowIso),
  };

  return {
    accounts: [created, ...accounts],
    saved: created,
  };
}

export function resolveManualProgram(
  input: Pick<ManualAccountInput, 'programName' | 'providerId' | 'category'>,
) {
  const inferred = inferProviderAndCategory(input.programName);
  return {
    providerId:
      input.providerId && input.providerId !== 'custom'
        ? input.providerId
        : inferred.providerId,
    category:
      input.category && input.category !== 'other'
        ? input.category
        : inferred.category,
  };
}

export function applySaveManualAccount(
  prevState: PersistedWalletState,
  input: ManualAccountInput,
  nowIso: string = new Date().toISOString(),
): { nextState: PersistedWalletState; saved: RewardAccount } {
  const { providerId, category } = resolveManualProgram(input);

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
      pointsExpiry: input.pointsExpiry,
    },
    nowIso,
  );

  return {
    nextState: {
      ...prevState,
      hasCompletedOnboarding: true,
      personalAccounts: result.accounts,
    },
    saved: result.saved,
  };
}

export function deletePersonalAccount(
  accounts: RewardAccount[],
  accountId: string,
): RewardAccount[] {
  return accounts.filter((acc) => acc.id !== accountId);
}

export interface ScopedWalletSnapshot {
  activeUserId: string | null;
  hydratedUserId: string | null;
  state: PersistedWalletState | null;
}

/**
 * Coordinates fail-closed, race-safe hydration and owner-scoped writes across sign-in,
 * sign-out, and account switches.
 */
export class ScopedWalletSessionCoordinator {
  private activeUserId: string | null = null;
  private hydratedUserId: string | null = null;
  private hydrationSeq = 0;
  private state: PersistedWalletState | null = null;
  private readonly pausedOwners = new Set<string>();
  private readonly store: KeyValueStore;
  private readonly queue: ReturnType<typeof createScopedPersistenceQueue>;

  constructor(
    store: KeyValueStore,
    onWriteError?: (error: string | null) => void,
  ) {
    this.store = store;
    this.queue = createScopedPersistenceQueue(store, onWriteError);
  }

  getSnapshot(): ScopedWalletSnapshot {
    return {
      activeUserId: this.activeUserId,
      hydratedUserId: this.hydratedUserId,
      state: this.state,
    };
  }

  pauseWritesForDeletion(ownerId: string): void {
    this.pausedOwners.add(ownerId);
  }

  resumeWritesAfterDeletionAttempt(ownerId: string): void {
    this.pausedOwners.delete(ownerId);
  }

  setAuthenticatedUser(userId: string | null): {
    changed: boolean;
    snapshot: ScopedWalletSnapshot;
  } {
    const nextUserId = normalizeOwnerUserId(userId);
    if (nextUserId === this.activeUserId) {
      return { changed: false, snapshot: this.getSnapshot() };
    }

    this.hydrationSeq += 1;
    this.activeUserId = nextUserId;
    this.hydratedUserId = null;
    this.state = nextUserId ? createDefaultUserWalletState(nextUserId) : null;

    return { changed: true, snapshot: this.getSnapshot() };
  }

  async hydrateActiveUser(): Promise<
    LoadWalletResult & { snapshot: ScopedWalletSnapshot }
  > {
    const seq = this.hydrationSeq;
    const targetUserId = this.activeUserId;

    if (!targetUserId) {
      return {
        state: {
          version: 2,
          ownerUserId: '',
          hasCompletedOnboarding: false,
          personalAccounts: [],
          settings: { ...DEFAULT_SETTINGS },
          savedFeedIds: [],
        },
        ok: false,
        stale: true,
        snapshot: this.getSnapshot(),
      };
    }

    const result = await loadUserWalletStateWithStore(targetUserId, this.store);

    if (seq !== this.hydrationSeq || this.activeUserId !== targetUserId) {
      return {
        ...result,
        ok: false,
        stale: true,
        snapshot: this.getSnapshot(),
      };
    }

    this.state = result.state;
    this.hydratedUserId = targetUserId;

    return {
      ...result,
      stale: false,
      snapshot: this.getSnapshot(),
    };
  }

  commitForActiveUser(
    expectedUserId: string | null,
    updater: (prev: PersistedWalletState) => PersistedWalletState,
  ):
    | {
        ok: true;
        state: PersistedWalletState;
        writePromise: Promise<SaveWalletResult>;
      }
    | { ok: false; error: string } {
    const normalizedExpected = normalizeOwnerUserId(expectedUserId);
    if (
      !this.activeUserId ||
      !normalizedExpected ||
      this.activeUserId !== normalizedExpected ||
      this.pausedOwners.has(normalizedExpected) ||
      this.hydratedUserId !== this.activeUserId ||
      !this.state ||
      this.state.ownerUserId !== this.activeUserId
    ) {
      return {
        ok: false,
        error: 'Wallet is not ready for the active authenticated user.',
      };
    }

    const nextRaw = updater(this.state);
    const nextState: PersistedWalletState = {
      ...nextRaw,
      version: 2,
      ownerUserId: this.activeUserId,
    };

    this.state = nextState;
    const writePromise = this.queue.enqueue(this.activeUserId, nextState);
    return { ok: true, state: nextState, writePromise };
  }

  flushWrites(): Promise<SaveWalletResult> {
    return this.queue.flush();
  }
}
