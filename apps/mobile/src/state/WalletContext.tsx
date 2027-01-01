import { enrollOriginalDeviceMembership, resolvePartnerSaveState } from '../data/partnerMembershipRemote';
import { disconnectPartnerMembershipOnThisDevice } from '../loyalty-accounts/partnerMembershipLink';
import { applyEmiratesSync } from '../loyalty-accounts/emirates/sync';
import type { EmiratesSummary } from '../loyalty-accounts/emirates/summaryScript';
import { applyBritishAirwaysSync } from '../loyalty-accounts/british-airways/sync';
import type { BritishAirwaysSummary } from '../loyalty-accounts/british-airways/summaryScript';
import { createSessionPublication } from '../auth/sessionPublication';
import {
  type AccountDeletionIntent,
  type AccountDeletionNotice,
  type AccountDeletionStatus,
  type AccountDeletionResult,
  requestAccountDeletion, prepareAccountDeletion, checkAccountDeletion,
} from '../auth/accountDeletion';
import { type DeletionReauthGrant, reauthenticateForAccountDeletion } from '../auth/accountDeletionReauth';
import type { Session } from '@supabase/supabase-js';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supportsManualWallet } from '../data/addAccountDirectory';
import { AppState, Platform, useColorScheme } from 'react-native';
import { DARK_THEME, LIGHT_THEME, ThemeMode, ThemePalette } from '../theme/tokens';
import {
  ActiveModalScreen,
  AppSettings,
  AuthSessionUser,
  PersistedWalletState,
  RewardAccount,
  SessionKind,
  TabRoute,
  ThemePreference,
} from '../types/wallet';
import { getTodayCalendarDate } from '../utils/dates';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  acceptCloudWalletNotice,
  CloudConflict,
  dismissCloudConflict,
  enqueueCloudAccountUpsert,
  enqueueCloudBalanceObservation,
  enqueueCloudProfileUpdate,
  enqueueMissingLocalAccounts,
  getCloudWalletStatus,
  reapplyCloudConflict,
  runCloudWallet,
} from '../data/cloudWallet';
import { collapseSyncedPartnerAccounts, reconcileCloudWalletIntoLocal, uuidFromSha256Hex } from '../data/partnerBalanceObservation';
import { supabaseCloudWalletTransport } from '../data/walletRemote';
import { getSupabaseClient } from '../auth/supabase';
import {
  createDeviceErasure, type DeviceErasure, eraseDeviceWallet, forgetDeviceErasure, readDeviceErasures, rememberDeviceErasure,
  eraseUnconfirmedDeviceWallet,
} from '../data/accountDeletionLocal';
import {
  type DeletionCheck, rememberDeletionCheck, rememberLocalWalletRemoval, readDeletionChecks, readDeletionTicket, forgetDeletionCheck,
} from '../data/accountDeletionJournal';
import { installDebugErrorHandler, recordDebugError, recordDebugEvent } from '../utils/debugLog';
import { AccorSummary, applyAccorSync, ApplyAccorSyncOptions } from '../loyalty-accounts/accor/sync';
import { AirIndiaSummary, applyAirIndiaSync, ApplyAirIndiaSyncOptions } from '../loyalty-accounts/air-india/sync';
import { IndiGoSummary, applyIndiGoSync, ApplyIndiGoSyncOptions } from '../loyalty-accounts/indigo/sync';
import { ApplyMarriottSyncOptions, applyMarriottSync, MarriottSummary } from '../loyalty-accounts/marriott/sync';
import {
  ApplyKrisFlyerSyncOptions,
  applyKrisFlyerSync,
  KrisFlyerSummary,
} from '../loyalty-accounts/singapore-airlines/sync';
import {
  ApplyQatarSyncOptions,
  applyQatarSync,
  QatarSummary,
} from '../loyalty-accounts/qatar-airways/sync';
import {
  ApplyVirginAtlanticSyncOptions,
  applyVirginAtlanticSync,
  VirginAtlanticSummary,
} from '../loyalty-accounts/virgin-atlantic/sync';
import {
  restoreGoogleSession,
  signInWithGoogle as startGoogleOAuth,
  signInWithLocalDevAuth as startLocalDevAuth,
  signOutGoogle as endGoogleSession,
  signOutDeletedOwner,
  subscribeGoogleAuthChanges,
} from '../auth/googleAuth';
import { isLocalDevAuthEnabled, supabaseSessionId, validateSupabasePublicConfig } from '../auth/config';
import { createSyncStatusSessionTracker, sendSyncStatusRpc, type PartnerSyncAttempt } from '../observability/syncStatusEmit';
import { getSyncReportingEnabled, getSyncReportingRevocationSignal } from '../observability/syncReportingPreference';
import { APP_VERSION } from '../utils/appVersion';
import { DEMO_ACCOUNTS, DEMO_REFERENCE_TODAY } from '../data/fixtures';
import { resolveManualProgram } from '../data/walletStore';
import {
  applySaveManualAccount,
  createDeviceWalletCoordinator,
  DEFAULT_SETTINGS,
  deletePersonalAccount,
  ManualAccountInput,
} from '../data/storage';

export interface CloudSyncContextValue {
  noticeAccepted: boolean;
  noticeVisible: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  lastErrorCode: string | null;
  pendingCount: number;
  conflicts: CloudConflict[];
  enableCloudSync: () => Promise<boolean>;
  dismissNoticeForNow: () => void;
  syncNow: () => Promise<boolean>;
  reapplyConflict: (conflictId: string) => Promise<boolean>;
  dismissConflict: (conflictId: string) => Promise<boolean>;
}

async function replacementCloudAccountId(predecessor: string): Promise<string> {
  const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, `libremiles:wallet:reconnect:${predecessor.toLowerCase()}`);
  return uuidFromSha256Hex(digest);
}

interface WalletContextValue {
  hydrated: boolean;
  storageError: string | null;
  dismissStorageError: () => void;
  palette: ThemePalette;
  resolvedTheme: ThemeMode;
  themePreference: ThemePreference;
  activeTab: TabRoute;
  setActiveTab: (tab: TabRoute) => void;
  modal: ActiveModalScreen;
  setModal: (modal: ActiveModalScreen) => void;
  sessionKind: SessionKind;
  isGuestMode: boolean;
  accounts: RewardAccount[];
  personalAccounts: RewardAccount[];
  referenceToday: string;
  settings: AppSettings;
  savedFeedIds: string[];
  enterGuestMode: () => void;
  exitGuestToSignIn: () => void;
  setThemePreference: (theme: ThemePreference) => void;
  toggleLightDark: () => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  saveManualAccount: (ownerId: string, input: ManualAccountInput) => RewardAccount | null;
  beginPartnerSyncAttempt: (ownerId: string) => PartnerSyncAttempt | undefined;
  saveAirIndiaSync: (
    ownerId: string,
    summary: AirIndiaSummary,
    accountId?: string,
    options?: ApplyAirIndiaSyncOptions,
    attempt?: PartnerSyncAttempt
  ) => Promise<string | null>;
  saveIndiGoSync: (
    ownerId: string,
    summary: IndiGoSummary,
    accountId?: string,
    options?: ApplyIndiGoSyncOptions,
    attempt?: PartnerSyncAttempt
  ) => Promise<string | null>;
  saveAccorSync: (
    ownerId: string,
    summary: AccorSummary,
    accountId?: string,
    options?: ApplyAccorSyncOptions,
    attempt?: PartnerSyncAttempt
  ) => Promise<string | null>;
  saveMarriottSync: (
    ownerId: string,
    summary: MarriottSummary,
    accountId?: string,
    options?: ApplyMarriottSyncOptions,
    attempt?: PartnerSyncAttempt
  ) => Promise<string | null>;
  saveKrisFlyerSync: (
    ownerId: string,
    summary: KrisFlyerSummary,
    accountId?: string,
    options?: ApplyKrisFlyerSyncOptions,
    attempt?: PartnerSyncAttempt
  ) => Promise<string | null>;
  saveQatarSync: (
    ownerId: string,
    summary: QatarSummary,
    accountId?: string,
    options?: ApplyQatarSyncOptions,
    attempt?: PartnerSyncAttempt
  ) => Promise<string | null>;
  saveEmiratesSync: (
    ownerId: string,
    summary: EmiratesSummary,
    accountId: string | undefined,
    observedAt: string,
    attempt?: PartnerSyncAttempt
  ) => Promise<string | null>;
  saveBritishAirwaysSync: (
    ownerId: string,
    summary: BritishAirwaysSummary,
    accountId: string | undefined,
    observedAt: string,
    attempt?: PartnerSyncAttempt
  ) => Promise<string | null>;
  saveVirginAtlanticSync: (
    ownerId: string,
    summary: VirginAtlanticSummary,
    accountId?: string,
    options?: ApplyVirginAtlanticSyncOptions,
    attempt?: PartnerSyncAttempt
  ) => Promise<string | null>;
  removePersonalAccount: (ownerId: string, accountId: string, source: RewardAccount['source']) => boolean;
  disconnectPartnerOnThisDevice: (ownerId: string, accountId: string) => boolean;
  clearPersonalWallet: () => void;
  toggleSavedFeed: (feedId: string) => void;
  authUser: AuthSessionUser | null;
  authHydrated: boolean;
  authBusy: boolean;
  authError: string | null;
  clearAuthError: () => void;
  localDevAuthEnabled: boolean;
  signInWithGoogle: () => Promise<boolean>;
  signInWithLocalDevAuth: () => Promise<boolean>;
  signOutGoogle: () => Promise<boolean>;
  beginAccountDeletion: () => AccountDeletionIntent | null;
  endAccountDeletion: (intent: AccountDeletionIntent) => void;
  verifyAccountDeletionIdentity: (intent: AccountDeletionIntent) => Promise<'verified' | 'cancelled' | 'wrong_account' | 'unavailable'>;
  permanentlyDeleteAccount: (intent: AccountDeletionIntent) => Promise<AccountDeletionResult>;
  accountDeletionNotice: AccountDeletionNotice | null;
  checkingDeletionStatus: boolean;
  retryAccountDeletionCleanup: () => Promise<void>;
  canEraseUnconfirmedLocal: boolean;
  eraseUnconfirmedLocal: () => Promise<void>;
  cloudSync: CloudSyncContextValue;
}

const PARTNER_ACCOUNT_MISMATCH_MESSAGE =
  'This membership doesn’t match your linked wallet account. Your saved balance is unchanged. Sign in with the linked membership, or unlink it from Wallet before syncing another.';

const WalletContext = createContext<WalletContextValue | null>(null);
type DeletionSession = { ownerId: string; sessionId: string };
type DeletionOperation = { intent: AccountDeletionIntent; origin: DeletionSession; grant?: DeletionReauthGrant };

function pendingDeletionNotice(check: DeletionCheck, status: AccountDeletionStatus = 'unknown'): AccountDeletionNotice {
  if (check.localWalletRemoved) {
    if (status === 'exists') return 'local_only_still_exists';
    if (status === 'ticket_invalid') return 'local_only_status_unavailable';
    return 'local_only';
  }
  return status === 'exists' ? 'still_exists' : 'unconfirmed';
}

function mostUrgentDeletionNotice(notices: AccountDeletionNotice[]): AccountDeletionNotice | null {
  const priority: AccountDeletionNotice[] = [
    'cleanup_pending', 'unconfirmed', 'still_exists', 'local_only', 'local_only_still_exists',
    'local_only_status_unavailable', 'shared_signins_retained', 'deleted',
  ];
  return priority.find((notice) => notices.includes(notice)) ?? null;
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [authUser, setAuthUser] = useState<AuthSessionUser | null>(null);
  const [authHydrated, setAuthHydrated] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [accountDeletionNotice, setAccountDeletionNotice] = useState<AccountDeletionNotice | null>(null);
  const [checkingDeletionStatus, setCheckingDeletionStatus] = useState(false);

  const [isGuestMode, setIsGuestMode] = useState(false);
  const [walletState, setWalletState] = useState<PersistedWalletState | null>(null);
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [ephemeralTheme, setEphemeralTheme] = useState<ThemePreference>(DEFAULT_SETTINGS.theme);

  const [activeTab, setActiveTab] = useState<TabRoute>('wallet');
  const [modal, setModalRaw] = useState<ActiveModalScreen>({ type: 'none' });

  const [cloudNoticeAccepted, setCloudNoticeAccepted] = useState(false);
  const [cloudNoticeDismissed, setCloudNoticeDismissed] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<string | null>(null);
  const [cloudLastError, setCloudLastError] = useState<string | null>(null);
  const [cloudLastErrorCode, setCloudLastErrorCode] = useState<string | null>(null);
  const [cloudPendingCount, setCloudPendingCount] = useState(0);
  const [cloudConflicts, setCloudConflicts] = useState<CloudConflict[]>([]);

  const authUserRef = useRef<AuthSessionUser | null>(null);
  authUserRef.current = authUser;
  const authBusyRef = useRef(false);
  const mountedRef = useRef(true);
  const sessionEpochRef = useRef(0);
  const deletionSessionRef = useRef<DeletionSession | null>(null);
  const deletionOperationRef = useRef<DeletionOperation | null>(null);
  const deletingOwnerRef = useRef<string | null>(null);
  const deletedOwnersRef = useRef(new Set<string>());
  const pendingChecksRef = useRef(new Map<string, DeletionCheck>());
  const deletionRecoveryActiveRef = useRef(false);
  const settlingDeletionOwnersRef = useRef(new Set<string>());
  const pendingDeviceErasuresRef = useRef(new Map<string, DeviceErasure>());
  const receiptsReadyRef = useRef(false);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [syncStatusSessions] = useState(createSyncStatusSessionTracker);
  const cloudNoticeAcceptedRef = useRef(false);
  cloudNoticeAcceptedRef.current = cloudNoticeAccepted;
  const cloudSyncingRef = useRef(false);
  cloudSyncingRef.current = cloudSyncing;
  const pendingOriginalDeviceEnrollmentsRef = useRef(new Map<string, string>());
  const cloudPendingCountRef = useRef(0);
  cloudPendingCountRef.current = cloudPendingCount;
  const cloudLastErrorRef = useRef<string | null>(null);
  cloudLastErrorRef.current = cloudLastError;
  const cloudLastSyncedAtRef = useRef<string | null>(null);
  cloudLastSyncedAtRef.current = cloudLastSyncedAt;

  const coordinatorRef = useRef(
    createDeviceWalletCoordinator((error) => {
      if (mountedRef.current) {
        setStorageError(error);
      }
    })
  );

  const enrollPendingOriginalDeviceMemberships = useCallback(async (
    ownerId: string,
    epoch: number,
    remoteIds: Record<string, string>
  ) => {
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch) return;
    const accounts = coordinatorRef.current.getSnapshot().state?.personalAccounts ?? [];
    for (const [accountId, observedAt] of [...pendingOriginalDeviceEnrollmentsRef.current.entries()]) {
      const account = accounts.find((entry) => entry.id === accountId);
      if (!account) {
        pendingOriginalDeviceEnrollmentsRef.current.delete(accountId);
        continue;
      }
      const enrolled = await enrollOriginalDeviceMembership(ownerId, account, remoteIds, observedAt);
      if (enrolled && authUserRef.current?.id === ownerId && sessionEpochRef.current === epoch) {
        pendingOriginalDeviceEnrollmentsRef.current.delete(accountId);
      }
    }
  }, []);

  const runCloudCycle = useCallback(async (ownerId: string, epoch: number, importMissingLocal: boolean): Promise<boolean> => {
    const isCurrent = () =>
      mountedRef.current && authUserRef.current?.id === ownerId && sessionEpochRef.current === epoch &&
      deletingOwnerRef.current !== ownerId && !deletedOwnersRef.current.has(ownerId);
    if (!isCurrent()) return false;
    if (cloudSyncingRef.current) return false;
    const transport = supabaseCloudWalletTransport();
    if (!transport) {
      const lookup = getSupabaseClient();
      const message = lookup.client ? 'Cloud sync is not configured in this build.' : lookup.error;
      setCloudLastError(message);
      setCloudLastErrorCode('CONFIG_MISSING');
      recordDebugEvent('warn', 'CloudSync', message, { code: 'CONFIG_MISSING' });
      if (__DEV__) {
        console.warn('[CloudSync] Transport unavailable:', message);
      }
      return false;
    }

    cloudSyncingRef.current = true;
    setCloudSyncing(true);
    recordDebugEvent('info', 'CloudSync', importMissingLocal ? 'Starting restore + sync cycle' : 'Starting sync flush');
    try {
      const walletRemovals = coordinatorRef.current.getSnapshot().state?.pendingWalletRemovals ?? [];
      const result = await runCloudWallet(AsyncStorage, transport, ownerId, Date.now(), {
        isCurrentSession: isCurrent,
        walletRemovals,
      });
      if (!isCurrent() || result.fenced) return false;

      if (result.restored && result.snapshot) {
        const pendingSet = new Set(result.pendingLocalAccountIds);
        const reconciled = coordinatorRef.current.commitForActiveUser(ownerId, (prev) =>
          reconcileCloudWalletIntoLocal(
            prev,
            result.snapshot!,
            result.remoteIds,
            pendingSet,
            result.hasPendingProfile,
            result.pendingDeleteRemoteAccountIds,
            result.completedWalletRemovalIds
          )
        );
        if (reconciled.ok && isCurrent()) {
          setWalletState(reconciled.state);
        }
        const reconnectedIds = new Set(walletRemovals
          .filter((removal) => result.completedWalletRemovalIds?.includes(removal.id))
          .map((removal) => removal.accountId));
        if (reconciled.ok && (importMissingLocal ||
            reconciled.state.personalAccounts.some((account) => reconnectedIds.has(account.id)))) {
          let queuedProfile = false;
          if (importMissingLocal && !result.snapshot.profile && !result.hasPendingProfile) {
            const queued = await enqueueCloudProfileUpdate(
              AsyncStorage,
              ownerId,
              { settings: reconciled.state.settings, enqueuedAt: new Date().toISOString() },
              randomUUID
            );
            queuedProfile = queued.ok;
          }
          const imported = await enqueueMissingLocalAccounts(
            AsyncStorage,
            ownerId,
            importMissingLocal ? reconciled.state.personalAccounts :
              reconciled.state.personalAccounts.filter((account) => reconnectedIds.has(account.id)),
            new Date().toISOString(),
            randomUUID,
            reconnectedIds,
            replacementCloudAccountId
          );
          if (((imported.ok && imported.enqueuedCount > 0) || queuedProfile) && isCurrent()) {
            recordDebugEvent(
              'info',
              'CloudSync',
              queuedProfile
                ? `Queued wallet profile${imported.ok && imported.enqueuedCount > 0 ? ` and ${imported.enqueuedCount} missing local account(s)` : ''}`
                : `Queued ${imported.ok ? imported.enqueuedCount : 0} missing local account(s)`
            );
            const flushed = await runCloudWallet(AsyncStorage, transport, ownerId, Date.now(), {
              isCurrentSession: isCurrent,
            });
            if (!isCurrent() || flushed.fenced) return false;
            setCloudConflicts(flushed.conflicts);
            setCloudPendingCount(flushed.pendingCount);
            setCloudLastError(flushed.error);
            setCloudLastErrorCode(flushed.errorCode);
            setCloudLastSyncedAt(flushed.lastSyncedAt);
            if (!flushed.ok) {
              recordDebugEvent('error', 'CloudSync', flushed.error ?? 'Flush failed', { code: flushed.errorCode });
              if (__DEV__) {
                console.warn('[CloudSync] Flush failed:', flushed.errorCode, flushed.error);
              }
            } else {
              recordDebugEvent('info', 'CloudSync', 'Cloud sync completed');
              void enrollPendingOriginalDeviceMemberships(ownerId, epoch, flushed.remoteIds);
            }
            return flushed.ok;
          }
        }
      }

      setCloudConflicts(result.conflicts);
      setCloudPendingCount(result.pendingCount);
      setCloudLastError(result.error);
      setCloudLastErrorCode(result.errorCode);
      setCloudLastSyncedAt(result.lastSyncedAt);
      if (!result.ok) {
        recordDebugEvent('error', 'CloudSync', result.error ?? 'Sync failed', { code: result.errorCode });
        if (__DEV__) {
          console.warn('[CloudSync] Sync failed:', result.errorCode, result.error);
        }
      } else {
        recordDebugEvent('info', 'CloudSync', `Cloud sync completed (pending=${result.pendingCount}, conflicts=${result.conflicts.length})`);
        void enrollPendingOriginalDeviceMemberships(ownerId, epoch, result.remoteIds);
      }
      return result.ok;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected cloud sync error.';
      if (isCurrent()) {
        setCloudLastError(message);
        setCloudLastErrorCode('EXCEPTION');
      }
      recordDebugError('CloudSync', error, 'EXCEPTION');
      if (__DEV__) {
        console.warn('[CloudSync] Unexpected exception:', error);
      }
      return false;
    } finally {
      cloudSyncingRef.current = false;
      if (mountedRef.current && authUserRef.current?.id === ownerId && sessionEpochRef.current === epoch) {
        setCloudSyncing(false);
      }
    }
  }, []);

  const refreshCloudStatusForOwner = useCallback(async (ownerId: string, epoch: number) => {
    const isCurrent = () =>
      mountedRef.current && authUserRef.current?.id === ownerId && sessionEpochRef.current === epoch;
    const statusRes = await getCloudWalletStatus(AsyncStorage, ownerId);
    if (!isCurrent()) return;
    if (!statusRes.ok) {
      setCloudLastError(statusRes.error);
      setCloudLastErrorCode(null);
      return;
    }
    const accepted = Boolean(statusRes.status.noticeAcceptedAt);
    setCloudLastSyncedAt(statusRes.status.lastSyncedAt);
    setCloudLastError(statusRes.status.restoreError);
    setCloudLastErrorCode(statusRes.status.lastErrorCode);
    setCloudPendingCount(statusRes.status.pendingCount);
    setCloudConflicts(statusRes.status.conflicts);
    if (!accepted) {
      // Cloud sync is enabled by default for signed-in accounts.
      const autoAccepted = await acceptCloudWalletNotice(AsyncStorage, ownerId, new Date().toISOString());
      if (!isCurrent()) return;
      if (!autoAccepted.ok) {
        setCloudLastError(autoAccepted.error);
        setCloudLastErrorCode(null);
        recordDebugEvent('error', 'CloudSync', autoAccepted.error);
        return;
      }
      setCloudNoticeAccepted(true);
      cloudNoticeAcceptedRef.current = true;
      recordDebugEvent('info', 'CloudSync', 'Cloud sync auto-enabled for signed-in account');
      void runCloudCycle(ownerId, epoch, true);
      return;
    }
    setCloudNoticeAccepted(true);
    cloudNoticeAcceptedRef.current = true;
    void runCloudCycle(ownerId, epoch, true);
  }, [runCloudCycle]);

  const applyAuthenticatedIdentity = useCallback((nextUser: AuthSessionUser | null) => {
    if (nextUser && deletedOwnersRef.current.has(nextUser.id)) nextUser = null;
    const { changed, snapshot } = coordinatorRef.current.setAuthenticatedUser(nextUser?.id ?? null);
    authUserRef.current = nextUser;
    setAuthUser(nextUser);

    if (nextUser) {
      setIsGuestMode(false);
      // A new sign-in must not hide another owner's pending device cleanup.
      if (!pendingDeviceErasuresRef.current.size && !pendingChecksRef.current.size) setAccountDeletionNotice(null);
    }

    if (!changed) {
      return;
    }

    // Fence any in-flight cloud work from the previous account or session.
    sessionEpochRef.current += 1;
    const epoch = sessionEpochRef.current;

    // Fail closed synchronously on sign-out or account switch so prior account data never flashes.
    setWalletState(snapshot.state);
    setHydratedUserId(null);
    setStorageError(null);
    setActiveTab('wallet');
    setModalRaw({ type: 'none' });
    setCloudNoticeAccepted(false);
    cloudNoticeAcceptedRef.current = false;
    setCloudNoticeDismissed(false);
    setCloudSyncing(false);
    setCloudLastSyncedAt(null);
    setCloudLastError(null);
    setCloudLastErrorCode(null);
    setCloudPendingCount(0);
    setCloudConflicts([]);

    if (snapshot.activeUserId) {
      const ownerId = snapshot.activeUserId;
      void coordinatorRef.current
        .hydrateActiveUser()
        .then((result) => {
          if (!mountedRef.current || result.stale || sessionEpochRef.current !== epoch) {
            return;
          }
          setWalletState(result.snapshot.state);
          setHydratedUserId(result.snapshot.hydratedUserId);
          if (!result.ok) {
            setStorageError(result.error ?? 'Could not read saved wallet state.');
            return;
          }
          void refreshCloudStatusForOwner(ownerId, epoch);
        })
        .catch(() => {
          if (!mountedRef.current) return;
          setStorageError('Could not read saved wallet state.');
        });
    }
  }, [refreshCloudStatusForOwner]);

  const authPublication = useMemo(() => createSessionPublication<AuthSessionUser, Session>(
    (session) => {
      const ownerId = session?.user.id;
      const usable = session && ownerId && !session.user.is_anonymous && !deletedOwnersRef.current.has(ownerId);
      syncStatusSessions.observe(usable ? session : null);
      const sessionId = usable ? supabaseSessionId(session.access_token, ownerId) : null;
      const previous = deletionSessionRef.current;
      if (sessionId && previous?.sessionId === sessionId && previous.ownerId === ownerId) return;
      deletionSessionRef.current = ownerId && sessionId ? { ownerId, sessionId } : null;
      deletionOperationRef.current?.grant?.dispose();
      deletionOperationRef.current = null;
    }, applyAuthenticatedIdentity,
  ), [applyAuthenticatedIdentity, syncStatusSessions]);

  const promoteConfirmedErasure = useCallback(async (receipt: DeviceErasure) => {
    const { ownerId } = receipt;
    deletedOwnersRef.current.add(ownerId);
    coordinatorRef.current.pauseWritesForDeletion(ownerId);
    pendingDeviceErasuresRef.current.set(ownerId, receipt);
    if (authUserRef.current?.id === ownerId) authPublication.event(null, null);
    // The pre-delete journal survives even if writing this later receipt fails.
    await rememberDeviceErasure(receipt).catch(() => {
      // The status journal was already saved before the destructive POST.
    });
  }, [authPublication]);

  const checkDeletion = useCallback(async (check: DeletionCheck) => {
    const config = validateSupabasePublicConfig();
    if (!config.ok || config.config.url !== check.endpoint) return 'unknown' as const;
    const { ownerId } = check.receipt;
    try {
      return await checkAccountDeletion(config.config, ownerId, await readDeletionTicket(ownerId));
    } catch { return 'unknown' as const; }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    installDebugErrorHandler();
    let active = true;
    receiptsReadyRef.current = false;
    let unsubscribeAuth = () => {};
    let completeRestore = authPublication.beginRead();

    Promise.all([readDeviceErasures(), readDeletionChecks()]).then(async ([pending, checks]) => {
      if (!active) return null;
      for (const receipt of pending) {
        deletedOwnersRef.current.add(receipt.ownerId);
        coordinatorRef.current.pauseWritesForDeletion(receipt.ownerId);
        pendingDeviceErasuresRef.current.set(receipt.ownerId, receipt);
      }
      // Read-only recovery runs before SDK restore: never flash a cached wallet
      // whose deletion the server has already confirmed. Other UIDs are not fenced.
      const notices = await Promise.all(checks.map(async (check): Promise<AccountDeletionNotice | null> => {
        const id = check.receipt.ownerId;
        pendingChecksRef.current.set(id, check);
        if (deletedOwnersRef.current.has(id)) return null;
        // This wallet was already removed while signed out. Recheck the ticket
        // after auth restore, not in its critical path for every account.
        if (check.localWalletRemoved) return 'local_only';
        const status = await checkDeletion(check);
        if (active && status === 'deleted') {
          await promoteConfirmedErasure(check.receipt);
          return null;
        }
        return pendingDeletionNotice(check, status);
      }));
      if (!active) return null;
      receiptsReadyRef.current = true;
      setAccountDeletionNotice(pendingDeviceErasuresRef.current.size
        ? 'cleanup_pending' : mostUrgentDeletionNotice(notices.filter((notice) => notice !== null)));
      // Load confirmed device erasure fences before a persisted SDK session
      // can trigger Wallet hydration or a foreground cloud restore.
      completeRestore = authPublication.beginRead();
      unsubscribeAuth = subscribeGoogleAuthChanges((user, session) => {
        if (active) authPublication.event(user, session);
      });
      return restoreGoogleSession();
    })
      .then((res) => {
        if (!active || !res) return;
        if (res.user && deletedOwnersRef.current.has(res.user.id)) {
          completeRestore(null, null);
        } else {
          completeRestore(res.user, res.session);
        }
        setAuthHydrated(true);
      })
      .catch((error) => {
        if (!active) return;
        if (!receiptsReadyRef.current) setAccountDeletionNotice('storage_unavailable');
        recordDebugError('AuthRestore', error);
        completeRestore(null, null);
        setAuthHydrated(true);
      });

    return () => {
      active = false;
      mountedRef.current = false;
      syncStatusSessions.observe(null);
      unsubscribeAuth();
    };
  }, [authPublication, checkDeletion, promoteConfirmedErasure, restoreAttempt, syncStatusSessions]);

  // Automatic cloud sync when returning to foreground and periodic retries while active.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;
      const currentUser = authUserRef.current;
      if (!currentUser || !cloudNoticeAcceptedRef.current || cloudSyncingRef.current) return;
      void runCloudCycle(currentUser.id, sessionEpochRef.current, true);
    });

    const interval = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      const currentUser = authUserRef.current;
      if (!currentUser || !cloudNoticeAcceptedRef.current || cloudSyncingRef.current) return;
      const lastSyncMs = cloudLastSyncedAtRef.current ? Date.parse(cloudLastSyncedAtRef.current) : 0;
      const stale = !Number.isFinite(lastSyncMs) || Date.now() - lastSyncMs >= 5 * 60 * 1000;
      if (cloudPendingCountRef.current > 0 || cloudLastErrorRef.current !== null || stale ||
          coordinatorRef.current.getSnapshot().state?.pendingWalletRemovals?.length) {
        void runCloudCycle(currentUser.id, sessionEpochRef.current, false);
      }
    }, 60_000);

    return () => {
      subscription.remove();
      clearInterval(interval);
    };
  }, [runCloudCycle]);

  const sessionKind: SessionKind = authUser
    ? 'authenticated'
    : isGuestMode
      ? 'guest'
      : 'signed_out';

  const hydrated = authUser ? hydratedUserId === authUser.id : true;

  const setModal = useCallback(
    (nextModal: ActiveModalScreen) => {
      if (nextModal.type === 'manual' && (!supportsManualWallet(Platform.OS) || !authUserRef.current)) {
        return;
      }
      if (!authUserRef.current && nextModal.type === 'add') {
        return;
      }
      setModalRaw(nextModal);
    },
    []
  );

  const dismissStorageError = useCallback(() => {
    setStorageError(null);
  }, []);

  const activeSettings: AppSettings = useMemo(() => {
    if (sessionKind === 'authenticated' && walletState) {
      return walletState.settings;
    }
    return {
      ...DEFAULT_SETTINGS,
      theme: ephemeralTheme,
    };
  }, [ephemeralTheme, sessionKind, walletState]);

  const resolvedTheme: ThemeMode = useMemo(() => {
    if (activeSettings.theme === 'system') {
      return systemScheme === 'dark' ? 'dark' : 'light';
    }
    return activeSettings.theme;
  }, [activeSettings.theme, systemScheme]);

  const palette = resolvedTheme === 'dark' ? DARK_THEME : LIGHT_THEME;

  const commitForCurrentUser = useCallback(
    (updater: (prev: PersistedWalletState) => PersistedWalletState): PersistedWalletState | null => {
      const currentUser = authUserRef.current;
      if (!currentUser) {
        return null;
      }
      const res = coordinatorRef.current.commitForActiveUser(currentUser.id, updater);
      if (!res.ok) {
        return null;
      }
      setWalletState(res.state);
      return res.state;
    },
    []
  );

  const enterGuestMode = useCallback(() => {
    if (authUserRef.current) {
      return;
    }
    setAuthError(null);
    setIsGuestMode(true);
    setActiveTab('wallet');
    setModalRaw({ type: 'none' });
  }, []);

  const exitGuestToSignIn = useCallback(() => {
    setIsGuestMode(false);
    setAuthError(null);
    setActiveTab('wallet');
    setModalRaw({ type: 'none' });
  }, []);

  const triggerCloudFlush = useCallback((ownerId: string, epoch: number) => {
    if (!cloudNoticeAcceptedRef.current) return;
    void getCloudWalletStatus(AsyncStorage, ownerId).then((statusRes) => {
      if (statusRes.ok && authUserRef.current?.id === ownerId && sessionEpochRef.current === epoch) {
        setCloudPendingCount(statusRes.status.pendingCount);
      }
    });
    void runCloudCycle(ownerId, epoch, false);
  }, [runCloudCycle]);

  const queueProfileForCloud = useCallback((ownerId: string, settings: AppSettings, epoch: number) => {
    if (!cloudNoticeAcceptedRef.current) return;
    void enqueueCloudProfileUpdate(
      AsyncStorage,
      ownerId,
      { settings, enqueuedAt: new Date().toISOString() },
      randomUUID
    ).then((res) => {
      if (res.ok && authUserRef.current?.id === ownerId && sessionEpochRef.current === epoch) {
        triggerCloudFlush(ownerId, epoch);
      }
    });
  }, [triggerCloudFlush]);

  const beginPartnerSyncAttempt = useCallback((ownerId: string): PartnerSyncAttempt | undefined => {
    if (!mountedRef.current || authUserRef.current?.id !== ownerId) return undefined;
    try {
      const { client } = getSupabaseClient();
      if (!client) return undefined;
      return syncStatusSessions.begin(ownerId, {
        appVersion: APP_VERSION,
        readSession: async () => {
          const { data, error } = await client.auth.getSession();
          return error ? null : data.session;
        },
        consent: () => getSyncReportingEnabled(ownerId),
        consentSignal: getSyncReportingRevocationSignal(ownerId),
        send: (payload, token, signal) => sendSyncStatusRpc(client, payload, token, signal),
      });
    } catch {
      // A missing reporting configuration is never a partner sync failure.
      return undefined;
    }
  }, [syncStatusSessions]);

  const queuePartnerSyncForCloud = useCallback((
    ownerId: string,
    epoch: number,
    before: RewardAccount | undefined,
    after: RewardAccount,
    attempt?: PartnerSyncAttempt
  ) => {
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) return;
    const syncObserved = Boolean(after.lastSyncedAt) && (!before || before.lastSyncedAt !== after.lastSyncedAt);
    if (syncObserved) attempt?.report({ partner: after.providerId, outcome: 'success', syncStep: 'save' });
    if (!cloudNoticeAcceptedRef.current) return;
    if (syncObserved && after.syncMemberKey && after.lastSyncedAt) {
      pendingOriginalDeviceEnrollmentsRef.current.set(after.id, after.lastSyncedAt);
    }
    const balanceChanged = !before || before.balance !== after.balance;
    const enrichmentChanged =
      Boolean(before) &&
      (before!.membershipTier !== after.membershipTier ||
        before!.pointsExpiry?.month !== after.pointsExpiry?.month ||
        before!.pointsExpiry?.year !== after.pointsExpiry?.year ||
        before!.pointsExpiry?.amount !== after.pointsExpiry?.amount ||
        before!.expiryDate !== after.expiryDate ||
        before!.expiryConfirmed !== after.expiryConfirmed);

    if ((balanceChanged || syncObserved) && after.lastSyncedAt) {
      void enqueueCloudBalanceObservation(
        AsyncStorage,
        ownerId,
        {
          localAccountId: after.id,
          accountName: after.programName,
          provider: after.providerId,
          category: after.category,
          unit: after.unit,
          tier: after.membershipTier ?? null,
          balance: after.balance,
          expiryDate: after.expiryDate ?? undefined,
          pointsExpiry: after.pointsExpiry,
          observedAt: after.lastSyncedAt,
          enqueuedAt: new Date().toISOString(),
          replaceTombstonedRemoteId: !before,
          successorId: replacementCloudAccountId,
        },
        randomUUID
      ).then((res) => {
        if (res.ok && authUserRef.current?.id === ownerId && sessionEpochRef.current === epoch) {
          triggerCloudFlush(ownerId, epoch);
        }
      });
    } else if (enrichmentChanged) {
      // Never restamp last_partner_sync_at during enrichment-only updates.
      void enqueueCloudAccountUpsert(
        AsyncStorage,
        ownerId,
        {
          localAccountId: after.id,
          account: after,
          preserveLastPartnerSyncAt: null,
          enqueuedAt: new Date().toISOString(),
        },
        randomUUID
      ).then((res) => {
        if (res.ok && authUserRef.current?.id === ownerId && sessionEpochRef.current === epoch) {
          triggerCloudFlush(ownerId, epoch);
        }
      });
    }
  }, [triggerCloudFlush]);

  const setThemePreference = useCallback(
    (theme: ThemePreference) => {
      const currentUser = authUserRef.current;
      if (currentUser) {
        const epoch = sessionEpochRef.current;
        const next = commitForCurrentUser((prev) => ({
          ...prev,
          settings: { ...prev.settings, theme },
        }));
        if (next) queueProfileForCloud(currentUser.id, next.settings, epoch);
      } else {
        setEphemeralTheme(theme);
      }
    },
    [commitForCurrentUser, queueProfileForCloud]
  );

  const toggleLightDark = useCallback(() => {
    const currentUser = authUserRef.current;
    if (currentUser) {
      const epoch = sessionEpochRef.current;
      const next = commitForCurrentUser((prev) => {
        const current =
          prev.settings.theme === 'system'
            ? systemScheme === 'dark'
              ? 'dark'
              : 'light'
            : prev.settings.theme;
        const nextTheme: ThemePreference = current === 'dark' ? 'light' : 'dark';
        return {
          ...prev,
          settings: { ...prev.settings, theme: nextTheme },
        };
      });
      if (next) queueProfileForCloud(currentUser.id, next.settings, epoch);
    } else {
      setEphemeralTheme((prevTheme) => {
        const current =
          prevTheme === 'system'
            ? systemScheme === 'dark'
              ? 'dark'
              : 'light'
            : prevTheme;
        return current === 'dark' ? 'light' : 'dark';
      });
    }
  }, [commitForCurrentUser, queueProfileForCloud, systemScheme]);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const currentUser = authUserRef.current;
      if (!currentUser) return;
      const epoch = sessionEpochRef.current;
      const next = commitForCurrentUser((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
      }));
      if (next) queueProfileForCloud(currentUser.id, next.settings, epoch);
    },
    [commitForCurrentUser, queueProfileForCloud]
  );

  const saveManualAccount = useCallback((ownerId: string, input: ManualAccountInput): RewardAccount | null => {
    const currentUser = authUserRef.current;
    if (!currentUser || currentUser.id !== ownerId) {
      return null;
    }
    const accounts = coordinatorRef.current.getSnapshot().state?.personalAccounts;
    if (!accounts) return null;
    const { providerId } = resolveManualProgram(input);
    if (input.id) {
      if (!accounts.some((a) => a.id === input.id && a.source === 'manual')) return null;
    } else if (accounts.some((a) =>
      (providerId !== 'custom' && a.providerId === providerId) ||
      a.programName.trim().toLowerCase() === input.programName.trim().toLowerCase()
    )) {
      // The Wallet may have restored an account while its add form was open.
      // Never overwrite it or create a second copy through the custom form.
      return null;
    }
    const epoch = sessionEpochRef.current;
    let savedAccount: RewardAccount | null = null;
    const nextState = commitForCurrentUser((prev) => {
      const result = applySaveManualAccount(prev, input);
      savedAccount = result.saved;
      return result.nextState;
    });
    if (nextState && savedAccount && cloudNoticeAcceptedRef.current) {
      void enqueueCloudAccountUpsert(
        AsyncStorage,
        currentUser.id,
        {
          localAccountId: (savedAccount as RewardAccount).id,
          account: savedAccount,
          enqueuedAt: new Date().toISOString(),
        },
        randomUUID
      ).then((res) => {
        if (res.ok && authUserRef.current?.id === currentUser.id && sessionEpochRef.current === epoch) {
          triggerCloudFlush(currentUser.id, epoch);
        }
      });
    }
    return nextState ? savedAccount : null;
  }, [commitForCurrentUser, triggerCloudFlush]);

  const saveAirIndiaSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: AirIndiaSummary,
    accountId?: string,
    options?: ApplyAirIndiaSyncOptions,
    attempt?: PartnerSyncAttempt
  ): Promise<string | null> => {
    const epoch = sessionEpochRef.current;
    const key = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([ownerId, memberId]));
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent()) || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const prepared = await resolvePartnerSaveState(snapshot.state, accountId, key, ownerId, {});
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    if (!prepared) return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    const update = applyAirIndiaSync(prepared, key, { ...summary, memberId }, accountId, undefined, options);
    if (!update) return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    const commit = coordinator.commitForActiveUser(ownerId, () => update.state);
    if (!commit.ok) return commit.error;
    setWalletState(commit.state);
    const write = await commit.writePromise;
    if (!write.ok && coordinator.getSnapshot().state === commit.state) {
      const rollback = coordinator.commitForActiveUser(ownerId, () => snapshot.state!);
      if (rollback.ok) setWalletState(rollback.state);
    }
    if (!write.ok) return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) return 'Your LibreMiles session changed.';
    const beforeAcc = snapshot.state.personalAccounts.find((a) => a.id === update.account.id);
    const afterAcc = commit.state.personalAccounts.find((a) => a.id === update.account.id);
    if (afterAcc) queuePartnerSyncForCloud(ownerId, epoch, beforeAcc, afterAcc, attempt);
    return null;
  }, [queuePartnerSyncForCloud]);

  const saveIndiGoSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: IndiGoSummary,
    accountId?: string,
    options?: ApplyIndiGoSyncOptions,
    attempt?: PartnerSyncAttempt
  ): Promise<string | null> => {
    const epoch = sessionEpochRef.current;
    // Scope IndiGo identity hash per owner and provider so member keys cannot collide across providers.
    const key = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([ownerId, 'indigo', memberId]));
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent()) || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const prepared = await resolvePartnerSaveState(snapshot.state, accountId, key, ownerId, {});
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    if (!prepared) return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    const update = applyIndiGoSync(prepared, key, { ...summary, memberId }, accountId, undefined, options);
    if (!update) return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    const commit = coordinator.commitForActiveUser(ownerId, () => update.state);
    if (!commit.ok) return commit.error;
    setWalletState(commit.state);
    const write = await commit.writePromise;
    if (!write.ok && coordinator.getSnapshot().state === commit.state) {
      const rollback = coordinator.commitForActiveUser(ownerId, () => snapshot.state!);
      if (rollback.ok) setWalletState(rollback.state);
    }
    if (!write.ok) return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) return 'Your LibreMiles session changed.';
    const beforeAcc = snapshot.state.personalAccounts.find((a) => a.id === update.account.id);
    const afterAcc = commit.state.personalAccounts.find((a) => a.id === update.account.id);
    if (afterAcc) queuePartnerSyncForCloud(ownerId, epoch, beforeAcc, afterAcc, attempt);
    return null;
  }, [queuePartnerSyncForCloud]);

  const saveAccorSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: AccorSummary,
    accountId?: string,
    options?: ApplyAccorSyncOptions,
    attempt?: PartnerSyncAttempt
  ): Promise<string | null> => {
    const epoch = sessionEpochRef.current;
    // Scope ALL Accor identity hash per owner and provider so member keys cannot collide across providers.
    const key = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([ownerId, 'accor', memberId]));
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent()) || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const prepared = await resolvePartnerSaveState(snapshot.state, accountId, key, ownerId, {});
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    if (!prepared) return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    const update = applyAccorSync(prepared, key, { ...summary, memberId }, accountId, options?.observedAt, options);
    if (!update) return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    const commit = coordinator.commitForActiveUser(ownerId, () => update.state);
    if (!commit.ok) return commit.error;
    setWalletState(commit.state);
    const write = await commit.writePromise;
    if (!write.ok && coordinator.getSnapshot().state === commit.state) {
      const rollback = coordinator.commitForActiveUser(ownerId, () => snapshot.state!);
      if (rollback.ok) setWalletState(rollback.state);
    }
    if (!write.ok) return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) return 'Your LibreMiles session changed.';
    const beforeAcc = snapshot.state.personalAccounts.find((a) => a.id === update.account.id);
    const afterAcc = commit.state.personalAccounts.find((a) => a.id === update.account.id);
    if (afterAcc) queuePartnerSyncForCloud(ownerId, epoch, beforeAcc, afterAcc, attempt);
    return null;
  }, [queuePartnerSyncForCloud]);

  const saveMarriottSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: MarriottSummary,
    accountId?: string,
    options?: ApplyMarriottSyncOptions,
    attempt?: PartnerSyncAttempt
  ): Promise<string | null> => {
    const epoch = sessionEpochRef.current;
    // Scope Marriott Bonvoy identity hash per owner and provider so member keys cannot collide across providers.
    const key = await digestStringAsync(
      CryptoDigestAlgorithm.SHA256,
      JSON.stringify([ownerId, 'marriott', memberId])
    );
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent()) || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const prepared = await resolvePartnerSaveState(snapshot.state, accountId, key, ownerId, {});
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    if (!prepared) return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    const update = applyMarriottSync(prepared, key, { ...summary, memberId }, accountId, undefined, options);
    if (!update) {
      return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    }
    const commit = coordinator.commitForActiveUser(ownerId, () => update.state);
    if (!commit.ok) return commit.error;
    setWalletState(commit.state);
    const write = await commit.writePromise;
    if (!write.ok && coordinator.getSnapshot().state === commit.state) {
      const rollback = coordinator.commitForActiveUser(ownerId, () => snapshot.state!);
      if (rollback.ok) setWalletState(rollback.state);
    }
    if (!write.ok) return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) return 'Your LibreMiles session changed.';
    const beforeAcc = snapshot.state.personalAccounts.find((a) => a.id === update.account.id);
    const afterAcc = commit.state.personalAccounts.find((a) => a.id === update.account.id);
    if (afterAcc) queuePartnerSyncForCloud(ownerId, epoch, beforeAcc, afterAcc, attempt);
    return null;
  }, [queuePartnerSyncForCloud]);

  const saveQatarSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: QatarSummary,
    accountId?: string,
    options?: ApplyQatarSyncOptions,
    attempt?: PartnerSyncAttempt
  ): Promise<string | null> => {
    const epoch = sessionEpochRef.current;
    const key = await digestStringAsync(
      CryptoDigestAlgorithm.SHA256,
      JSON.stringify([ownerId, 'qatar-airways', memberId])
    );
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent()) || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const prepared = await resolvePartnerSaveState(snapshot.state, accountId, key, ownerId, {});
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    if (!prepared) return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    const update = applyQatarSync(prepared, key, { ...summary, memberId }, accountId, undefined, options);
    if (!update) {
      return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    }
    const commit = coordinator.commitForActiveUser(ownerId, () => update.state);
    if (!commit.ok) return commit.error;
    setWalletState(commit.state);
    const write = await commit.writePromise;
    if (!write.ok && coordinator.getSnapshot().state === commit.state) {
      const rollback = coordinator.commitForActiveUser(ownerId, () => snapshot.state!);
      if (rollback.ok) setWalletState(rollback.state);
    }
    if (!write.ok) return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) return 'Your LibreMiles session changed.';
    const beforeAcc = snapshot.state.personalAccounts.find((a) => a.id === update.account.id);
    const afterAcc = commit.state.personalAccounts.find((a) => a.id === update.account.id);
    if (afterAcc) queuePartnerSyncForCloud(ownerId, epoch, beforeAcc, afterAcc, attempt);
    return null;
  }, [queuePartnerSyncForCloud]);

  const saveVirginAtlanticSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: VirginAtlanticSummary,
    accountId?: string,
    options?: ApplyVirginAtlanticSyncOptions,
    attempt?: PartnerSyncAttempt
  ): Promise<string | null> => {
    const epoch = sessionEpochRef.current;
    const key = await digestStringAsync(
      CryptoDigestAlgorithm.SHA256,
      JSON.stringify([ownerId, 'virgin-atlantic', memberId])
    );
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent()) || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const prepared = await resolvePartnerSaveState(snapshot.state, accountId, key, ownerId, {});
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    if (!prepared) return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    const update = applyVirginAtlanticSync(prepared, key, { ...summary, memberId }, accountId, undefined, options);
    if (!update) {
      return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    }
    const commit = coordinator.commitForActiveUser(ownerId, () => update.state);
    if (!commit.ok) return commit.error;
    setWalletState(commit.state);
    const write = await commit.writePromise;
    if (!write.ok && coordinator.getSnapshot().state === commit.state) {
      const rollback = coordinator.commitForActiveUser(ownerId, () => snapshot.state!);
      if (rollback.ok) setWalletState(rollback.state);
    }
    if (!write.ok) return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) return 'Your LibreMiles session changed.';
    const beforeAcc = snapshot.state.personalAccounts.find((a) => a.id === update.account.id);
    const afterAcc = commit.state.personalAccounts.find((a) => a.id === update.account.id);
    if (afterAcc) queuePartnerSyncForCloud(ownerId, epoch, beforeAcc, afterAcc, attempt);
    return null;
  }, [queuePartnerSyncForCloud]);

  const saveEmiratesSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: EmiratesSummary,
    accountId: string | undefined,
    observedAt: string,
    attempt?: PartnerSyncAttempt
  ): Promise<string | null> => {
    const epoch = sessionEpochRef.current;
    const key = await digestStringAsync(
      CryptoDigestAlgorithm.SHA256,
      JSON.stringify([ownerId, 'emirates', memberId])
    );
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent()) || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const prepared = await resolvePartnerSaveState(snapshot.state, accountId, key, ownerId, {});
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    if (!prepared) return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    const update = applyEmiratesSync(prepared, key, { ...summary, memberId }, accountId, observedAt);
    if (!update) {
      return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    }
    const commit = coordinator.commitForActiveUser(ownerId, () => update.state);
    if (!commit.ok) return commit.error;
    setWalletState(commit.state);
    const write = await commit.writePromise;
    if (!write.ok && coordinator.getSnapshot().state === commit.state) {
      const rollback = coordinator.commitForActiveUser(ownerId, () => snapshot.state!);
      if (rollback.ok) setWalletState(rollback.state);
    }
    if (!write.ok) return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) return 'Your LibreMiles session changed.';
    const beforeAcc = snapshot.state.personalAccounts.find((a) => a.id === update.account.id);
    const afterAcc = commit.state.personalAccounts.find((a) => a.id === update.account.id);
    if (afterAcc) queuePartnerSyncForCloud(ownerId, epoch, beforeAcc, afterAcc, attempt);
    return null;
  }, [queuePartnerSyncForCloud]);

  const saveBritishAirwaysSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: BritishAirwaysSummary,
    accountId: string | undefined,
    observedAt: string,
    attempt?: PartnerSyncAttempt
  ): Promise<string | null> => {
    const epoch = sessionEpochRef.current;
    const key = await digestStringAsync(
      CryptoDigestAlgorithm.SHA256,
      JSON.stringify([ownerId, 'british-airways', memberId])
    );
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent()) || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const prepared = await resolvePartnerSaveState(snapshot.state, accountId, key, ownerId, {});
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    if (!prepared) return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    const update = applyBritishAirwaysSync(prepared, key, { ...summary, memberId }, accountId, observedAt);
    if (!update) {
      return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    }
    const commit = coordinator.commitForActiveUser(ownerId, () => update.state);
    if (!commit.ok) return commit.error;
    setWalletState(commit.state);
    const write = await commit.writePromise;
    if (!write.ok && coordinator.getSnapshot().state === commit.state) {
      const rollback = coordinator.commitForActiveUser(ownerId, () => snapshot.state!);
      if (rollback.ok) setWalletState(rollback.state);
    }
    if (!write.ok) return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) return 'Your LibreMiles session changed.';
    const beforeAcc = snapshot.state.personalAccounts.find((a) => a.id === update.account.id);
    const afterAcc = commit.state.personalAccounts.find((a) => a.id === update.account.id);
    if (afterAcc) queuePartnerSyncForCloud(ownerId, epoch, beforeAcc, afterAcc, attempt);
    return null;
  }, [queuePartnerSyncForCloud]);

  const saveKrisFlyerSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: KrisFlyerSummary,
    accountId?: string,
    options?: ApplyKrisFlyerSyncOptions,
    attempt?: PartnerSyncAttempt
  ): Promise<string | null> => {
    const epoch = sessionEpochRef.current;
    // Scope KrisFlyer identity hash per owner and provider so member keys cannot collide across providers.
    const key = await digestStringAsync(
      CryptoDigestAlgorithm.SHA256,
      JSON.stringify([ownerId, 'singapore-airlines', memberId])
    );
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent()) || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const prepared = await resolvePartnerSaveState(snapshot.state, accountId, key, ownerId, {});
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    if (!prepared) return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    const update = applyKrisFlyerSync(prepared, key, { ...summary, memberId }, accountId, undefined, options);
    if (!update) {
      return PARTNER_ACCOUNT_MISMATCH_MESSAGE;
    }
    const commit = coordinator.commitForActiveUser(ownerId, () => update.state);
    if (!commit.ok) return commit.error;
    setWalletState(commit.state);
    const write = await commit.writePromise;
    if (!write.ok && coordinator.getSnapshot().state === commit.state) {
      const rollback = coordinator.commitForActiveUser(ownerId, () => snapshot.state!);
      if (rollback.ok) setWalletState(rollback.state);
    }
    if (!write.ok) return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    if (!mountedRef.current || authUserRef.current?.id !== ownerId || sessionEpochRef.current !== epoch ||
      (attempt && !attempt.isCurrent())) return 'Your LibreMiles session changed.';
    const beforeAcc = snapshot.state.personalAccounts.find((a) => a.id === update.account.id);
    const afterAcc = commit.state.personalAccounts.find((a) => a.id === update.account.id);
    if (afterAcc) queuePartnerSyncForCloud(ownerId, epoch, beforeAcc, afterAcc, attempt);
    return null;
  }, [queuePartnerSyncForCloud]);

  const removePersonalAccount = useCallback(
    (ownerId: string, accountId: string, source: RewardAccount['source']) => {
      const currentUser = authUserRef.current;
      const accounts = coordinatorRef.current.getSnapshot().state?.personalAccounts;
      if (!currentUser || currentUser.id !== ownerId ||
        !accounts?.some((a) => a.id === accountId && a.source === source)) return false;
      const epoch = sessionEpochRef.current;
      const next = commitForCurrentUser((prev) => {
        return {
          ...prev,
          personalAccounts: deletePersonalAccount(prev.personalAccounts, accountId),
          pendingWalletRemovals: [
            ...(prev.pendingWalletRemovals ?? []),
            { id: randomUUID(), accountId, removedAt: new Date().toISOString() },
          ],
        };
      });
      if (next) triggerCloudFlush(currentUser.id, epoch);
      return Boolean(next);
    },
    [commitForCurrentUser, triggerCloudFlush]
  );

  const disconnectPartnerOnThisDevice = useCallback(
    (ownerId: string, accountId: string) => {
      const currentUser = authUserRef.current;
      if (!currentUser || currentUser.id !== ownerId) return false;
      const next = commitForCurrentUser((prev) =>
        disconnectPartnerMembershipOnThisDevice(prev, accountId, ownerId) ?? prev
      );
      if (!next) return false;
      pendingOriginalDeviceEnrollmentsRef.current.delete(accountId);
      return next.personalAccounts.some((account) => account.id === accountId && !account.syncMemberKey);
    },
    [commitForCurrentUser]
  );

  const clearPersonalWallet = useCallback(() => {
    const currentUser = authUserRef.current;
    const epoch = sessionEpochRef.current;
    const next = commitForCurrentUser((prev) => {
      const removedAt = new Date().toISOString();
      return {
        ...prev,
        personalAccounts: [],
        pendingWalletRemovals: [
          ...(prev.pendingWalletRemovals ?? []),
          ...prev.personalAccounts.map(({ id: accountId }) => ({ id: randomUUID(), accountId, removedAt })),
        ],
      };
    });
    if (next && currentUser) {
      triggerCloudFlush(currentUser.id, epoch);
    }
  }, [commitForCurrentUser, triggerCloudFlush]);

  const toggleSavedFeed = useCallback(
    (feedId: string) => {
      commitForCurrentUser((prev) => {
        const exists = prev.savedFeedIds.includes(feedId);
        return {
          ...prev,
          savedFeedIds: exists
            ? prev.savedFeedIds.filter((id) => id !== feedId)
            : [...prev.savedFeedIds, feedId],
        };
      });
    },
    [commitForCurrentUser]
  );

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const localDevAuthEnabled = isLocalDevAuthEnabled();

  const signInWithLocalDevAuth = useCallback(async (): Promise<boolean> => {
    if (!receiptsReadyRef.current || authBusyRef.current) {
      return false;
    }
    authBusyRef.current = true;
    setAuthBusy(true);
    setAuthError(null);

    try {
      const completeSignIn = authPublication.beginRead();
      const result = await startLocalDevAuth();
      if (!mountedRef.current) {
        return result.ok;
      }

      if (result.ok) {
        return completeSignIn(result.user, result.session) || authUserRef.current?.id === result.user.id;
      }

      if (!result.cancelled && result.error) {
        setAuthError(result.error);
      }
      return false;
    } finally {
      authBusyRef.current = false;
      if (mountedRef.current) {
        setAuthBusy(false);
      }
    }
  }, [authPublication]);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    if (!receiptsReadyRef.current || authBusyRef.current) {
      return false;
    }
    authBusyRef.current = true;
    setAuthBusy(true);
    setAuthError(null);

    try {
      const completeSignIn = authPublication.beginRead();
      const result = await startGoogleOAuth();
      if (!mountedRef.current) {
        return result.ok;
      }

      if (result.ok) {
        return completeSignIn(result.user, result.session) || authUserRef.current?.id === result.user.id;
      }

      if (!result.cancelled && result.error) {
        setAuthError(result.error);
      }
      return false;
    } finally {
      authBusyRef.current = false;
      if (mountedRef.current) {
        setAuthBusy(false);
      }
    }
  }, [authPublication]);

  const signOutGoogle = useCallback(async (): Promise<boolean> => {
    if (authBusyRef.current) {
      return false;
    }
    authBusyRef.current = true;
    setAuthBusy(true);
    setAuthError(null);

    try {
      await coordinatorRef.current.flushWrites();
      const res = await endGoogleSession();
      if (!mountedRef.current) {
        return res.ok;
      }

      if (res.ok) {
        authPublication.event(null, null);
        if (pendingDeviceErasuresRef.current.size) setAccountDeletionNotice('cleanup_pending');
        return true;
      }

      setAuthError(res.error || 'Could not sign out.');
      return false;
    } finally {
      authBusyRef.current = false;
      if (mountedRef.current) {
        setAuthBusy(false);
      }
    }
  }, [authPublication]);

  const beginAccountDeletion = useCallback((): AccountDeletionIntent | null => {
    const user = authUserRef.current;
    const origin = deletionSessionRef.current;
    if (authBusyRef.current || !user?.email || !origin || origin.ownerId !== user.id ||
        deletedOwnersRef.current.has(user.id)) return null;
    deletionOperationRef.current?.grant?.dispose();
    const intent = { ownerId: user.id, email: user.email };
    deletionOperationRef.current = { intent, origin };
    return intent;
  }, []);

  const endAccountDeletion = useCallback((intent: AccountDeletionIntent) => {
    const operation = deletionOperationRef.current;
    if (operation?.intent !== intent) return;
    deletionOperationRef.current = null;
    operation.grant?.dispose();
  }, []);

  const getDeletionOperation = useCallback((intent: AccountDeletionIntent) => {
    const operation = deletionOperationRef.current;
    return operation?.intent === intent && operation.origin === deletionSessionRef.current &&
      authUserRef.current?.id === intent.ownerId && authUserRef.current.email === intent.email &&
      !deletedOwnersRef.current.has(intent.ownerId)
      ? operation : null;
  }, []);

  const verifyAccountDeletionIdentity = useCallback(async (intent: AccountDeletionIntent) => {
    const operation = getDeletionOperation(intent);
    if (!operation || authBusyRef.current) return 'unavailable' as const;
    authBusyRef.current = true;
    setAuthBusy(true);
    try {
      operation.grant?.dispose();
      operation.grant = undefined;
      const result = await reauthenticateForAccountDeletion(intent.ownerId, intent.email, operation.origin.sessionId);
      if (result.status !== 'verified') return result.status;
      if (!mountedRef.current || getDeletionOperation(intent) !== operation) {
        result.grant.dispose();
        return 'unavailable' as const;
      }
      operation.grant = result.grant;
      return 'verified' as const;
    } finally {
      authBusyRef.current = false;
      if (mountedRef.current) setAuthBusy(false);
    }
  }, [getDeletionOperation]);

  const finishDeviceErasure = useCallback(async (receipt: DeviceErasure): Promise<AccountDeletionNotice> => {
    const ownerId = receipt.ownerId;
    const sameOwnerOrSignedOut = () =>
      (!authUserRef.current || authUserRef.current.id === ownerId) &&
      (!deletionSessionRef.current || deletionSessionRef.current.ownerId === ownerId);
    const [signedOut, wallet] = await Promise.allSettled([
      signOutDeletedOwner(ownerId, sameOwnerOrSignedOut),
      (async () => {
        // Writes for this exact owner have been fenced; let earlier writes
        // finish before removing the owner's wallet storage.
        await coordinatorRef.current.flushWrites();
        return eraseDeviceWallet(receipt);
      })(),
    ]);
    if (signedOut.status !== 'fulfilled' || !signedOut.value || wallet.status !== 'fulfilled') {
      return 'cleanup_pending';
    }
    try {
      // Keep at least one durable recovery record until the local wipe succeeds.
      if (pendingChecksRef.current.has(ownerId)) {
        await forgetDeletionCheck(ownerId);
        pendingChecksRef.current.delete(ownerId);
      }
      await forgetDeviceErasure(ownerId);
      pendingDeviceErasuresRef.current.delete(ownerId);
      return wallet.value === 'shared_signins_retained' ? wallet.value : 'deleted';
    } catch {
      return 'cleanup_pending';
    }
  }, []);

  const permanentlyDeleteAccount = useCallback(async (intent: AccountDeletionIntent): Promise<AccountDeletionResult> => {
    const operation = getDeletionOperation(intent);
    if (!operation || authBusyRef.current) return 'unauthorized';
    const config = validateSupabasePublicConfig();
    const { client } = getSupabaseClient();
    if (!client || !config.ok) return 'unavailable';
    const ownerId = intent.ownerId;
    if (settlingDeletionOwnersRef.current.has(ownerId)) return 'unavailable';
    authBusyRef.current = true;
    deletingOwnerRef.current = ownerId;
    coordinatorRef.current.pauseWritesForDeletion(ownerId);
    setAuthBusy(true);
    let serverConfirmed = false;
    let transmitted = false;
    const grant = operation.grant;
    operation.grant = undefined;
    try {
      const current = await client.auth.getSession();
      const session = current.data.session;
      if (current.error || !session || session.user.id !== ownerId || session.user.is_anonymous ||
          supabaseSessionId(session.access_token, ownerId) !== operation.origin.sessionId ||
          !mountedRef.current || getDeletionOperation(intent) !== operation) return 'unauthorized';
      const snapshot = coordinatorRef.current.getSnapshot();
      const receipt = createDeviceErasure(ownerId,
        snapshot.activeUserId === ownerId ? snapshot.state?.personalAccounts ?? [] : []);
      const token = grant?.token ?? session.access_token;
      const prepared = await prepareAccountDeletion(config.config, token, ownerId);
      if (prepared.error !== undefined) return prepared.error;
      const check: DeletionCheck = { endpoint: config.config.url, receipt };
      await rememberDeletionCheck(check, prepared.ticket);
      pendingChecksRef.current.set(ownerId, check);
      // The grant can rotate/expire or the active user can change during IO.
      // Only transmit from the original, explicitly confirmed operation.
      const latest = await client.auth.getSession();
      if (latest.error || !latest.data.session || latest.data.session.user.id !== ownerId ||
          supabaseSessionId(latest.data.session.access_token, ownerId) !== operation.origin.sessionId ||
          !mountedRef.current || getDeletionOperation(intent) !== operation) return 'unauthorized';
      transmitted = true;
      const result = await requestAccountDeletion(config.config, token);
      if (result !== 'deleted') {
        const status = await checkDeletion(check);
        if (status !== 'deleted') {
          if (mountedRef.current) setAccountDeletionNotice(status === 'exists' ? 'still_exists' : 'unconfirmed');
          return result;
        }
      }
      serverConfirmed = true;
      await promoteConfirmedErasure(receipt);
      const notice = await finishDeviceErasure(receipt);

      if (mountedRef.current) setAccountDeletionNotice(notice);
      return 'deleted';
    } catch {
      if (mountedRef.current) {
        if (serverConfirmed) {
          setAccountDeletionNotice('cleanup_pending');
        }
        else if (transmitted) setAccountDeletionNotice('unconfirmed');
      }
      return serverConfirmed ? 'deleted' : transmitted ? 'delete_unconfirmed' : 'unavailable';
    } finally {
      grant?.dispose();
      deletingOwnerRef.current = null;
      if (!serverConfirmed) coordinatorRef.current.resumeWritesAfterDeletionAttempt(ownerId);
      authBusyRef.current = false;
      if (mountedRef.current) setAuthBusy(false);
    }
  }, [checkDeletion, finishDeviceErasure, getDeletionOperation, promoteConfirmedErasure]);

  const recoverDeletion = useCallback(async (recheck: boolean) => {
    if (deletionRecoveryActiveRef.current || authBusyRef.current ||
        (!pendingChecksRef.current.size && !pendingDeviceErasuresRef.current.size)) return;
    deletionRecoveryActiveRef.current = true;
    setCheckingDeletionStatus(true);
    try {
      const notices: AccountDeletionNotice[] = [];
      const seen = new Set<DeletionCheck>();
      for (const check of [...pendingChecksRef.current.values()]) {
        const id = check.receipt.ownerId;
        if (pendingDeviceErasuresRef.current.has(id)) continue;
        seen.add(check);
        if (!recheck && !check.localWalletRemoved) {
          notices.push(pendingDeletionNotice(check));
          continue;
        }
        if (deletingOwnerRef.current === id || settlingDeletionOwnersRef.current.has(id)) continue;
        const status = await checkDeletion(check);
        if (!mountedRef.current) return;
        // A new explicitly confirmed request or a device-only removal may
        // overlap this read. Never apply its result to a newer locator.
        if (pendingChecksRef.current.get(id) !== check || deletingOwnerRef.current === id ||
            settlingDeletionOwnersRef.current.has(id)) continue;
        settlingDeletionOwnersRef.current.add(id);
        try {
          if (status === 'deleted') await promoteConfirmedErasure(check.receipt);
          else if (status === 'ticket_invalid' && check.localWalletRemoved) {
            // Exact rejection by the pinned status endpoint is not deletion
            // proof. No WebKit action and no second destructive request.
            try {
              await forgetDeletionCheck(id);
              pendingChecksRef.current.delete(id);
              notices.push('local_only_status_unavailable');
            } catch {
              notices.push('local_only');
            }
          } else notices.push(pendingDeletionNotice(check, status));
        } finally {
          settlingDeletionOwnersRef.current.delete(id);
        }
      }
      for (const receipt of [...pendingDeviceErasuresRef.current.values()]) {
        // The original foreground operation finalizes its own receipt.
        if (deletingOwnerRef.current !== receipt.ownerId) notices.push(await finishDeviceErasure(receipt));
      }
      // A foreground request may have added a check while background
      // recovery was waiting for a different owner's status.
      for (const check of pendingChecksRef.current.values()) {
        if (!seen.has(check) && !pendingDeviceErasuresRef.current.has(check.receipt.ownerId)) {
          notices.push(pendingDeletionNotice(check));
        }
      }
      if (mountedRef.current && !deletingOwnerRef.current) {
        const notice = mostUrgentDeletionNotice(notices);
        const hasOtherPendingCheck = [...pendingChecksRef.current.values()].some((check) => !check.localWalletRemoved);
        if (notice) setAccountDeletionNotice((previous) => {
          // A background recheck of a device-only receipt didn't recheck a
          // separate, ordinary request. Preserve its last known status.
          if (!recheck && hasOtherPendingCheck && notice !== 'cleanup_pending' &&
              (previous === 'unconfirmed' || previous === 'still_exists')) return previous;
          return notice;
        });
      }
    } finally {
      deletionRecoveryActiveRef.current = false;
      if (mountedRef.current) setCheckingDeletionStatus(false);
    }
  }, [checkDeletion, finishDeviceErasure, promoteConfirmedErasure]);
  const retryAccountDeletionCleanup = useCallback(async () => {
    if (!receiptsReadyRef.current) {
      setAuthHydrated(false);
      setRestoreAttempt((attempt) => attempt + 1);
      return;
    }
    await recoverDeletion(true);
  }, [recoverDeletion]);

  // Resume confirmed local erasures, and recheck device-only receipts at launch
  // and on foregrounding. Network status reads don't take the global auth lock.
  useEffect(() => {
    if (!authHydrated) return;
    const recheckLocalWalletRemovals = () => {
      if (!receiptsReadyRef.current) return;
      if (pendingDeviceErasuresRef.current.size ||
          [...pendingChecksRef.current.values()].some((check) => check.localWalletRemoved)) {
        void recoverDeletion(false);
      }
    };
    recheckLocalWalletRemovals();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') recheckLocalWalletRemovals();
    });
    return () => subscription.remove();
  }, [authHydrated, recoverDeletion]);

  const canEraseUnconfirmedLocal = !authUser && !pendingDeviceErasuresRef.current.size &&
    accountDeletionNotice === 'unconfirmed' &&
    [...pendingChecksRef.current.values()].filter((check) => !check.localWalletRemoved).length === 1;
  const eraseUnconfirmedLocal = useCallback(async () => {
    if (authBusyRef.current || authUserRef.current || !canEraseUnconfirmedLocal ||
        pendingDeviceErasuresRef.current.size) return;
    const checks = [...pendingChecksRef.current.values()].filter((check) => !check.localWalletRemoved);
    const [check] = checks;
    if (checks.length !== 1 || !check) return;
    const id = check.receipt.ownerId;
    if (settlingDeletionOwnersRef.current.has(id)) return;
    settlingDeletionOwnersRef.current.add(id);
    authBusyRef.current = true;
    setAuthBusy(true);
    try {
      const { client } = getSupabaseClient();
      const current = await client?.auth.getSession();
      if (!current || current.error || current.data.session || authUserRef.current) return;
      coordinatorRef.current.pauseWritesForDeletion(id);
      await coordinatorRef.current.flushWrites();
      if (authUserRef.current) return;
      await eraseUnconfirmedDeviceWallet(id);
      pendingChecksRef.current.set(id, await rememberLocalWalletRemoval(check));
      if (mountedRef.current) setAccountDeletionNotice('local_only');
    } catch {
      if (mountedRef.current) setAccountDeletionNotice('unconfirmed');
    } finally {
      coordinatorRef.current.resumeWritesAfterDeletionAttempt(id);
      settlingDeletionOwnersRef.current.delete(id);
      authBusyRef.current = false;
      if (mountedRef.current) setAuthBusy(false);
    }
  }, [canEraseUnconfirmedLocal]);

  const enableCloudSync = useCallback(async (): Promise<boolean> => {
    const currentUser = authUserRef.current;
    if (!currentUser) return false;
    const epoch = sessionEpochRef.current;
    const accepted = await acceptCloudWalletNotice(AsyncStorage, currentUser.id, new Date().toISOString());
    if (!accepted.ok) {
      setCloudLastError(accepted.error);
      return false;
    }
    if (authUserRef.current?.id !== currentUser.id || sessionEpochRef.current !== epoch) {
      return false;
    }
    setCloudNoticeAccepted(true);
    cloudNoticeAcceptedRef.current = true;
    setCloudNoticeDismissed(false);
    return runCloudCycle(currentUser.id, epoch, true);
  }, [runCloudCycle]);

  const dismissNoticeForNow = useCallback(() => {
    setCloudNoticeDismissed(true);
  }, []);

  const syncCloudNow = useCallback(async (): Promise<boolean> => {
    const currentUser = authUserRef.current;
    if (!currentUser) return false;
    const epoch = sessionEpochRef.current;
    if (!cloudNoticeAcceptedRef.current) {
      const accepted = await acceptCloudWalletNotice(AsyncStorage, currentUser.id, new Date().toISOString());
      if (!accepted.ok) {
        setCloudLastError(accepted.error);
        setCloudLastErrorCode(null);
        return false;
      }
      if (authUserRef.current?.id !== currentUser.id || sessionEpochRef.current !== epoch) {
        return false;
      }
      setCloudNoticeAccepted(true);
      cloudNoticeAcceptedRef.current = true;
    }
    return runCloudCycle(currentUser.id, epoch, true);
  }, [runCloudCycle]);

  const reapplyConflict = useCallback(async (conflictId: string): Promise<boolean> => {
    const currentUser = authUserRef.current;
    if (!currentUser) return false;
    const epoch = sessionEpochRef.current;
    const res = await reapplyCloudConflict(AsyncStorage, currentUser.id, conflictId, new Date().toISOString(), randomUUID);
    if (!res.ok) {
      setCloudLastError(res.error);
      return false;
    }
    return runCloudCycle(currentUser.id, epoch, false);
  }, [runCloudCycle]);

  const dismissConflict = useCallback(async (conflictId: string): Promise<boolean> => {
    const currentUser = authUserRef.current;
    if (!currentUser) return false;
    const epoch = sessionEpochRef.current;
    const res = await dismissCloudConflict(AsyncStorage, currentUser.id, conflictId);
    if (!res.ok) {
      setCloudLastError(res.error);
      return false;
    }
    if (authUserRef.current?.id !== currentUser.id || sessionEpochRef.current !== epoch) return false;
    const conflict = res.conflict;
    if (conflict?.kind === 'account_delete') {
      commitForCurrentUser((prev) => ({
        ...prev,
        pendingWalletRemovals: prev.pendingWalletRemovals?.filter((removal) =>
          removal.accountId !== conflict.localAccountId && removal.accountId !== `cloud-${conflict.remoteAccountId}`),
      }));
      void runCloudCycle(currentUser.id, epoch, false);
    }
    setCloudConflicts((prev) => prev.filter((c) => c.id !== conflictId));
    return true;
  }, [commitForCurrentUser, runCloudCycle]);

  const cloudSync: CloudSyncContextValue = useMemo(() => ({
    noticeAccepted: cloudNoticeAccepted,
    noticeVisible: sessionKind === 'authenticated' && hydrated && !cloudNoticeAccepted && !cloudNoticeDismissed,
    syncing: cloudSyncing,
    lastSyncedAt: cloudLastSyncedAt,
    lastError: cloudLastError,
    lastErrorCode: cloudLastErrorCode,
    pendingCount: cloudPendingCount,
    conflicts: cloudConflicts,
    enableCloudSync,
    dismissNoticeForNow,
    syncNow: syncCloudNow,
    reapplyConflict,
    dismissConflict,
  }), [
    cloudConflicts,
    cloudLastError,
    cloudLastErrorCode,
    cloudLastSyncedAt,
    cloudNoticeAccepted,
    cloudNoticeDismissed,
    cloudPendingCount,
    cloudSyncing,
    dismissConflict,
    dismissNoticeForNow,
    enableCloudSync,
    hydrated,
    reapplyConflict,
    sessionKind,
    syncCloudNow,
  ]);

  const personalAccounts = useMemo(() => {
    if (sessionKind !== 'authenticated' || !hydrated || !walletState) {
      return [];
    }
    return collapseSyncedPartnerAccounts(walletState.personalAccounts);
  }, [hydrated, sessionKind, walletState]);

  const accounts = sessionKind === 'guest' ? DEMO_ACCOUNTS : personalAccounts;
  const referenceToday = sessionKind === 'guest' ? DEMO_REFERENCE_TODAY : getTodayCalendarDate();
  const savedFeedIds =
    sessionKind === 'authenticated' && hydrated && walletState ? walletState.savedFeedIds : [];

  const value: WalletContextValue = {
    hydrated,
    storageError,
    dismissStorageError,
    palette,
    resolvedTheme,
    themePreference: activeSettings.theme,
    activeTab,
    setActiveTab,
    modal,
    setModal,
    sessionKind,
    isGuestMode: sessionKind === 'guest',
    accounts,
    personalAccounts,
    referenceToday,
    settings: activeSettings,
    savedFeedIds,
    enterGuestMode,
    exitGuestToSignIn,
    setThemePreference,
    toggleLightDark,
    updateSettings,
    saveManualAccount,
    beginPartnerSyncAttempt,
    saveAirIndiaSync,
    saveIndiGoSync,
    saveAccorSync,
    saveMarriottSync,
    saveKrisFlyerSync,
    saveQatarSync,
    saveVirginAtlanticSync,
    saveEmiratesSync,
    saveBritishAirwaysSync,
    removePersonalAccount,
    disconnectPartnerOnThisDevice,
    clearPersonalWallet,
    toggleSavedFeed,
    authUser,
    authHydrated,
    authBusy,
    authError,
    clearAuthError,
    localDevAuthEnabled,
    signInWithGoogle,
    signInWithLocalDevAuth,
    signOutGoogle,
    beginAccountDeletion,
    endAccountDeletion,
    verifyAccountDeletionIdentity,
    permanentlyDeleteAccount,
    accountDeletionNotice,
    checkingDeletionStatus,
    retryAccountDeletionCleanup, canEraseUnconfirmedLocal, eraseUnconfirmedLocal,
    cloudSync,
  };

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error('useWallet must be used inside WalletProvider');
  }
  return ctx;
}
