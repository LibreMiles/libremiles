import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useColorScheme } from 'react-native';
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
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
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
  restoreGoogleSession,
  signInWithGoogle as startGoogleOAuth,
  signOutGoogle as endGoogleSession,
  subscribeGoogleAuthChanges,
} from '../auth/googleAuth';
import { DEMO_ACCOUNTS, DEMO_REFERENCE_TODAY } from '../data/fixtures';
import {
  applySaveManualAccount,
  createDeviceWalletCoordinator,
  DEFAULT_SETTINGS,
  deletePersonalAccount,
  ManualAccountInput,
} from '../data/storage';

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
  saveManualAccount: (input: ManualAccountInput) => RewardAccount | null;
  saveAirIndiaSync: (
    ownerId: string,
    summary: AirIndiaSummary,
    accountId?: string,
    options?: ApplyAirIndiaSyncOptions
  ) => Promise<string | null>;
  saveIndiGoSync: (
    ownerId: string,
    summary: IndiGoSummary,
    accountId?: string,
    options?: ApplyIndiGoSyncOptions
  ) => Promise<string | null>;
  saveAccorSync: (
    ownerId: string,
    summary: AccorSummary,
    accountId?: string,
    options?: ApplyAccorSyncOptions
  ) => Promise<string | null>;
  saveMarriottSync: (
    ownerId: string,
    summary: MarriottSummary,
    accountId?: string,
    options?: ApplyMarriottSyncOptions
  ) => Promise<string | null>;
  saveKrisFlyerSync: (
    ownerId: string,
    summary: KrisFlyerSummary,
    accountId?: string,
    options?: ApplyKrisFlyerSyncOptions
  ) => Promise<string | null>;
  removePersonalAccount: (accountId: string) => void;
  clearPersonalWallet: () => void;
  toggleSavedFeed: (feedId: string) => void;
  authUser: AuthSessionUser | null;
  authHydrated: boolean;
  authBusy: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<boolean>;
  signOutGoogle: () => Promise<boolean>;
}

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [authUser, setAuthUser] = useState<AuthSessionUser | null>(null);
  const [authHydrated, setAuthHydrated] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [isGuestMode, setIsGuestMode] = useState(false);
  const [walletState, setWalletState] = useState<PersistedWalletState | null>(null);
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [ephemeralTheme, setEphemeralTheme] = useState<ThemePreference>(DEFAULT_SETTINGS.theme);

  const [activeTab, setActiveTab] = useState<TabRoute>('wallet');
  const [modal, setModalRaw] = useState<ActiveModalScreen>({ type: 'none' });

  const authUserRef = useRef<AuthSessionUser | null>(null);
  authUserRef.current = authUser;
  const authBusyRef = useRef(false);
  const mountedRef = useRef(true);

  const coordinatorRef = useRef(
    createDeviceWalletCoordinator((error) => {
      if (mountedRef.current) {
        setStorageError(error);
      }
    })
  );

  const applyAuthenticatedIdentity = useCallback((nextUser: AuthSessionUser | null) => {
    const { changed, snapshot } = coordinatorRef.current.setAuthenticatedUser(nextUser?.id ?? null);
    setAuthUser(nextUser);

    if (nextUser) {
      setIsGuestMode(false);
    }

    if (!changed) {
      return;
    }

    // Fail closed synchronously on sign-out or account switch so prior account data never flashes.
    setWalletState(snapshot.state);
    setHydratedUserId(null);
    setStorageError(null);
    setActiveTab('wallet');
    setModalRaw({ type: 'none' });

    if (snapshot.activeUserId) {
      void coordinatorRef.current
        .hydrateActiveUser()
        .then((result) => {
          if (!mountedRef.current || result.stale) {
            return;
          }
          setWalletState(result.snapshot.state);
          setHydratedUserId(result.snapshot.hydratedUserId);
          if (!result.ok) {
            setStorageError(result.error ?? 'Could not read saved wallet state.');
          }
        })
        .catch(() => {
          if (!mountedRef.current) return;
          setStorageError('Could not read saved wallet state.');
        });
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;

    const unsubscribeAuth = subscribeGoogleAuthChanges((user) => {
      if (!active) return;
      applyAuthenticatedIdentity(user);
    });

    restoreGoogleSession()
      .then((res) => {
        if (!active) return;
        applyAuthenticatedIdentity(res.user);
        setAuthHydrated(true);
      })
      .catch(() => {
        if (!active) return;
        applyAuthenticatedIdentity(null);
        setAuthHydrated(true);
      });

    return () => {
      active = false;
      mountedRef.current = false;
      unsubscribeAuth();
    };
  }, [applyAuthenticatedIdentity]);

  const sessionKind: SessionKind = authUser
    ? 'authenticated'
    : isGuestMode
      ? 'guest'
      : 'signed_out';

  const hydrated = authUser ? hydratedUserId === authUser.id : true;

  const setModal = useCallback(
    (nextModal: ActiveModalScreen) => {
      if (!authUserRef.current) {
        if (nextModal.type === 'add' || nextModal.type === 'manual') {
          return;
        }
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

  const setThemePreference = useCallback(
    (theme: ThemePreference) => {
      if (authUserRef.current) {
        commitForCurrentUser((prev) => ({
          ...prev,
          settings: { ...prev.settings, theme },
        }));
      } else {
        setEphemeralTheme(theme);
      }
    },
    [commitForCurrentUser]
  );

  const toggleLightDark = useCallback(() => {
    if (authUserRef.current) {
      commitForCurrentUser((prev) => {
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
  }, [commitForCurrentUser, systemScheme]);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      commitForCurrentUser((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
      }));
    },
    [commitForCurrentUser]
  );

  const saveManualAccount = useCallback((input: ManualAccountInput): RewardAccount | null => {
    const currentUser = authUserRef.current;
    if (!currentUser) {
      return null;
    }
    let savedAccount: RewardAccount | null = null;
    const nextState = commitForCurrentUser((prev) => {
      const result = applySaveManualAccount(prev, input);
      savedAccount = result.saved;
      return result.nextState;
    });
    return nextState ? savedAccount : null;
  }, [commitForCurrentUser]);

  const saveAirIndiaSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: AirIndiaSummary,
    accountId?: string,
    options?: ApplyAirIndiaSyncOptions
  ): Promise<string | null> => {
    const key = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([ownerId, memberId]));
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (authUserRef.current?.id !== ownerId || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const update = applyAirIndiaSync(snapshot.state, key, { ...summary, memberId }, accountId, undefined, options);
    if (!update) return 'This Air India account doesn’t match the linked account. Close and sign in with the linked account.';
    const commit = coordinator.commitForActiveUser(ownerId, () => update.state);
    if (!commit.ok) return commit.error;
    setWalletState(commit.state);
    const write = await commit.writePromise;
    if (!write.ok && coordinator.getSnapshot().state === commit.state) {
      const rollback = coordinator.commitForActiveUser(ownerId, () => snapshot.state!);
      if (rollback.ok) setWalletState(rollback.state);
    }
    if (!write.ok) return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    if (authUserRef.current?.id !== ownerId) return 'Your LibreMiles session changed.';
    return null;
  }, []);

  const saveIndiGoSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: IndiGoSummary,
    accountId?: string,
    options?: ApplyIndiGoSyncOptions
  ): Promise<string | null> => {
    // Scope IndiGo identity hash per owner and provider so member keys cannot collide across providers.
    const key = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([ownerId, 'indigo', memberId]));
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (authUserRef.current?.id !== ownerId || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const update = applyIndiGoSync(snapshot.state, key, { ...summary, memberId }, accountId, undefined, options);
    if (!update) return 'This IndiGo account doesn’t match the linked account. Close and sign in with the linked account.';
    const commit = coordinator.commitForActiveUser(ownerId, () => update.state);
    if (!commit.ok) return commit.error;
    setWalletState(commit.state);
    const write = await commit.writePromise;
    if (!write.ok && coordinator.getSnapshot().state === commit.state) {
      const rollback = coordinator.commitForActiveUser(ownerId, () => snapshot.state!);
      if (rollback.ok) setWalletState(rollback.state);
    }
    if (!write.ok) return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    if (authUserRef.current?.id !== ownerId) return 'Your LibreMiles session changed.';
    return null;
  }, []);

  const saveAccorSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: AccorSummary,
    accountId?: string,
    options?: ApplyAccorSyncOptions
  ): Promise<string | null> => {
    // Scope ALL Accor identity hash per owner and provider so member keys cannot collide across providers.
    const key = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([ownerId, 'accor', memberId]));
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (authUserRef.current?.id !== ownerId || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const update = applyAccorSync(snapshot.state, key, { ...summary, memberId }, accountId, undefined, options);
    if (!update) return 'This ALL Accor account doesn’t match the linked account. Close and sign in with the linked account.';
    const commit = coordinator.commitForActiveUser(ownerId, () => update.state);
    if (!commit.ok) return commit.error;
    setWalletState(commit.state);
    const write = await commit.writePromise;
    if (!write.ok && coordinator.getSnapshot().state === commit.state) {
      const rollback = coordinator.commitForActiveUser(ownerId, () => snapshot.state!);
      if (rollback.ok) setWalletState(rollback.state);
    }
    if (!write.ok) return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    if (authUserRef.current?.id !== ownerId) return 'Your LibreMiles session changed.';
    return null;
  }, []);

  const saveMarriottSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: MarriottSummary,
    accountId?: string,
    options?: ApplyMarriottSyncOptions
  ): Promise<string | null> => {
    // Scope Marriott Bonvoy identity hash per owner and provider so member keys cannot collide across providers.
    const key = await digestStringAsync(
      CryptoDigestAlgorithm.SHA256,
      JSON.stringify([ownerId, 'marriott', memberId])
    );
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (authUserRef.current?.id !== ownerId || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const update = applyMarriottSync(snapshot.state, key, { ...summary, memberId }, accountId, undefined, options);
    if (!update) {
      return 'This Marriott Bonvoy account doesn’t match the linked account. Close and sign in with the linked account.';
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
    if (authUserRef.current?.id !== ownerId) return 'Your LibreMiles session changed.';
    return null;
  }, []);

  const saveKrisFlyerSync = useCallback(async (
    ownerId: string,
    { memberId, ...summary }: KrisFlyerSummary,
    accountId?: string,
    options?: ApplyKrisFlyerSyncOptions
  ): Promise<string | null> => {
    // Scope KrisFlyer identity hash per owner and provider so member keys cannot collide across providers.
    const key = await digestStringAsync(
      CryptoDigestAlgorithm.SHA256,
      JSON.stringify([ownerId, 'singapore-airlines', memberId])
    );
    const coordinator = coordinatorRef.current;
    const snapshot = coordinator.getSnapshot();
    if (authUserRef.current?.id !== ownerId || snapshot.hydratedUserId !== ownerId || !snapshot.state) {
      return 'Your LibreMiles session changed. Start the update again.';
    }
    const update = applyKrisFlyerSync(snapshot.state, key, { ...summary, memberId }, accountId, undefined, options);
    if (!update) {
      return 'This Singapore KrisFlyer account doesn’t match the linked account. Close and sign in with the linked account.';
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
    if (authUserRef.current?.id !== ownerId) return 'Your LibreMiles session changed.';
    return null;
  }, []);

  const removePersonalAccount = useCallback(
    (accountId: string) => {
      commitForCurrentUser((prev) => ({
        ...prev,
        personalAccounts: deletePersonalAccount(prev.personalAccounts, accountId),
      }));
    },
    [commitForCurrentUser]
  );

  const clearPersonalWallet = useCallback(() => {
    commitForCurrentUser((prev) => ({
      ...prev,
      personalAccounts: [],
    }));
  }, [commitForCurrentUser]);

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

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    if (authBusyRef.current) {
      return false;
    }
    authBusyRef.current = true;
    setAuthBusy(true);
    setAuthError(null);

    try {
      const result = await startGoogleOAuth();
      if (!mountedRef.current) {
        return result.ok;
      }

      if (result.ok) {
        applyAuthenticatedIdentity(result.user);
        return true;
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
  }, [applyAuthenticatedIdentity]);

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
        applyAuthenticatedIdentity(null);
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
  }, [applyAuthenticatedIdentity]);

  const personalAccounts = useMemo(() => {
    if (sessionKind !== 'authenticated' || !hydrated || !walletState) {
      return [];
    }
    return walletState.personalAccounts;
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
    saveAirIndiaSync,
    saveIndiGoSync,
    saveAccorSync,
    saveMarriottSync,
    saveKrisFlyerSync,
    removePersonalAccount,
    clearPersonalWallet,
    toggleSavedFeed,
    authUser,
    authHydrated,
    authBusy,
    authError,
    clearAuthError,
    signInWithGoogle,
    signOutGoogle,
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
