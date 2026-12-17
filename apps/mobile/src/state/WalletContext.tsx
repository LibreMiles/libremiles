import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useColorScheme } from 'react-native';
import { DARK_THEME, LIGHT_THEME, ThemeMode, ThemePalette } from '../theme/tokens';
import {
  ActiveModalScreen,
  AppSettings,
  PersistedWalletState,
  RewardAccount,
  TabRoute,
  ThemePreference,
  WalletMode,
} from '../types/wallet';
import { getTodayCalendarDate } from '../utils/dates';
import { DEMO_ACCOUNTS, DEMO_REFERENCE_TODAY } from '../data/fixtures';
import {
  applySaveManualAccount,
  createDevicePersistenceQueue,
  DEFAULT_PERSISTED_STATE,
  deletePersonalAccount,
  loadWalletState,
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
  hasCompletedOnboarding: boolean;
  walletMode: WalletMode;
  accounts: RewardAccount[];
  personalAccounts: RewardAccount[];
  referenceToday: string;
  settings: AppSettings;
  savedFeedIds: string[];
  enterPersonalWallet: () => void;
  enterDemoPortfolio: () => void;
  switchWalletMode: (mode: WalletMode) => void;
  reopenWelcome: () => void;
  setThemePreference: (theme: ThemePreference) => void;
  toggleLightDark: () => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  saveManualAccount: (input: ManualAccountInput) => RewardAccount;
  removePersonalAccount: (accountId: string) => void;
  clearPersonalWallet: () => void;
  toggleSavedFeed: (feedId: string) => void;
}

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [hydrated, setHydrated] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [state, setState] = useState<PersistedWalletState>(DEFAULT_PERSISTED_STATE);
  const [activeTab, setActiveTab] = useState<TabRoute>('wallet');
  const [modal, setModal] = useState<ActiveModalScreen>({ type: 'none' });

  const stateRef = useRef<PersistedWalletState>(DEFAULT_PERSISTED_STATE);
  const mountedRef = useRef(true);

  const persistenceQueueRef = useRef(
    createDevicePersistenceQueue((error) => {
      if (mountedRef.current) {
        setStorageError(error);
      }
    })
  );

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    loadWalletState()
      .then((result) => {
        if (!active) return;
        stateRef.current = result.state;
        setState(result.state);
        if (!result.ok) {
          setStorageError(result.error ?? 'Could not read saved wallet state.');
        }
        setHydrated(true);
      })
      .catch(() => {
        if (!active) return;
        stateRef.current = DEFAULT_PERSISTED_STATE;
        setState(DEFAULT_PERSISTED_STATE);
        setStorageError('Could not read saved wallet state.');
        setHydrated(true);
      });
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, []);

  const commitState = useCallback(
    (updater: (prev: PersistedWalletState) => PersistedWalletState): PersistedWalletState => {
      const next = updater(stateRef.current);
      stateRef.current = next;
      setState(next);
      void persistenceQueueRef.current.enqueue(next);
      return next;
    },
    []
  );

  const dismissStorageError = useCallback(() => {
    setStorageError(null);
  }, []);

  const resolvedTheme: ThemeMode = useMemo(() => {
    if (state.settings.theme === 'system') {
      return systemScheme === 'dark' ? 'dark' : 'light';
    }
    return state.settings.theme;
  }, [state.settings.theme, systemScheme]);

  const palette = resolvedTheme === 'dark' ? DARK_THEME : LIGHT_THEME;

  const enterPersonalWallet = useCallback(() => {
    commitState((prev) => ({
      ...prev,
      hasCompletedOnboarding: true,
      walletMode: 'personal',
    }));
    setActiveTab('wallet');
    setModal({ type: 'none' });
  }, [commitState]);

  const enterDemoPortfolio = useCallback(() => {
    commitState((prev) => ({
      ...prev,
      hasCompletedOnboarding: true,
      walletMode: 'demo',
    }));
    setActiveTab('wallet');
    setModal({ type: 'none' });
  }, [commitState]);

  const switchWalletMode = useCallback(
    (mode: WalletMode) => {
      commitState((prev) => ({
        ...prev,
        hasCompletedOnboarding: true,
        walletMode: mode,
      }));
    },
    [commitState]
  );

  const reopenWelcome = useCallback(() => {
    setModal({ type: 'welcome' });
  }, []);

  const setThemePreference = useCallback(
    (theme: ThemePreference) => {
      commitState((prev) => ({
        ...prev,
        settings: { ...prev.settings, theme },
      }));
    },
    [commitState]
  );

  const toggleLightDark = useCallback(() => {
    commitState((prev) => {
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
  }, [commitState, systemScheme]);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      commitState((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
      }));
    },
    [commitState]
  );

  const saveManualAccount = useCallback((input: ManualAccountInput): RewardAccount => {
    const { nextState, saved } = applySaveManualAccount(stateRef.current, input);
    stateRef.current = nextState;
    setState(nextState);
    void persistenceQueueRef.current.enqueue(nextState);
    return saved;
  }, []);

  const removePersonalAccount = useCallback(
    (accountId: string) => {
      commitState((prev) => ({
        ...prev,
        personalAccounts: deletePersonalAccount(prev.personalAccounts, accountId),
      }));
    },
    [commitState]
  );

  const clearPersonalWallet = useCallback(() => {
    commitState((prev) => ({
      ...prev,
      walletMode: 'personal',
      personalAccounts: [],
    }));
  }, [commitState]);

  const toggleSavedFeed = useCallback(
    (feedId: string) => {
      commitState((prev) => {
        const exists = prev.savedFeedIds.includes(feedId);
        return {
          ...prev,
          savedFeedIds: exists
            ? prev.savedFeedIds.filter((id) => id !== feedId)
            : [...prev.savedFeedIds, feedId],
        };
      });
    },
    [commitState]
  );

  const accounts = state.walletMode === 'demo' ? DEMO_ACCOUNTS : state.personalAccounts;
  const referenceToday = state.walletMode === 'demo' ? DEMO_REFERENCE_TODAY : getTodayCalendarDate();

  const value: WalletContextValue = {
    hydrated,
    storageError,
    dismissStorageError,
    palette,
    resolvedTheme,
    themePreference: state.settings.theme,
    activeTab,
    setActiveTab,
    modal,
    setModal,
    hasCompletedOnboarding: state.hasCompletedOnboarding,
    walletMode: state.walletMode,
    accounts,
    personalAccounts: state.personalAccounts,
    referenceToday,
    settings: state.settings,
    savedFeedIds: state.savedFeedIds,
    enterPersonalWallet,
    enterDemoPortfolio,
    switchWalletMode,
    reopenWelcome,
    setThemePreference,
    toggleLightDark,
    updateSettings,
    saveManualAccount,
    removePersonalAccount,
    clearPersonalWallet,
    toggleSavedFeed,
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
