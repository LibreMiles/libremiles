import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  type AuthStorageAdapter,
  createChunkedSecureStorage,
} from './chunkedStorage';

function createWebStorageAdapter(): AuthStorageAdapter {
  const memoryFallback = new Map<string, string>();

  const getLocalStorage = (): Storage | null => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage;
      }
    } catch {
      // Blocked storage falls back to memory map
    }
    return null;
  };

  return {
    async getItem(key: string): Promise<string | null> {
      const ls = getLocalStorage();
      if (ls) {
        try {
          return ls.getItem(key);
        } catch {
          return memoryFallback.get(key) ?? null;
        }
      }
      return memoryFallback.get(key) ?? null;
    },
    async setItem(key: string, value: string): Promise<void> {
      const ls = getLocalStorage();
      if (ls) {
        try {
          ls.setItem(key, value);
          return;
        } catch {
          // Fall through to memory fallback
        }
      }
      memoryFallback.set(key, value);
    },
    async removeItem(key: string): Promise<void> {
      const ls = getLocalStorage();
      if (ls) {
        try {
          ls.removeItem(key);
        } catch {
          // Ignore
        }
      }
      memoryFallback.delete(key);
    },
  };
}

export function createPlatformAuthStorage(): AuthStorageAdapter {
  if (Platform.OS === 'web') {
    return createWebStorageAdapter();
  }

  const options: SecureStore.SecureStoreOptions = {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  };

  return createChunkedSecureStorage({
    getItem: (key) => SecureStore.getItemAsync(key, options),
    setItem: (key, value) => SecureStore.setItemAsync(key, value, options),
    removeItem: (key) => SecureStore.deleteItemAsync(key, options),
  });
}
