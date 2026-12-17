import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { BottomTabBar } from './src/components/BottomTabBar';
import { AccountDetailsScreen } from './src/screens/AccountDetailsScreen';
import { AccountsScreen } from './src/screens/AccountsScreen';
import { AddAccountScreen } from './src/screens/AddAccountScreen';
import { ExpiriesScreen } from './src/screens/ExpiriesScreen';
import { FeedScreen } from './src/screens/FeedScreen';
import { ManualEntryScreen } from './src/screens/ManualEntryScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { WalletScreen } from './src/screens/WalletScreen';
import { WelcomeScreen } from './src/screens/WelcomeScreen';
import { useWallet, WalletProvider } from './src/state/WalletContext';

function AppShell() {
  const insets = useSafeAreaInsets();
  const {
    hydrated,
    storageError,
    dismissStorageError,
    palette,
    resolvedTheme,
    hasCompletedOnboarding,
    activeTab,
    modal,
    setModal,
  } = useWallet();

  if (!hydrated) {
    return (
      <View style={[styles.loadingScreen, { backgroundColor: palette.ocean }]}>
        <StatusBar style="light" />
      </View>
    );
  }

  let content: React.ReactNode;
  let showTabBar = false;

  if (!hasCompletedOnboarding || modal.type === 'welcome') {
    content = <WelcomeScreen />;
  } else if (modal.type === 'manual') {
    content = (
      <ManualEntryScreen
        accountId={modal.accountId}
        prefillProgram={modal.prefillProgram}
        prefillProviderId={modal.prefillProviderId}
        prefillCategory={modal.prefillCategory}
        prefillUnit={modal.prefillUnit}
        onClose={() => setModal({ type: 'none' })}
      />
    );
  } else if (modal.type === 'add') {
    content = <AddAccountScreen onClose={() => setModal({ type: 'none' })} />;
  } else if (modal.type === 'details') {
    content = (
      <AccountDetailsScreen
        accountId={modal.accountId}
        onClose={() => setModal({ type: 'none' })}
      />
    );
  } else {
    showTabBar = true;
    switch (activeTab) {
      case 'wallet':
        content = <WalletScreen />;
        break;
      case 'accounts':
        content = <AccountsScreen />;
        break;
      case 'feed':
        content = <FeedScreen />;
        break;
      case 'expiries':
        content = <ExpiriesScreen />;
        break;
      case 'settings':
        content = <SettingsScreen />;
        break;
    }
  }

  const inner = (
    <View style={[styles.phoneFrame, { backgroundColor: palette.bg }]}>
      <StatusBar style="light" />
      <View style={styles.screenArea}>{content}</View>
      {storageError && (
        <View
          style={[
            styles.storageNotice,
            { backgroundColor: palette.warningTint, borderTopColor: palette.rule },
          ]}
        >
          <Text style={[styles.storageNoticeText, { color: palette.warning }]} numberOfLines={2}>
            Local storage warning: {storageError}
          </Text>
          <Pressable onPress={dismissStorageError} accessibilityRole="button">
            <Text style={[styles.storageDismiss, { color: palette.warning }]}>Dismiss</Text>
          </Pressable>
        </View>
      )}
      {showTabBar && <BottomTabBar bottomInset={insets.bottom} />}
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
    <SafeAreaProvider>
      <WalletProvider>
        <AppShell />
      </WalletProvider>
    </SafeAreaProvider>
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
