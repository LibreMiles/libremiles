import type React from 'react';
import { useCallback } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { AppErrorBoundary } from './src/components/AppErrorBoundary';
import {
  BottomTabBar,
  floatingTabBarClearance,
} from './src/components/BottomTabBar';
import {
  DebugDiagnosticsModal,
  DebugDiagnosticsProvider,
} from './src/components/DebugDiagnosticsPanel';
import { useAndroidBack } from './src/components/useAndroidBack';
import { useSwipeBack } from './src/components/useSwipeBack';
import { supportsManualWallet } from './src/data/addAccountDirectory';
import { AccountDetailsScreen } from './src/screens/AccountDetailsScreen';
import { AddAccountScreen } from './src/screens/AddAccountScreen';
import { ExpiriesScreen } from './src/screens/ExpiriesScreen';
import { FeedEditorScreen } from './src/screens/FeedEditorScreen';
import { FeedScreen } from './src/screens/FeedScreen';
import { ManualEntryScreen } from './src/screens/ManualEntryScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { WalletScreen } from './src/screens/WalletScreen';
import { WelcomeScreen } from './src/screens/WelcomeScreen';
import { useWallet, WalletProvider } from './src/state/WalletContext';

export function AppShell() {
  const insets = useSafeAreaInsets();
  const {
    hydrated,
    authHydrated,
    sessionKind,
    storageError,
    dismissStorageError,
    palette,
    resolvedTheme,
    activeTab,
    modal,
    setModal,
    authUser,
  } = useWallet();

  const closeScreen = useCallback(() => setModal({ type: 'none' }), [setModal]);
  const backFromManual = useCallback(() => {
    if (modal.type !== 'manual') return;
    setModal(
      modal.accountId
        ? { type: 'details', accountId: modal.accountId }
        : { type: 'add' },
    );
  }, [modal, setModal]);
  const isManualRoute =
    sessionKind === 'authenticated' &&
    Boolean(authUser) &&
    supportsManualWallet(Platform.OS) &&
    modal.type === 'manual';
  useAndroidBack(hydrated && authHydrated && isManualRoute, backFromManual);
  const openFeedEditor = useCallback(
    () => setModal({ type: 'feed-editor' }),
    [setModal],
  );
  const isSwipeBackModal =
    (sessionKind === 'authenticated' &&
      (modal.type === 'manual' ||
        modal.type === 'add' ||
        modal.type === 'details' ||
        modal.type === 'feed-editor')) ||
    (sessionKind === 'guest' && modal.type === 'details');
  const swipeBack = useSwipeBack(
    hydrated && authHydrated && isSwipeBackModal,
    modal.type === 'manual' ? backFromManual : closeScreen,
  );

  if (!hydrated || !authHydrated) {
    return (
      <View style={[styles.loadingScreen, { backgroundColor: palette.ocean }]}>
        <StatusBar style="light" />
      </View>
    );
  }

  let content: React.ReactNode;
  let showTabBar = false;

  if (sessionKind === 'signed_out') {
    content = <WelcomeScreen />;
  } else if (sessionKind === 'authenticated' && modal.type === 'add') {
    content = (
      <AddAccountScreen
        onClose={closeScreen}
        initialProviderId={modal.providerId}
      />
    );
  } else if (isManualRoute && authUser) {
    content = (
      <ManualEntryScreen
        key={authUser.id}
        {...modal}
        onBack={backFromManual}
        onClose={closeScreen}
      />
    );
  } else if (modal.type === 'details') {
    content = (
      <AccountDetailsScreen accountId={modal.accountId} onClose={closeScreen} />
    );
  } else if (
    sessionKind === 'authenticated' &&
    modal.type === 'feed-editor' &&
    authUser
  ) {
    content = (
      <FeedEditorScreen
        key={authUser.id}
        owner={authUser.id}
        onClose={closeScreen}
      />
    );
  } else {
    showTabBar = true;
    switch (activeTab) {
      case 'wallet':
        content = <WalletScreen />;
        break;
      case 'feed':
        content = <FeedScreen />;
        break;
      case 'expiries':
        content = <ExpiriesScreen />;
        break;
      case 'profile':
        content = <ProfileScreen onOpenFeedEditor={openFeedEditor} />;
        break;
    }
  }

  const inner = (
    <View style={[styles.phoneFrame, { backgroundColor: palette.bg }]}>
      <StatusBar style="light" />
      <View style={styles.screenArea} {...swipeBack}>
        {content}
      </View>
      {storageError && (
        <View
          style={[
            styles.storageNotice,
            {
              backgroundColor: palette.warningTint,
              borderTopColor: palette.rule,
              marginBottom: showTabBar
                ? floatingTabBarClearance(insets.bottom) - 12
                : 0,
            },
          ]}
        >
          <Text
            style={[styles.storageNoticeText, { color: palette.warning }]}
            numberOfLines={2}
          >
            Local storage warning: {storageError}
          </Text>
          <Pressable onPress={dismissStorageError} accessibilityRole="button">
            <Text style={[styles.storageDismiss, { color: palette.warning }]}>
              Dismiss
            </Text>
          </Pressable>
        </View>
      )}
      {showTabBar && (
        <View pointerEvents="box-none" style={styles.tabDock}>
          <BottomTabBar bottomInset={insets.bottom} />
        </View>
      )}
      <DebugDiagnosticsModal />
    </View>
  );

  if (Platform.OS === 'web') {
    return (
      <View
        style={[
          styles.webBackdrop,
          { backgroundColor: resolvedTheme === 'dark' ? '#04080D' : '#DFE7EC' },
        ]}
      >
        <View
          style={[
            styles.webPhoneContainer,
            {
              backgroundColor: palette.bg,
              borderColor: palette.border,
            },
          ]}
        >
          {inner}
        </View>
      </View>
    );
  }

  return inner;
}

export default function App() {
  useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  return (
    <AppErrorBoundary>
      <SafeAreaProvider>
        <WalletProvider>
          <DebugDiagnosticsProvider>
            <AppShell />
          </DebugDiagnosticsProvider>
        </WalletProvider>
      </SafeAreaProvider>
    </AppErrorBoundary>
  );
}

const styles = StyleSheet.create({
  loadingScreen: {
    flex: 1,
  },
  phoneFrame: {
    flex: 1,
  },
  screenArea: {
    flex: 1,
  },
  tabDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
    elevation: 50,
  },
  webBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  webPhoneContainer: {
    width: '100%',
    maxWidth: 430,
    flex: 1,
    maxHeight: 900,
    overflow: 'hidden',
    borderWidth: Platform.OS === 'web' ? 1 : 0,
  },
  storageNotice: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  storageNoticeText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
  },
  storageDismiss: {
    fontSize: 12,
    fontWeight: '700',
  },
});
