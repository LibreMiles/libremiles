import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PersistedWalletState } from '../types/wallet';
import {
  applySaveManualAccount,
  createDefaultUserWalletState,
  createScopedPersistenceQueue,
  DEFAULT_SETTINGS,
  deletePersonalAccount,
  getUserWalletStorageKey,
  type LoadWalletResult,
  loadUserWalletStateWithStore,
  type ManualAccountInput,
  type SaveWalletResult,
  saveUserWalletStateWithStore,
  ScopedWalletSessionCoordinator,
  upsertPersonalAccount,
} from './walletStore';

export {
  applySaveManualAccount,
  createDefaultUserWalletState,
  createScopedPersistenceQueue,
  DEFAULT_SETTINGS,
  deletePersonalAccount,
  getUserWalletStorageKey,
  ScopedWalletSessionCoordinator,
  upsertPersonalAccount,
};
export type { LoadWalletResult, ManualAccountInput, SaveWalletResult };

export async function loadUserWalletState(
  userId: string,
): Promise<LoadWalletResult> {
  return loadUserWalletStateWithStore(userId, AsyncStorage);
}

export async function saveUserWalletState(
  userId: string,
  state: PersistedWalletState,
): Promise<SaveWalletResult> {
  return saveUserWalletStateWithStore(userId, state, AsyncStorage);
}

export function createDeviceWalletCoordinator(
  onError?: (error: string | null) => void,
) {
  return new ScopedWalletSessionCoordinator(AsyncStorage, onError);
}
