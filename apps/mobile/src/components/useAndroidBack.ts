import { useEffect } from 'react';
import { BackHandler, Platform } from 'react-native';

/** For full-screen routes only. Native Modals handle Back in onRequestClose. */
export function useAndroidBack(enabled: boolean, onBack: () => void): void {
  useEffect(() => {
    if (Platform.OS !== 'android' || !enabled) return undefined;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        onBack();
        return true;
      },
    );
    return () => subscription.remove();
  }, [enabled, onBack]);
}
