import type { KeyValueStore } from './walletStore';
import {
  type CloudAccountRow,
  type CloudBalanceHistoryRow,
  type CloudExpiryRow,
  type CloudProfileRow,
  type CloudSnapshot,
  mapFullAccountWriteArgs,
  mapInitialAccountArgs,
  mapPartnerObservationArgs,
  mapProfileWriteArgs,
  parseCloudSnapshot,
  resolvePartnerBalanceObservation,
} from './partnerBalanceObservation';
import type {
  AppSettings,
  PendingWalletRemoval,
  RewardAccount,
} from '../types/wallet';
import { parseCalendarDate } from '../utils/dates';

export const WALLET_CLOUD_NOTICE =
  'LibreMiles can keep a cloud copy of this account’s balances, tiers, expiry dates, balance history, and wallet profile. It does not upload loyalty passwords, OTPs, cookies, member IDs, session tokens, notes, or Feed data. A linked membership may store a private verifier so another device can match the same membership. Restore never returns that verifier.';

const CLOUD_KEY_PREFIX = 'libremiles.wallet.cloud.v1:';
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SETTLED_ENTRIES = 100;

export interface CloudRpcError {
  code?: string;
  message: string;
}

export interface CloudWalletTransport {
  restore(
    ownerId: string,
  ): Promise<{ data: unknown; error: CloudRpcError | null }>;
  writeAccount(
    args: Record<string, unknown>,
  ): Promise<{ data: unknown; error: CloudRpcError | null }>;
  writeProfile?(
    args: Record<string, unknown>,
  ): Promise<{ data: unknown; error: CloudRpcError | null }>;
  deleteAccount?(
    args: Record<string, unknown>,
  ): Promise<{ data: unknown; error: CloudRpcError | null }>;
}

export interface CloudBalanceJob {
  kind?: 'partner_balance';
  id: string;
  localAccountId: string;
  remoteAccountId: string;
  accountName: string;
  provider: RewardAccount['providerId'];
  category: RewardAccount['category'];
  unit: string;
  tier: string | null;
  balance: number;
  expiryDate?: string;
  pointsExpiry?: { amount: number; month: number; year: number };
  enrichmentOnly?: boolean;
  observedAt: string;
  enqueuedAt: string;
  attempts: number;
  lastError: string | null;
}

export interface CloudAccountUpsertJob {
  kind: 'account_upsert';
  id: string;
  localAccountId: string;
  remoteAccountId: string;
  expectedRevision: number;
  account: RewardAccount;
  /** Optional explicit last_partner_sync_at (never restamped on enrichment or retry). */
  preserveLastPartnerSyncAt?: string | null;
  enqueuedAt: string;
  attempts: number;
  lastError: string | null;
}

export interface CloudAccountDeleteJob {
  kind: 'account_delete';
  id: string;
  localAccountId: string;
  remoteAccountId: string;
  expectedRevision: number | null;
  enqueuedAt: string;
  attempts: number;
  lastError: string | null;
}

export interface CloudProfileJob {
  kind: 'profile_update';
  id: string;
  expectedRevision: number;
  settings: AppSettings;
  enqueuedAt: string;
  attempts: number;
  lastError: string | null;
}

export type CloudOutboxJob =
  | CloudBalanceJob
  | CloudAccountUpsertJob
  | CloudAccountDeleteJob
  | CloudProfileJob;

export type CloudConflict =
  | {
      id: string;
      kind: 'partner_already_connected';
      title: string;
      message: string;
    }
  | {
      id: string;
      kind: 'account_upsert';
      localAccountId: string;
      remoteAccountId: string;
      title: string;
      message: string;
      attemptedAccount: RewardAccount;
      cloudAccount: CloudAccountRow;
      detectedAt: string;
    }
  | {
      id: string;
      kind: 'profile_update';
      title: string;
      message: string;
      attemptedSettings: AppSettings;
      cloudProfile: CloudProfileRow;
      detectedAt: string;
    }
  | {
      id: string;
      kind: 'account_delete';
      localAccountId: string;
      remoteAccountId: string;
      title: string;
      message: string;
      cloudAccount: CloudAccountRow;
      detectedAt: string;
    };

export interface CloudJobOutcome {
  jobId: string;
  remoteAccountId: string;
  applied: boolean;
  reason:
    | 'newer'
    | 'older_or_equal'
    | 'tombstone'
    | 'manual_ambiguous'
    | 'invalid'
    | 'future'
    | 'rpc_error'
    | 'conflict'
    | 'missing'
    | 'fenced';
  error: string | null;
}

interface CloudOwnerState {
  noticeAcceptedAt: string | null;
  restoredAt: string | null;
  restoreError: string | null;
  lastSyncedAt: string | null;
  lastErrorCode: string | null;
  remoteIds: Record<string, string>;
  profile: CloudProfileRow | null;
  accounts: Record<string, CloudAccountRow>;
  expiries: CloudExpiryRow[];
  balanceHistory: CloudBalanceHistoryRow[];
  jobs: CloudOutboxJob[];
  conflicts: CloudConflict[];
  settled: CloudJobOutcome[];
}

export interface CloudWalletStatus {
  noticeAcceptedAt: string | null;
  restoredAt: string | null;
  restoreError: string | null;
  lastSyncedAt: string | null;
  lastErrorCode: string | null;
  pendingCount: number;
  conflicts: CloudConflict[];
}

export interface CloudWalletRunResult {
  ok: boolean;
  error: string | null;
  errorCode: string | null;
  restored: boolean;
  fenced?: boolean;
  snapshot: CloudSnapshot | null;
  remoteIds: Record<string, string>;
  pendingLocalAccountIds: string[];
  pendingDeleteRemoteAccountIds?: string[];
  completedWalletRemovalIds?: string[];
  hasPendingProfile: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  conflicts: CloudConflict[];
  outcomes: CloudJobOutcome[];
}

export interface RunCloudWalletOptions {
  isCurrentSession?: () => boolean;
  walletRemovals?: PendingWalletRemoval[];
}

// Per-owner mutex serializing read-modify-write cycles on persisted cloud state.
const ownerLocks = new Map<string, Promise<unknown>>();
const erasedOwnersByStore = new WeakMap<KeyValueStore, Set<string>>();

function withOwnerLock<T>(ownerId: string, fn: () => Promise<T>): Promise<T> {
  const key = ownerKey(ownerId);
  const previous = ownerLocks.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(fn);
  ownerLocks.set(key, next);
  return next.finally(() => {
    if (ownerLocks.get(key) === next) {
      ownerLocks.delete(key);
    }
  });
}

function ownerKey(ownerId: string): string {
  return `${CLOUD_KEY_PREFIX}${encodeURIComponent(ownerId)}`;
}

export function clearLocalOwnerCloudState(
  store: KeyValueStore & { removeItem(key: string): Promise<void> },
  ownerId: string,
): Promise<void> {
  return withOwnerLock(ownerId, () => store.removeItem(ownerKey(ownerId)));
}

export async function eraseDeletedOwnerCloudState(
  store: KeyValueStore & { removeItem(key: string): Promise<void> },
  ownerId: string,
): Promise<void> {
  let erased = erasedOwnersByStore.get(store);
  if (!erased) {
    erased = new Set<string>();
    erasedOwnersByStore.set(store, erased);
  }
  // Fence new writes before waiting for any already-running owner operations.
  erased.add(ownerId);
  await clearLocalOwnerCloudState(store, ownerId);
}

function emptyState(): CloudOwnerState {
  return {
    noticeAcceptedAt: null,
    restoredAt: null,
    restoreError: null,
    lastSyncedAt: null,
    lastErrorCode: null,
    remoteIds: {},
    profile: null,
    accounts: {},
    expiries: [],
    balanceHistory: [],
    jobs: [],
    conflicts: [],
    settled: [],
  };
}

function jobKind(
  job: CloudOutboxJob,
): 'partner_balance' | 'account_upsert' | 'account_delete' | 'profile_update' {
  return job.kind ?? 'partner_balance';
}

function jobRemoteAccountId(job: CloudOutboxJob): string {
  if (job.kind === 'profile_update') return 'profile';
  return job.remoteAccountId;
}

function isCloudJob(job: unknown): job is CloudOutboxJob {
  if (!job || typeof job !== 'object') return false;
  const kind = (job as { kind?: unknown }).kind;
  return (
    kind === undefined ||
    kind === 'partner_balance' ||
    kind === 'account_upsert' ||
    kind === 'account_delete' ||
    kind === 'profile_update'
  );
}

function isCloudConflict(conflict: unknown): conflict is CloudConflict {
  if (!conflict || typeof conflict !== 'object') return false;
  const kind = (conflict as { kind?: unknown }).kind;
  return (
    kind === 'account_upsert' ||
    kind === 'account_delete' ||
    kind === 'profile_update' ||
    kind === 'partner_already_connected'
  );
}

function sanitizeAccountForOutbox(account: RewardAccount): RewardAccount {
  // Never store private fields in the durable cloud outbox payload.
  const {
    syncMemberKey: _syncMemberKey,
    enrolledMemberKey: _enrolledMemberKey,
    membershipEnrolled: _membershipEnrolled,
    pendingMembershipEnrollmentAt: _pendingMembershipEnrollmentAt,
    membershipId: _membershipId,
    batches,
    ...rest
  } = account;
  return {
    ...rest,
    batches: batches?.map(({ note: _note, ...batch }) => batch),
  };
}

function isRevisionConflict(error: CloudRpcError | null): boolean {
  if (!error) return false;
  return (
    error.code === '40001' ||
    error.message.includes('wallet revision conflict') ||
    error.message.includes('wallet account deleted')
  );
}

function isMissingAccountError(error: CloudRpcError | null): boolean {
  if (!error) return false;
  return (
    error.code === 'P0002' || error.message.includes('wallet account not found')
  );
}

async function loadState(
  store: KeyValueStore,
  ownerId: string,
): Promise<
  { ok: true; state: CloudOwnerState } | { ok: false; error: string }
> {
  if (erasedOwnersByStore.get(store)?.has(ownerId)) {
    return { ok: false, error: 'This LibreMiles account has been deleted.' };
  }
  try {
    const raw = await store.getItem(ownerKey(ownerId));
    if (!raw) return { ok: true, state: emptyState() };
    const parsed = JSON.parse(raw) as Partial<CloudOwnerState>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !parsed.remoteIds ||
      !Array.isArray(parsed.jobs)
    ) {
      return {
        ok: false,
        error: 'Cloud wallet data for this account could not be read.',
      };
    }
    return {
      ok: true,
      state: {
        noticeAcceptedAt:
          typeof parsed.noticeAcceptedAt === 'string'
            ? parsed.noticeAcceptedAt
            : null,
        restoredAt:
          typeof parsed.restoredAt === 'string' ? parsed.restoredAt : null,
        restoreError:
          typeof parsed.restoreError === 'string' ? parsed.restoreError : null,
        lastSyncedAt:
          typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
        lastErrorCode:
          typeof parsed.lastErrorCode === 'string'
            ? parsed.lastErrorCode
            : null,
        remoteIds: parsed.remoteIds,
        profile:
          parsed.profile && typeof parsed.profile === 'object'
            ? parsed.profile
            : null,
        accounts:
          parsed.accounts && typeof parsed.accounts === 'object'
            ? parsed.accounts
            : {},
        expiries: Array.isArray(parsed.expiries) ? parsed.expiries : [],
        balanceHistory: Array.isArray(parsed.balanceHistory)
          ? parsed.balanceHistory
          : [],
        jobs: parsed.jobs.filter(isCloudJob),
        conflicts: Array.isArray(parsed.conflicts)
          ? parsed.conflicts.filter(isCloudConflict)
          : [],
        settled: Array.isArray(parsed.settled) ? parsed.settled : [],
      },
    };
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'Cloud wallet data for this account could not be read.';
    return { ok: false, error: message };
  }
}

async function saveState(
  store: KeyValueStore,
  ownerId: string,
  state: CloudOwnerState,
): Promise<void> {
  if (state.settled.length > MAX_SETTLED_ENTRIES) {
    state.settled = state.settled.slice(-MAX_SETTLED_ENTRIES);
  }
  await store.setItem(ownerKey(ownerId), JSON.stringify(state));
}

function stateToSnapshot(
  ownerId: string,
  state: CloudOwnerState,
): CloudSnapshot {
  return {
    ownerId,
    profile: state.profile,
    accounts: Object.values(state.accounts),
    expiries: state.expiries,
    balanceHistory: state.balanceHistory,
  };
}

function applySnapshotToState(
  state: CloudOwnerState,
  snapshot: CloudSnapshot,
): void {
  const nextAccounts: Record<string, CloudAccountRow> = {};
  for (const account of snapshot.accounts) {
    nextAccounts[account.id] = account;
  }
  state.profile = snapshot.profile;
  state.accounts = nextAccounts;
  state.expiries = snapshot.expiries;
  state.balanceHistory = snapshot.balanceHistory;
  bindRestoredRemoteIds(state);
}

// wallet_write_account returns the committed row and *all* its expiry/history rows.
// Never reconcile a just-written account against children from the pre-write restore.
function applyAccountWriteSnapshot(
  state: CloudOwnerState,
  ownerId: string,
  accountId: string,
  data: unknown,
): boolean {
  if (!data || typeof data !== 'object') return false;
  const response = data as Record<string, unknown>;
  if (
    !Array.isArray(response.expiries) ||
    !Array.isArray(response.balance_history)
  )
    return false;
  const parsed = parseCloudSnapshot(
    {
      owner_id: ownerId,
      accounts: [response.account],
      expiries: response.expiries,
      balance_history: response.balance_history,
    },
    ownerId,
  );
  if (!parsed.ok) return false;
  const {
    accounts: [account],
    expiries,
    balanceHistory,
  } = parsed.snapshot;
  if (
    !account ||
    account.id !== accountId ||
    account.ownerId !== ownerId ||
    [...expiries, ...balanceHistory].some(
      (row) => row.accountId !== accountId || row.ownerId !== ownerId,
    )
  )
    return false;

  // The account write reply may omit the enrollment flag provided by Wallet restore.
  const returnedAccount = response.account as Record<string, unknown>;
  if (typeof returnedAccount.membership_enrolled !== 'boolean') {
    account.membershipEnrolled =
      state.accounts[accountId]?.membershipEnrolled === true;
  }
  state.accounts[accountId] = account;
  state.expiries = [
    ...state.expiries.filter((row) => row.accountId !== accountId),
    ...expiries,
  ];
  state.balanceHistory = [
    ...state.balanceHistory.filter((row) => row.accountId !== accountId),
    ...balanceHistory,
  ];
  return true;
}

function bindRestoredRemoteIds(state: CloudOwnerState): void {
  for (const account of Object.values(state.accounts)) {
    if (account.tombstoneAt) continue;
    state.remoteIds[`cloud-${account.id}`] = account.id;
  }
}

async function getOrCreateRemoteId(
  state: CloudOwnerState,
  localAccountId: string,
  randomUuid: () => string,
  replaceTombstoned = false,
  successorId?: (predecessor: string) => Promise<string>,
): Promise<
  { ok: true; remoteAccountId: string } | { ok: false; error: string }
> {
  const restoredId = localAccountId.startsWith('cloud-')
    ? localAccountId.slice(6)
    : '';
  const existing =
    state.remoteIds[localAccountId] ??
    (UUID_RE.test(restoredId) ? restoredId : undefined);
  if (
    existing &&
    !(replaceTombstoned && state.accounts[existing]?.tombstoneAt)
  ) {
    return { ok: true, remoteAccountId: existing };
  }
  let created = existing ?? randomUuid();
  if (existing && replaceTombstoned) {
    const visited = new Set<string>();
    while (state.accounts[created]?.tombstoneAt) {
      if (!successorId || visited.has(created)) {
        return {
          ok: false,
          error: 'Cloud wallet could not assign a replacement account id.',
        };
      }
      visited.add(created);
      created = await successorId(created);
    }
  }
  if (!UUID_RE.test(created)) {
    return {
      ok: false,
      error: 'Cloud wallet could not assign a stable account id.',
    };
  }
  state.remoteIds[localAccountId] = created;
  return { ok: true, remoteAccountId: created };
}

function pendingSets(
  jobs: CloudOutboxJob[],
  conflicts: CloudConflict[],
): {
  pendingLocalAccountIds: string[];
  pendingDeleteRemoteAccountIds: string[];
  hasPendingProfile: boolean;
} {
  const ids = new Set<string>();
  let hasPendingProfile = false;
  for (const job of jobs) {
    if (job.kind === 'profile_update') {
      hasPendingProfile = true;
    } else {
      ids.add(job.localAccountId);
    }
  }
  const pendingDeleteRemoteAccountIds = new Set<string>();
  for (const item of [...jobs, ...conflicts]) {
    if (item.kind === 'account_delete')
      pendingDeleteRemoteAccountIds.add(item.remoteAccountId);
  }
  return {
    pendingLocalAccountIds: Array.from(ids),
    pendingDeleteRemoteAccountIds: [...pendingDeleteRemoteAccountIds],
    hasPendingProfile,
  };
}

export async function getCloudWalletStatus(
  store: KeyValueStore,
  ownerId: string,
): Promise<
  { ok: true; status: CloudWalletStatus } | { ok: false; error: string }
> {
  return withOwnerLock(ownerId, async () => {
    const loaded = await loadState(store, ownerId);
    if (!loaded.ok) return loaded;
    return {
      ok: true,
      status: {
        noticeAcceptedAt: loaded.state.noticeAcceptedAt,
        restoredAt: loaded.state.restoredAt,
        restoreError: loaded.state.restoreError,
        lastSyncedAt: loaded.state.lastSyncedAt,
        lastErrorCode: loaded.state.lastErrorCode,
        pendingCount: loaded.state.jobs.length,
        conflicts: loaded.state.conflicts,
      },
    };
  });
}

export async function acceptCloudWalletNotice(
  store: KeyValueStore,
  ownerId: string,
  acceptedAt: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return withOwnerLock(ownerId, async () => {
    const loaded = await loadState(store, ownerId);
    if (!loaded.ok) return loaded;
    loaded.state.noticeAcceptedAt = acceptedAt;
    await saveState(store, ownerId, loaded.state);
    return { ok: true };
  });
}

// Relinking can only use an existing mapping. Do not allocate a replacement ID.
export async function getExistingCloudAccountMapping(
  store: KeyValueStore,
  ownerId: string,
  localAccountId: string,
): Promise<string | undefined> {
  return withOwnerLock(ownerId, async () => {
    const loaded = await loadState(store, ownerId);
    if (!loaded.ok || !loaded.state.noticeAcceptedAt) return undefined;
    return loaded.state.remoteIds[localAccountId];
  });
}

export async function remoteIdForLocalAccount(
  store: KeyValueStore,
  ownerId: string,
  localAccountId: string,
  randomUuid: () => string,
): Promise<
  { ok: true; remoteAccountId: string } | { ok: false; error: string }
> {
  return withOwnerLock(ownerId, async () => {
    const loaded = await loadState(store, ownerId);
    if (!loaded.ok) return loaded;
    if (!loaded.state.noticeAcceptedAt) {
      return {
        ok: false,
        error: 'Cloud wallet notice has not been accepted for this account.',
      };
    }
    const resolved = await getOrCreateRemoteId(
      loaded.state,
      localAccountId,
      randomUuid,
    );
    if (!resolved.ok) return resolved;
    await saveState(store, ownerId, loaded.state);
    return resolved;
  });
}

export async function enqueueCloudBalanceObservation(
  store: KeyValueStore,
  ownerId: string,
  input: {
    localAccountId: string;
    accountName: string;
    provider: RewardAccount['providerId'];
    category: RewardAccount['category'];
    unit: string;
    tier?: string | null;
    balance: number;
    expiryDate?: string;
    pointsExpiry?: { amount: number; month: number; year: number };
    enrichmentOnly?: boolean;
    observedAt: string;
    enqueuedAt: string;
    replaceTombstonedRemoteId?: boolean;
    successorId?: (predecessor: string) => Promise<string>;
  },
  randomUuid: () => string,
): Promise<{ ok: true; job: CloudBalanceJob } | { ok: false; error: string }> {
  return withOwnerLock(ownerId, async () => {
    const loaded = await loadState(store, ownerId);
    if (!loaded.ok) return loaded;
    if (!loaded.state.noticeAcceptedAt) {
      return {
        ok: false,
        error: 'Cloud wallet notice has not been accepted for this account.',
      };
    }
    const remote = await getOrCreateRemoteId(
      loaded.state,
      input.localAccountId,
      randomUuid,
      Boolean(input.replaceTombstonedRemoteId),
      input.successorId,
    );
    if (!remote.ok) return remote;
    const jobId = randomUuid();
    if (!UUID_RE.test(jobId)) {
      return {
        ok: false,
        error: 'Cloud wallet could not assign a stable queue id.',
      };
    }
    const job: CloudBalanceJob = {
      kind: 'partner_balance',
      id: jobId,
      localAccountId: input.localAccountId,
      remoteAccountId: remote.remoteAccountId,
      accountName: input.accountName,
      provider: input.provider,
      category: input.category,
      unit: input.unit,
      tier: input.tier ?? null,
      balance: input.balance,
      expiryDate: input.expiryDate,
      pointsExpiry: input.pointsExpiry,
      enrichmentOnly: input.enrichmentOnly,
      observedAt: input.observedAt,
      enqueuedAt: input.enqueuedAt,
      attempts: 0,
      lastError: null,
    };
    loaded.state.jobs.push(job);
    await saveState(store, ownerId, loaded.state);
    return { ok: true, job };
  });
}

export async function enqueueCloudAccountUpsert(
  store: KeyValueStore,
  ownerId: string,
  input: {
    localAccountId: string;
    account: RewardAccount;
    enqueuedAt: string;
    expectedRevision?: number;
    preserveLastPartnerSyncAt?: string | null;
    replaceTombstonedRemoteId?: boolean;
    successorId?: (predecessor: string) => Promise<string>;
  },
  randomUuid: () => string,
): Promise<
  { ok: true; job: CloudAccountUpsertJob } | { ok: false; error: string }
> {
  return withOwnerLock(ownerId, async () => {
    const loaded = await loadState(store, ownerId);
    if (!loaded.ok) return loaded;
    if (!loaded.state.noticeAcceptedAt) {
      return {
        ok: false,
        error: 'Cloud wallet notice has not been accepted for this account.',
      };
    }
    const remote = await getOrCreateRemoteId(
      loaded.state,
      input.localAccountId,
      randomUuid,
      Boolean(input.replaceTombstonedRemoteId),
      input.successorId,
    );
    if (!remote.ok) return remote;
    const jobId = randomUuid();
    if (!UUID_RE.test(jobId)) {
      return {
        ok: false,
        error: 'Cloud wallet could not assign a stable queue id.',
      };
    }
    const known = loaded.state.accounts[remote.remoteAccountId];
    const expectedRevision =
      input.expectedRevision ?? (known ? known.revision : 0);
    const job: CloudAccountUpsertJob = {
      kind: 'account_upsert',
      id: jobId,
      localAccountId: input.localAccountId,
      remoteAccountId: remote.remoteAccountId,
      expectedRevision,
      account: sanitizeAccountForOutbox(input.account),
      preserveLastPartnerSyncAt: input.preserveLastPartnerSyncAt,
      enqueuedAt: input.enqueuedAt,
      attempts: 0,
      lastError: null,
    };
    loaded.state.jobs.push(job);
    await saveState(store, ownerId, loaded.state);
    return { ok: true, job };
  });
}

export async function enqueueCloudAccountDelete(
  store: KeyValueStore,
  ownerId: string,
  input: {
    localAccountId: string;
    enqueuedAt: string;
    expectedRevision?: number | null;
  },
  randomUuid: () => string,
): Promise<
  { ok: true; job: CloudAccountDeleteJob } | { ok: false; error: string }
> {
  return withOwnerLock(ownerId, async () => {
    const loaded = await loadState(store, ownerId);
    if (!loaded.ok) return loaded;
    if (!loaded.state.noticeAcceptedAt) {
      return {
        ok: false,
        error: 'Cloud wallet notice has not been accepted for this account.',
      };
    }
    const remote = await getOrCreateRemoteId(
      loaded.state,
      input.localAccountId,
      randomUuid,
    );
    if (!remote.ok) return remote;
    const jobId = randomUuid();
    if (!UUID_RE.test(jobId)) {
      return {
        ok: false,
        error: 'Cloud wallet could not assign a stable queue id.',
      };
    }
    const known = loaded.state.accounts[remote.remoteAccountId];
    const expectedRevision =
      input.expectedRevision !== undefined
        ? input.expectedRevision
        : known
          ? known.revision
          : null;
    const job: CloudAccountDeleteJob = {
      kind: 'account_delete',
      id: jobId,
      localAccountId: input.localAccountId,
      remoteAccountId: remote.remoteAccountId,
      expectedRevision,
      enqueuedAt: input.enqueuedAt,
      attempts: 0,
      lastError: null,
    };
    loaded.state.jobs.push(job);
    await saveState(store, ownerId, loaded.state);
    return { ok: true, job };
  });
}

export async function enqueueCloudProfileUpdate(
  store: KeyValueStore,
  ownerId: string,
  input: {
    settings: AppSettings;
    enqueuedAt: string;
    expectedRevision?: number;
  },
  randomUuid: () => string,
): Promise<{ ok: true; job: CloudProfileJob } | { ok: false; error: string }> {
  return withOwnerLock(ownerId, async () => {
    const loaded = await loadState(store, ownerId);
    if (!loaded.ok) return loaded;
    if (!loaded.state.noticeAcceptedAt) {
      return {
        ok: false,
        error: 'Cloud wallet notice has not been accepted for this account.',
      };
    }
    const jobId = randomUuid();
    if (!UUID_RE.test(jobId)) {
      return {
        ok: false,
        error: 'Cloud wallet could not assign a stable queue id.',
      };
    }
    const pending = loaded.state.jobs.find(
      (job): job is CloudProfileJob => job.kind === 'profile_update',
    );
    const expectedRevision =
      input.expectedRevision ??
      pending?.expectedRevision ??
      (loaded.state.profile ? loaded.state.profile.revision : 0);
    const job: CloudProfileJob = {
      kind: 'profile_update',
      id: jobId,
      expectedRevision,
      settings: { ...input.settings },
      enqueuedAt: input.enqueuedAt,
      attempts: 0,
      lastError: null,
    };
    loaded.state.jobs = loaded.state.jobs.filter(
      (item) => item.kind !== 'profile_update',
    );
    loaded.state.jobs.push(job);
    await saveState(store, ownerId, loaded.state);
    return { ok: true, job };
  });
}

/**
 * Queues existing local accounts that are absent from the restored cloud snapshot.
 * Never runs before notice acceptance AND a successful initial restore.
 */
export async function enqueueMissingLocalAccounts(
  store: KeyValueStore,
  ownerId: string,
  localAccounts: RewardAccount[],
  enqueuedAt: string,
  randomUuid: () => string,
  reconnectedAccountIds: ReadonlySet<string> = new Set(),
  successorId?: (predecessor: string) => Promise<string>,
): Promise<{ ok: true; enqueuedCount: number } | { ok: false; error: string }> {
  return withOwnerLock(ownerId, async () => {
    const loaded = await loadState(store, ownerId);
    if (!loaded.ok) return loaded;
    if (!loaded.state.noticeAcceptedAt) {
      return {
        ok: false,
        error: 'Cloud wallet notice has not been accepted for this account.',
      };
    }
    if (!loaded.state.restoredAt) {
      return {
        ok: false,
        error: 'Cloud wallet must restore before importing local accounts.',
      };
    }
    const queuedLocalIds = new Set(
      loaded.state.jobs
        .filter(
          (job): job is Exclude<CloudOutboxJob, CloudProfileJob> =>
            job.kind !== 'profile_update',
        )
        .map((job) => job.localAccountId),
    );
    let enqueuedCount = 0;
    let reboundCloudCopy = false;
    for (const account of localAccounts) {
      if (account.source === 'demo') continue;
      if (queuedLocalIds.has(account.id)) continue;
      if (
        account.id.startsWith('cloud-') &&
        !reconnectedAccountIds.has(account.id)
      ) {
        const restoredRemoteId = account.id.slice('cloud-'.length);
        if (
          UUID_RE.test(restoredRemoteId) &&
          loaded.state.accounts[restoredRemoteId]
        ) {
          if (loaded.state.remoteIds[account.id] !== restoredRemoteId) {
            loaded.state.remoteIds[account.id] = restoredRemoteId;
            reboundCloudCopy = true;
          }
          continue;
        }
      }
      const remote = await getOrCreateRemoteId(
        loaded.state,
        account.id,
        randomUuid,
        reconnectedAccountIds.has(account.id),
        successorId,
      );
      if (!remote.ok) return remote;
      // Skip if already present in cloud (active OR tombstoned).
      if (loaded.state.accounts[remote.remoteAccountId]) continue;
      const jobId = randomUuid();
      if (!UUID_RE.test(jobId)) {
        return {
          ok: false,
          error: 'Cloud wallet could not assign a stable queue id.',
        };
      }
      loaded.state.jobs.push({
        kind: 'account_upsert',
        id: jobId,
        localAccountId: account.id,
        remoteAccountId: remote.remoteAccountId,
        expectedRevision: 0,
        account: sanitizeAccountForOutbox(account),
        enqueuedAt,
        attempts: 0,
        lastError: null,
      });
      queuedLocalIds.add(account.id);
      enqueuedCount += 1;
    }
    if (enqueuedCount > 0 || reboundCloudCopy) {
      await saveState(store, ownerId, loaded.state);
    }
    return { ok: true, enqueuedCount };
  });
}

export async function reapplyCloudConflict(
  store: KeyValueStore,
  ownerId: string,
  conflictId: string,
  enqueuedAt: string,
  randomUuid: () => string,
): Promise<
  { ok: true; conflict: CloudConflict } | { ok: false; error: string }
> {
  return withOwnerLock(ownerId, async () => {
    const loaded = await loadState(store, ownerId);
    if (!loaded.ok) return loaded;
    const index = loaded.state.conflicts.findIndex((c) => c.id === conflictId);
    if (index === -1) {
      return { ok: false, error: 'Cloud wallet conflict was not found.' };
    }
    const conflict = loaded.state.conflicts[index]!;
    if (conflict.kind === 'partner_already_connected') {
      return {
        ok: false,
        error:
          'A different synced membership cannot replace the one in your Wallet.',
      };
    }
    const jobId = randomUuid();
    if (!UUID_RE.test(jobId)) {
      return {
        ok: false,
        error: 'Cloud wallet could not assign a stable queue id.',
      };
    }

    if (conflict.kind === 'account_upsert') {
      const current = loaded.state.accounts[conflict.remoteAccountId];
      if (!current || current.tombstoneAt) {
        return {
          ok: false,
          error:
            'This account was deleted in the cloud and cannot be reapplied.',
        };
      }
      loaded.state.jobs.push({
        kind: 'account_upsert',
        id: jobId,
        localAccountId: conflict.localAccountId,
        remoteAccountId: conflict.remoteAccountId,
        expectedRevision: current.revision,
        account: sanitizeAccountForOutbox(conflict.attemptedAccount),
        enqueuedAt,
        attempts: 0,
        lastError: null,
      });
    } else if (conflict.kind === 'profile_update') {
      loaded.state.jobs = loaded.state.jobs.filter(
        (job) => job.kind !== 'profile_update',
      );
      loaded.state.jobs.push({
        kind: 'profile_update',
        id: jobId,
        expectedRevision:
          loaded.state.profile?.revision ?? conflict.cloudProfile.revision,
        settings: { ...conflict.attemptedSettings },
        enqueuedAt,
        attempts: 0,
        lastError: null,
      });
    } else if (conflict.kind === 'account_delete') {
      const current = loaded.state.accounts[conflict.remoteAccountId];
      if (!current || current.tombstoneAt) {
        loaded.state.conflicts.splice(index, 1);
        await saveState(store, ownerId, loaded.state);
        return { ok: true, conflict };
      }
      loaded.state.jobs.push({
        kind: 'account_delete',
        id: jobId,
        localAccountId: conflict.localAccountId,
        remoteAccountId: conflict.remoteAccountId,
        expectedRevision: current.revision,
        enqueuedAt,
        attempts: 0,
        lastError: null,
      });
    }

    loaded.state.conflicts.splice(index, 1);
    await saveState(store, ownerId, loaded.state);
    return { ok: true, conflict };
  });
}

export async function dismissCloudConflict(
  store: KeyValueStore,
  ownerId: string,
  conflictId: string,
): Promise<
  { ok: true; conflict?: CloudConflict } | { ok: false; error: string }
> {
  return withOwnerLock(ownerId, async () => {
    const loaded = await loadState(store, ownerId);
    if (!loaded.ok) return loaded;
    const conflict = loaded.state.conflicts.find((c) => c.id === conflictId);
    loaded.state.conflicts = loaded.state.conflicts.filter(
      (c) => c.id !== conflictId,
    );
    await saveState(store, ownerId, loaded.state);
    return { ok: true, conflict };
  });
}

function initialAccount(job: CloudBalanceJob): RewardAccount {
  return {
    id: job.localAccountId,
    programName: job.accountName,
    providerId: job.provider,
    category: job.category,
    balance: job.balance,
    unit: job.unit,
    expiryDate: job.expiryDate ?? null,
    expiryConfirmed: Boolean(job.expiryDate || job.pointsExpiry),
    pointsExpiry: job.pointsExpiry,
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced',
    updatedAt: job.observedAt,
    lastSyncedAt: job.observedAt,
    membershipTier: job.tier ?? undefined,
    historyEntries: [
      {
        balance: job.balance,
        date: job.observedAt.slice(0, 10),
        syncedAt: job.observedAt,
      },
    ],
  };
}

function sortJobsForReplay(jobs: CloudOutboxJob[]): CloudOutboxJob[] {
  return [...jobs].sort((a, b) => {
    const kindA = jobKind(a);
    const kindB = jobKind(b);
    if (kindA === 'partner_balance' && kindB === 'partner_balance') {
      const ba = a as CloudBalanceJob;
      const bb = b as CloudBalanceJob;
      if (ba.remoteAccountId !== bb.remoteAccountId)
        return ba.remoteAccountId < bb.remoteAccountId ? -1 : 1;
      return ba.observedAt < bb.observedAt
        ? -1
        : ba.observedAt > bb.observedAt
          ? 1
          : 0;
    }
    return a.enqueuedAt < b.enqueuedAt
      ? -1
      : a.enqueuedAt > b.enqueuedAt
        ? 1
        : 0;
  });
}

export async function runCloudWallet(
  store: KeyValueStore,
  transport: CloudWalletTransport,
  ownerId: string,
  nowMs: number,
  options?: RunCloudWalletOptions,
): Promise<CloudWalletRunResult> {
  const isCurrent = options?.isCurrentSession ?? (() => true);
  const fencedResult = (restored = false): CloudWalletRunResult => ({
    ok: false,
    error: 'Cloud wallet session changed.',
    errorCode: null,
    restored,
    fenced: true,
    snapshot: null,
    remoteIds: {},
    pendingLocalAccountIds: [],
    hasPendingProfile: false,
    pendingCount: 0,
    lastSyncedAt: null,
    conflicts: [],
    outcomes: [],
  });

  if (!isCurrent()) return fencedResult(false);

  return withOwnerLock(ownerId, async () => {
    if (!isCurrent()) return fencedResult(false);
    const loaded = await loadState(store, ownerId);
    if (!loaded.ok) {
      return {
        ok: false,
        error: loaded.error,
        errorCode: null,
        restored: false,
        snapshot: null,
        remoteIds: {},
        pendingLocalAccountIds: [],
        hasPendingProfile: false,
        pendingCount: 0,
        lastSyncedAt: null,
        conflicts: [],
        outcomes: [],
      };
    }
    const state = loaded.state;
    if (!state.noticeAcceptedAt) {
      return {
        ok: false,
        error: 'Cloud wallet notice has not been accepted for this account.',
        errorCode: null,
        restored: false,
        snapshot: null,
        remoteIds: state.remoteIds,
        ...pendingSets(state.jobs, state.conflicts),
        pendingCount: state.jobs.length,
        lastSyncedAt: state.lastSyncedAt,
        conflicts: state.conflicts,
        outcomes: [],
      };
    }

    // Always refresh before replay so deletions or edits on another device are respected.
    const restored = await transport.restore(ownerId);
    if (!isCurrent()) return fencedResult(false);
    if (restored.error) {
      state.restoreError = restored.error.message;
      state.lastErrorCode = restored.error.code ?? null;
      await saveState(store, ownerId, state);
      return {
        ok: false,
        error: restored.error.message,
        errorCode: restored.error.code ?? null,
        restored: false,
        snapshot: null,
        remoteIds: state.remoteIds,
        ...pendingSets(state.jobs, state.conflicts),
        pendingCount: state.jobs.length,
        lastSyncedAt: state.lastSyncedAt,
        conflicts: state.conflicts,
        outcomes: [],
      };
    }
    const parsed = parseCloudSnapshot(restored.data, ownerId);
    if (!parsed.ok) {
      state.restoreError = parsed.error;
      state.lastErrorCode = null;
      await saveState(store, ownerId, state);
      return {
        ok: false,
        error: parsed.error,
        errorCode: null,
        restored: false,
        snapshot: null,
        remoteIds: state.remoteIds,
        ...pendingSets(state.jobs, state.conflicts),
        pendingCount: state.jobs.length,
        lastSyncedAt: state.lastSyncedAt,
        conflicts: state.conflicts,
        outcomes: [],
      };
    }
    applySnapshotToState(state, parsed.snapshot);
    const removals = (options?.walletRemovals ?? []).filter((removal) =>
      UUID_RE.test(removal.id),
    );
    for (const removal of removals) {
      const remoteAccountId = state.remoteIds[removal.accountId];
      if (!remoteAccountId) continue;
      // An upload queued before removal must not recreate the deleted account.
      state.jobs = state.jobs.filter(
        (job) =>
          job.kind === 'profile_update' ||
          job.kind === 'account_delete' ||
          job.remoteAccountId !== remoteAccountId ||
          job.enqueuedAt > removal.removedAt,
      );
      const pending = state.jobs.some(
        (job) =>
          job.kind === 'account_delete' &&
          job.remoteAccountId === remoteAccountId,
      );
      const conflicted = state.conflicts.some(
        (conflict) =>
          conflict.kind === 'account_delete' &&
          conflict.remoteAccountId === remoteAccountId,
      );
      if (
        pending ||
        conflicted ||
        !state.accounts[remoteAccountId] ||
        state.accounts[remoteAccountId].tombstoneAt
      )
        continue;
      state.jobs.push({
        kind: 'account_delete',
        id: removal.id,
        localAccountId: removal.accountId,
        remoteAccountId,
        expectedRevision: null,
        enqueuedAt: removal.removedAt,
        attempts: 0,
        lastError: null,
      });
    }
    state.restoredAt = new Date(nowMs).toISOString();
    state.restoreError = null;
    state.lastErrorCode = null;
    await saveState(store, ownerId, state);

    const outcomes: CloudJobOutcome[] = [];
    const jobs = sortJobsForReplay(state.jobs);
    const remaining = new Set(state.jobs.map((job) => job.id));
    const nowIso = new Date(nowMs).toISOString();

    const finishWithError = async (
      job: CloudOutboxJob,
      error: string,
      errorCode: string | null = null,
    ): Promise<CloudWalletRunResult> => {
      job.attempts += 1;
      job.lastError = error;
      state.restoreError = error;
      state.lastErrorCode = errorCode;
      const outcome: CloudJobOutcome = {
        jobId: job.id,
        remoteAccountId: jobRemoteAccountId(job),
        applied: false,
        reason: 'rpc_error',
        error,
      };
      outcomes.push(outcome);
      state.jobs = state.jobs
        .filter((item) => remaining.has(item.id))
        .map((item) => (item.id === job.id ? job : item));
      await saveState(store, ownerId, state);
      return {
        ok: false,
        error,
        errorCode,
        restored: true,
        snapshot: stateToSnapshot(ownerId, state),
        remoteIds: state.remoteIds,
        ...pendingSets(state.jobs, state.conflicts),
        pendingCount: state.jobs.length,
        lastSyncedAt: state.lastSyncedAt,
        conflicts: state.conflicts,
        outcomes,
      };
    };

    const refreshAfterConflict = async (): Promise<boolean> => {
      const refetched = await transport.restore(ownerId);
      if (!isCurrent()) return false;
      if (refetched.error) return false;
      const reparsed = parseCloudSnapshot(refetched.data, ownerId);
      if (!reparsed.ok) return false;
      applySnapshotToState(state, reparsed.snapshot);
      state.restoredAt = nowIso;
      return true;
    };

    const settleCompetingPartner = async (
      job: CloudBalanceJob | CloudAccountUpsertJob,
      provider: RewardAccount['providerId'],
    ): Promise<boolean> => {
      if (!(await refreshAfterConflict())) return false;
      const canonical = Object.values(state.accounts).find(
        (row) =>
          row.id !== job.remoteAccountId &&
          !row.tombstoneAt &&
          row.source === 'synced' &&
          row.provider === provider,
      );
      if (!canonical) return false;
      if (!state.conflicts.some((conflict) => conflict.id === job.id)) {
        state.conflicts.push({
          id: job.id,
          kind: 'partner_already_connected',
          title: canonical.accountName,
          message:
            'A synced membership for this partner is already in your Wallet. The other sign-in was not synced. To update the saved account, open it and link the same membership on this device.',
        });
      }
      const outcome: CloudJobOutcome = {
        jobId: job.id,
        remoteAccountId: job.remoteAccountId,
        applied: false,
        reason: 'conflict',
        error: null,
      };
      outcomes.push(outcome);
      state.settled.push(outcome);
      remaining.delete(job.id);
      return true;
    };

    for (const job of jobs) {
      if (!isCurrent()) {
        state.jobs = state.jobs.filter((item) => remaining.has(item.id));
        await saveState(store, ownerId, state);
        return fencedResult(true);
      }

      const kind = jobKind(job);

      if (kind === 'partner_balance') {
        const balanceJob = job as CloudBalanceJob;
        const known = state.accounts[balanceJob.remoteAccountId];
        const base = known ?? {
          balance: balanceJob.balance,
          balanceOrigin: 'partner' as const,
          source: 'synced' as const,
          tombstoneAt: null,
          lastPartnerSyncAt: null,
          accountName: balanceJob.accountName,
          tier: balanceJob.tier,
          history: [],
        };
        const decision = resolvePartnerBalanceObservation(
          base,
          { balance: balanceJob.balance, observedAt: balanceJob.observedAt },
          nowMs,
        );
        if (!decision.ok) {
          const error =
            decision.error === 'future'
              ? 'wallet observation timestamp is implausibly future'
              : 'wallet observation timestamp is invalid';
          balanceJob.attempts += 1;
          balanceJob.lastError = error;
          state.restoreError = error;
          state.lastErrorCode = null;
          const outcome: CloudJobOutcome = {
            jobId: balanceJob.id,
            remoteAccountId: balanceJob.remoteAccountId,
            applied: false,
            reason: decision.error,
            error,
          };
          outcomes.push(outcome);
          state.settled.push(outcome);
          state.jobs = state.jobs
            .filter((item) => remaining.has(item.id))
            .map((item) => (item.id === balanceJob.id ? balanceJob : item));
          await saveState(store, ownerId, state);
          return {
            ok: false,
            error,
            errorCode: null,
            restored: true,
            snapshot: stateToSnapshot(ownerId, state),
            remoteIds: state.remoteIds,
            ...pendingSets(state.jobs, state.conflicts),
            pendingCount: state.jobs.length,
            lastSyncedAt: state.lastSyncedAt,
            conflicts: state.conflicts,
            outcomes,
          };
        }
        const expiry =
          balanceJob.expiryDate && parseCalendarDate(balanceJob.expiryDate)
            ? balanceJob.expiryDate
            : undefined;
        const monthExpiry = balanceJob.pointsExpiry;
        const sameObservation = (
          account: CloudAccountRow | undefined,
        ): account is CloudAccountRow =>
          account?.balanceOrigin === 'partner' &&
          !account.tombstoneAt &&
          account.provider === balanceJob.provider &&
          account.balance === balanceJob.balance &&
          Date.parse(account.lastPartnerSyncAt ?? '') ===
            Date.parse(balanceJob.observedAt);
        const needsEnrichment = Boolean(
          known &&
            ((balanceJob.tier && known.tier !== balanceJob.tier) ||
              monthExpiry ||
              expiry),
        );

        if (balanceJob.enrichmentOnly && !sameObservation(known)) {
          const outcome: CloudJobOutcome = {
            jobId: balanceJob.id,
            remoteAccountId: balanceJob.remoteAccountId,
            applied: false,
            reason: 'older_or_equal',
            error: null,
          };
          outcomes.push(outcome);
          state.settled.push(outcome);
          remaining.delete(balanceJob.id);
          continue;
        }

        if (
          needsEnrichment &&
          known &&
          (decision.applied || sameObservation(known))
        ) {
          if (decision.applied && !balanceJob.enrichmentOnly) {
            const observed = await transport.writeAccount({
              p_owner_id: ownerId,
              ...mapPartnerObservationArgs(
                balanceJob.remoteAccountId,
                balanceJob.balance,
                balanceJob.observedAt,
              ),
            });
            if (!isCurrent()) return fencedResult(true);
            if (observed.error)
              return finishWithError(
                balanceJob,
                observed.error.message,
                observed.error.code ?? null,
              );
            if (!(await refreshAfterConflict())) {
              if (!isCurrent()) return fencedResult(true);
              return finishWithError(
                balanceJob,
                'Cloud wallet could not refresh the saved partner observation.',
              );
            }
          }
          const current = state.accounts[balanceJob.remoteAccountId];
          const expiryAlreadySaved = monthExpiry
            ? state.expiries.some(
                (row) =>
                  row.accountId === balanceJob.remoteAccountId &&
                  !row.tombstoneAt &&
                  row.expiryMonth === monthExpiry.month &&
                  row.expiryYear === monthExpiry.year &&
                  row.amount === monthExpiry.amount,
              )
            : Boolean(expiry) &&
              state.expiries.some(
                (row) =>
                  row.accountId === balanceJob.remoteAccountId &&
                  !row.tombstoneAt &&
                  row.expiresOn === expiry &&
                  row.amount === balanceJob.balance &&
                  row.confirmed,
              );
          const tierAlreadySaved =
            !balanceJob.tier || current?.tier === balanceJob.tier;
          if (
            sameObservation(current) &&
            ((Boolean(monthExpiry || expiry) && !expiryAlreadySaved) ||
              !tierAlreadySaved)
          ) {
            const expiryArgs = mapInitialAccountArgs(
              {
                ...initialAccount(balanceJob),
                expiryDate: expiry ?? null,
                pointsExpiry: monthExpiry,
                membershipTier: balanceJob.tier ?? undefined,
                historyEntries: [],
              },
              current.id,
            );
            const written = await transport.writeAccount({
              p_owner_id: ownerId,
              ...expiryArgs,
              p_expected_revision: current.revision,
              p_account: {
                ...expiryArgs.p_account,
                partner_observation_enrichment: true,
              },
              p_expiries: expiryAlreadySaved ? [] : expiryArgs.p_expiries,
              p_balance_history: [],
            });
            if (!isCurrent()) return fencedResult(true);
            if (written.error)
              return finishWithError(
                balanceJob,
                written.error.message,
                written.error.code ?? null,
              );
            if (!(await refreshAfterConflict())) {
              if (!isCurrent()) return fencedResult(true);
              return finishWithError(
                balanceJob,
                'Cloud wallet could not refresh the saved partner details.',
              );
            }
          }
          const outcome: CloudJobOutcome = {
            jobId: balanceJob.id,
            remoteAccountId: balanceJob.remoteAccountId,
            applied: sameObservation(
              state.accounts[balanceJob.remoteAccountId],
            ),
            reason: sameObservation(state.accounts[balanceJob.remoteAccountId])
              ? 'newer'
              : 'older_or_equal',
            error: null,
          };
          outcomes.push(outcome);
          state.settled.push(outcome);
          remaining.delete(balanceJob.id);
          continue;
        }
        if (!decision.applied) {
          const outcome: CloudJobOutcome = {
            jobId: balanceJob.id,
            remoteAccountId: balanceJob.remoteAccountId,
            applied: false,
            reason: decision.reason,
            error: null,
          };
          outcomes.push(outcome);
          state.settled.push(outcome);
          remaining.delete(balanceJob.id);
          continue;
        }

        const args = known
          ? {
              p_owner_id: ownerId,
              ...mapPartnerObservationArgs(
                balanceJob.remoteAccountId,
                balanceJob.balance,
                balanceJob.observedAt,
              ),
            }
          : {
              p_owner_id: ownerId,
              ...mapInitialAccountArgs(
                initialAccount(balanceJob),
                balanceJob.remoteAccountId,
              ),
            };
        const written = await transport.writeAccount(args);
        if (!isCurrent()) {
          state.jobs = state.jobs.filter((item) => remaining.has(item.id));
          await saveState(store, ownerId, state);
          return fencedResult(true);
        }
        if (written.error) {
          if (written.error.code === 'LM001') {
            if (await settleCompetingPartner(balanceJob, balanceJob.provider))
              continue;
            if (!isCurrent()) return fencedResult(true);
          }
          if (isMissingAccountError(written.error) && known) {
            // Remote vanished mid-flight; retry next run after refresh.
            return finishWithError(
              balanceJob,
              written.error.message,
              written.error.code ?? null,
            );
          }
          return finishWithError(
            balanceJob,
            written.error.message,
            written.error.code ?? null,
          );
        }
        const outcome: CloudJobOutcome = {
          jobId: balanceJob.id,
          remoteAccountId: balanceJob.remoteAccountId,
          applied: true,
          reason: 'newer',
          error: null,
        };
        outcomes.push(outcome);
        state.settled.push(outcome);
        remaining.delete(balanceJob.id);
        if (
          !applyAccountWriteSnapshot(
            state,
            ownerId,
            balanceJob.remoteAccountId,
            written.data,
          )
        ) {
          state.accounts[balanceJob.remoteAccountId] = {
            ...(known ?? {
              id: balanceJob.remoteAccountId,
              ownerId,
              provider: balanceJob.provider,
              category: balanceJob.category,
              unit: balanceJob.unit,
              revision: 0,
              updatedAt: nowIso,
            }),
            ...decision.account,
            revision: (known?.revision ?? 0) + 1,
            updatedAt: nowIso,
          };
        }
        continue;
      }

      if (kind === 'account_upsert') {
        const upsertJob = job as CloudAccountUpsertJob;
        const known = state.accounts[upsertJob.remoteAccountId];
        // Older clients queued enrichment as a full replacement. Do not replay
        // those unsafe jobs; the next partner refresh produces a scoped patch.
        if (
          known?.tombstoneAt ||
          upsertJob.preserveLastPartnerSyncAt === null
        ) {
          const outcome: CloudJobOutcome = {
            jobId: upsertJob.id,
            remoteAccountId: upsertJob.remoteAccountId,
            applied: false,
            reason: known?.tombstoneAt ? 'tombstone' : 'older_or_equal',
            error: null,
          };
          outcomes.push(outcome);
          state.settled.push(outcome);
          remaining.delete(upsertJob.id);
          continue;
        }
        const args = {
          p_owner_id: ownerId,
          ...mapFullAccountWriteArgs(
            upsertJob.account,
            upsertJob.remoteAccountId,
            upsertJob.expectedRevision,
            {
              lastPartnerSyncAt: upsertJob.preserveLastPartnerSyncAt,
            },
          ),
        };
        const written = await transport.writeAccount(args);
        if (!isCurrent()) {
          state.jobs = state.jobs.filter((item) => remaining.has(item.id));
          await saveState(store, ownerId, state);
          return fencedResult(true);
        }
        if (written.error) {
          if (written.error.code === 'LM001') {
            if (
              await settleCompetingPartner(
                upsertJob,
                upsertJob.account.providerId,
              )
            )
              continue;
            if (!isCurrent()) return fencedResult(true);
          }
          if (isRevisionConflict(written.error)) {
            await refreshAfterConflict();
            const latest = state.accounts[upsertJob.remoteAccountId];
            if (latest?.tombstoneAt) {
              const outcome: CloudJobOutcome = {
                jobId: upsertJob.id,
                remoteAccountId: upsertJob.remoteAccountId,
                applied: false,
                reason: 'tombstone',
                error: null,
              };
              outcomes.push(outcome);
              state.settled.push(outcome);
              remaining.delete(upsertJob.id);
              continue;
            }
            if (latest) {
              state.conflicts.push({
                id: upsertJob.id,
                kind: 'account_upsert',
                localAccountId: upsertJob.localAccountId,
                remoteAccountId: upsertJob.remoteAccountId,
                title: latest.accountName || upsertJob.account.programName,
                message:
                  'This account changed on another device. Your local edit was kept aside so you can reapply it.',
                attemptedAccount: upsertJob.account,
                cloudAccount: latest,
                detectedAt: nowIso,
              });
            }
            const outcome: CloudJobOutcome = {
              jobId: upsertJob.id,
              remoteAccountId: upsertJob.remoteAccountId,
              applied: false,
              reason: 'conflict',
              error: written.error.message,
            };
            outcomes.push(outcome);
            state.settled.push(outcome);
            remaining.delete(upsertJob.id);
            continue;
          }
          return finishWithError(
            upsertJob,
            written.error.message,
            written.error.code ?? null,
          );
        }

        // Update cached row revision from RPC response if available.
        const resp =
          written.data && typeof written.data === 'object'
            ? (written.data as Record<string, unknown>)
            : null;
        const respAccount =
          resp?.account && typeof resp.account === 'object'
            ? (resp.account as Record<string, unknown>)
            : null;
        const nextRevision =
          respAccount && typeof respAccount.revision === 'number'
            ? respAccount.revision
            : (known?.revision ?? 0) + 1;
        state.accounts[upsertJob.remoteAccountId] = {
          id: upsertJob.remoteAccountId,
          ownerId,
          accountName: upsertJob.account.programName,
          provider: upsertJob.account.providerId,
          category: upsertJob.account.category,
          unit: upsertJob.account.unit,
          balance: upsertJob.account.balance,
          tier: upsertJob.account.membershipTier ?? null,
          source: upsertJob.account.source,
          balanceOrigin:
            known && upsertJob.account.balance === known.balance
              ? known.balanceOrigin
              : upsertJob.account.source === 'synced'
                ? 'partner'
                : 'manual',
          lastPartnerSyncAt:
            respAccount && typeof respAccount.last_partner_sync_at === 'string'
              ? respAccount.last_partner_sync_at
              : (known?.lastPartnerSyncAt ??
                upsertJob.account.lastSyncedAt ??
                null),
          tombstoneAt: null,
          revision: nextRevision,
          updatedAt: nowIso,
          history: upsertJob.account.historyEntries ?? [],
        };
        applyAccountWriteSnapshot(
          state,
          ownerId,
          upsertJob.remoteAccountId,
          resp,
        );
        const outcome: CloudJobOutcome = {
          jobId: upsertJob.id,
          remoteAccountId: upsertJob.remoteAccountId,
          applied: true,
          reason: 'newer',
          error: null,
        };
        outcomes.push(outcome);
        state.settled.push(outcome);
        remaining.delete(upsertJob.id);
        continue;
      }

      if (kind === 'account_delete') {
        const deleteJob = job as CloudAccountDeleteJob;
        const known = state.accounts[deleteJob.remoteAccountId];
        if (!known) {
          const outcome: CloudJobOutcome = {
            jobId: deleteJob.id,
            remoteAccountId: deleteJob.remoteAccountId,
            applied: false,
            reason: 'missing',
            error: null,
          };
          outcomes.push(outcome);
          state.settled.push(outcome);
          remaining.delete(deleteJob.id);
          continue;
        }
        if (known.tombstoneAt) {
          const outcome: CloudJobOutcome = {
            jobId: deleteJob.id,
            remoteAccountId: deleteJob.remoteAccountId,
            applied: false,
            reason: 'tombstone',
            error: null,
          };
          outcomes.push(outcome);
          state.settled.push(outcome);
          remaining.delete(deleteJob.id);
          continue;
        }
        if (!transport.deleteAccount) {
          return finishWithError(
            deleteJob,
            'Cloud wallet delete transport is not configured.',
          );
        }
        const expectedRevision = deleteJob.expectedRevision ?? known.revision;
        const deleted = await transport.deleteAccount({
          p_owner_id: ownerId,
          p_account_id: deleteJob.remoteAccountId,
          p_expected_revision: expectedRevision,
        });
        if (!isCurrent()) {
          state.jobs = state.jobs.filter((item) => remaining.has(item.id));
          await saveState(store, ownerId, state);
          return fencedResult(true);
        }
        if (deleted.error) {
          if (isMissingAccountError(deleted.error)) {
            delete state.accounts[deleteJob.remoteAccountId];
            remaining.delete(deleteJob.id);
            outcomes.push({
              jobId: deleteJob.id,
              remoteAccountId: deleteJob.remoteAccountId,
              applied: false,
              reason: 'missing',
              error: null,
            });
            continue;
          }
          if (isRevisionConflict(deleted.error)) {
            await refreshAfterConflict();
            const latest = state.accounts[deleteJob.remoteAccountId];
            if (!latest || latest.tombstoneAt) {
              const outcome: CloudJobOutcome = {
                jobId: deleteJob.id,
                remoteAccountId: deleteJob.remoteAccountId,
                applied: false,
                reason: 'tombstone',
                error: null,
              };
              outcomes.push(outcome);
              state.settled.push(outcome);
              remaining.delete(deleteJob.id);
              continue;
            }
            state.conflicts.push({
              id: deleteJob.id,
              kind: 'account_delete',
              localAccountId: deleteJob.localAccountId,
              remoteAccountId: deleteJob.remoteAccountId,
              title: latest.accountName,
              message:
                'This account was updated on another device before your delete synced.',
              cloudAccount: latest,
              detectedAt: nowIso,
            });
            const outcome: CloudJobOutcome = {
              jobId: deleteJob.id,
              remoteAccountId: deleteJob.remoteAccountId,
              applied: false,
              reason: 'conflict',
              error: deleted.error.message,
            };
            outcomes.push(outcome);
            state.settled.push(outcome);
            remaining.delete(deleteJob.id);
            continue;
          }
          return finishWithError(
            deleteJob,
            deleted.error.message,
            deleted.error.code ?? null,
          );
        }
        state.accounts[deleteJob.remoteAccountId] = {
          ...known,
          tombstoneAt: nowIso,
          revision: known.revision + 1,
          updatedAt: nowIso,
        };
        const outcome: CloudJobOutcome = {
          jobId: deleteJob.id,
          remoteAccountId: deleteJob.remoteAccountId,
          applied: true,
          reason: 'newer',
          error: null,
        };
        outcomes.push(outcome);
        state.settled.push(outcome);
        remaining.delete(deleteJob.id);
        continue;
      }

      if (kind === 'profile_update') {
        const profileJob = job as CloudProfileJob;
        if (!transport.writeProfile) {
          return finishWithError(
            profileJob,
            'Cloud wallet profile transport is not configured.',
          );
        }
        const args = mapProfileWriteArgs(
          ownerId,
          profileJob.settings,
          profileJob.expectedRevision,
        );
        const written = await transport.writeProfile(args);
        if (!isCurrent()) {
          state.jobs = state.jobs.filter((item) => remaining.has(item.id));
          await saveState(store, ownerId, state);
          return fencedResult(true);
        }
        if (written.error) {
          if (isRevisionConflict(written.error)) {
            await refreshAfterConflict();
            if (state.profile) {
              state.conflicts.push({
                id: profileJob.id,
                kind: 'profile_update',
                title: 'Wallet profile',
                message:
                  'Your profile changed on another device. Cloud profile was kept so you can reapply yours.',
                attemptedSettings: profileJob.settings,
                cloudProfile: state.profile,
                detectedAt: nowIso,
              });
            }
            const outcome: CloudJobOutcome = {
              jobId: profileJob.id,
              remoteAccountId: 'profile',
              applied: false,
              reason: 'conflict',
              error: written.error.message,
            };
            outcomes.push(outcome);
            state.settled.push(outcome);
            remaining.delete(profileJob.id);
            continue;
          }
          return finishWithError(
            profileJob,
            written.error.message,
            written.error.code ?? null,
          );
        }
        const resp =
          written.data && typeof written.data === 'object'
            ? (written.data as Record<string, unknown>)
            : null;
        const profile =
          resp?.profile && typeof resp.profile === 'object'
            ? (resp.profile as Record<string, unknown>)
            : null;
        state.profile = {
          ownerId,
          theme: profileJob.settings.theme,
          expiryReminders: profileJob.settings.expiryReminders,
          syncIssues: profileJob.settings.syncIssues,
          monthlySummary: profileJob.settings.monthlySummary,
          revision:
            profile && typeof profile.revision === 'number'
              ? profile.revision
              : (state.profile?.revision ?? 0) + 1,
          updatedAt: nowIso,
        };
        const outcome: CloudJobOutcome = {
          jobId: profileJob.id,
          remoteAccountId: 'profile',
          applied: true,
          reason: 'newer',
          error: null,
        };
        outcomes.push(outcome);
        state.settled.push(outcome);
        remaining.delete(profileJob.id);
      }
    }

    state.jobs = state.jobs.filter((job) => remaining.has(job.id));
    state.lastSyncedAt = nowIso;
    state.restoreError = null;
    state.lastErrorCode = null;
    await saveState(store, ownerId, state);
    return {
      ok: true,
      error: null,
      errorCode: null,
      restored: true,
      snapshot: stateToSnapshot(ownerId, state),
      remoteIds: state.remoteIds,
      ...pendingSets(state.jobs, state.conflicts),
      completedWalletRemovalIds: removals
        .filter((removal) => {
          const remoteAccountId = state.remoteIds[removal.accountId];
          return (
            !remoteAccountId ||
            !state.accounts[remoteAccountId] ||
            state.accounts[remoteAccountId].tombstoneAt
          );
        })
        .map((removal) => removal.id),
      pendingCount: state.jobs.length,
      lastSyncedAt: state.lastSyncedAt,
      conflicts: state.conflicts,
      outcomes,
    };
  });
}
