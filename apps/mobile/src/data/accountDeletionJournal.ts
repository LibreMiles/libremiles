import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { ticketMatchesOwner } from '../auth/accountDeletion';
import { isErasablePartner, type DeviceErasure } from './accountDeletionLocal';

const prefix = 'libremiles.wallet.deletion-check.v1:';
const secureKey = (ownerId: string) => `libremiles.delete-check.${ownerId}`;
const secureOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};
const validId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export type DeletionCheck = {
  receipt: DeviceErasure;
  endpoint: string;
  localWalletRemoved?: true;
};

function writeLocator({
  receipt,
  endpoint,
  localWalletRemoved,
}: DeletionCheck) {
  return AsyncStorage.setItem(
    prefix + receipt.ownerId,
    JSON.stringify({
      endpoint,
      providers: receipt.providers,
      ...(localWalletRemoved ? { localWalletRemoved: true } : {}),
    }),
  );
}

async function setTicket(id: string, value: string | null) {
  const key = secureKey(id);
  if (Platform.OS === 'web') {
    // Unlike the login adapter, a memory fallback isn't safe here: do not send
    // the destructive request unless the receipt can survive a process restart.
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } else if (value === null)
    await SecureStore.deleteItemAsync(key, secureOptions);
  else await SecureStore.setItemAsync(key, value, secureOptions);
}

export async function readDeletionTicket(id: string) {
  const key = secureKey(id);
  return Platform.OS === 'web'
    ? window.localStorage.getItem(key)
    : SecureStore.getItemAsync(key, secureOptions);
}

export async function rememberDeletionCheck(
  check: DeletionCheck,
  ticket: string,
) {
  const { receipt } = check;
  if (!ticketMatchesOwner(ticket, receipt.ownerId))
    throw Error('Cannot save mismatched deletion check');
  // Write the discoverable locator first, then the secret. A crash between
  // writes has not sent a DELETE; a later check cannot falsely infer deletion.
  await writeLocator(check);
  await setTicket(receipt.ownerId, ticket);
}

// This marks a completed device-only Wallet removal. Preserve the original
// SecureStore ticket: only later read-only proof can retire the owner's WebKit stores.
export async function rememberLocalWalletRemoval(
  check: DeletionCheck,
): Promise<DeletionCheck> {
  const marked: DeletionCheck = { ...check, localWalletRemoved: true };
  await writeLocator(marked);
  return marked;
}

export async function readDeletionChecks(): Promise<DeletionCheck[]> {
  const keys = (await AsyncStorage.getAllKeys()).filter(
    (key) => key.startsWith(prefix) && validId.test(key.slice(prefix.length)),
  );
  const checks: DeletionCheck[] = [];
  for (const key of keys) {
    const ownerId = key.slice(prefix.length);
    const saved = await AsyncStorage.getItem(key);
    let raw: unknown;
    try {
      raw = JSON.parse(saved ?? 'null');
    } catch {
      continue;
    }
    if (
      !raw ||
      typeof raw !== 'object' ||
      !('endpoint' in raw) ||
      typeof raw.endpoint !== 'string' ||
      !('providers' in raw) ||
      !Array.isArray(raw.providers)
    )
      continue;
    // Provider IDs on disk are untrusted; the native module enforces its
    // allowlist. Do not treat this locator as a confirmed erasure receipt.
    checks.push({
      endpoint: raw.endpoint,
      receipt: { ownerId, providers: raw.providers.filter(isErasablePartner) },
      ...('localWalletRemoved' in raw && raw.localWalletRemoved === true
        ? { localWalletRemoved: true }
        : {}),
    });
  }
  return checks;
}

export async function forgetDeletionCheck(ownerId: string) {
  await setTicket(ownerId, null);
  await AsyncStorage.removeItem(prefix + ownerId);
}
