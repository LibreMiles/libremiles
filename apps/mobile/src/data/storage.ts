import AsyncStorage from '@react-native-async-storage/async-storage';
import { PersistedWalletState } from '../types/wallet';
import {
  applySaveManualAccount,
  createPersistenceQueue,
  DEFAULT_PERSISTED_STATE,
  DEFAULT_SETTINGS,
  deletePersonalAccount,
  LoadWalletResult,
  loadWalletStateWithStore,
  ManualAccountInput,
  SaveWalletResult,
  saveWalletStateWithStore,
  upsertPersonalAccount,
} from './walletStore';

export {
  applySaveManualAccount,
  createPersistenceQueue,
  DEFAULT_PERSISTED_STATE,
  DEFAULT_SETTINGS,
  deletePersonalAccount,
  upsertPersonalAccount,
};
export type { LoadWalletResult, ManualAccountInput, SaveWalletResult };

export async function loadWalletState(): Promise<LoadWalletResult> {
  return loadWalletStateWithStore(AsyncStorage);
}

export async function saveWalletState(state: PersistedWalletState): Promise<SaveWalletResult> {
  return saveWalletStateWithStore(state, AsyncStorage);
}

export function createDevicePersistenceQueue(onError?: (error: string | null) => void) {
  return createPersistenceQueue(AsyncStorage, onError);
}
