import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, RefreshControl } from 'react-native';
import { useWallet } from '../state/WalletContext';

export function useWalletRefreshControl(progressViewOffset?: number) {
  const { authUser, cloudSync, palette, sessionKind } = useWallet();
  const ownerId = authUser?.id;
  const pending = useRef<symbol | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Clear the refresh spinner when the authenticated owner changes.
  useEffect(() => {
    setRefreshing(false);
    return () => {
      pending.current = null;
    };
  }, [ownerId]);

  if (
    Platform.OS === 'web' ||
    sessionKind !== 'authenticated' ||
    !ownerId ||
    !cloudSync?.syncNow
  ) {
    return undefined;
  }

  const refresh = async () => {
    if (pending.current || cloudSync.syncing) return;
    const request = Symbol();
    pending.current = request;
    setRefreshing(true);
    try {
      const synced = await cloudSync.syncNow();
      if (!synced && pending.current === request) {
        Alert.alert('Couldn’t refresh Wallet', 'Try again when connected.');
      }
    } catch {
      if (pending.current === request) {
        Alert.alert('Couldn’t refresh Wallet', 'Try again when connected.');
      }
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setRefreshing(false);
      }
    }
  };

  return (
    <RefreshControl
      testID="wallet-pull-to-refresh"
      refreshing={refreshing}
      onRefresh={() => void refresh()}
      progressViewOffset={progressViewOffset}
      tintColor={palette.accent}
      colors={[palette.accent]}
    />
  );
}
