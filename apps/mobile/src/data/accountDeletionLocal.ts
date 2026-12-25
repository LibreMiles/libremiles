import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { RewardAccount } from '../types/wallet';
import { clearPartnerSession } from '../loyalty-accounts/partnerSession';
import { eraseDeletedOwnerReportingPreference } from '../observability/syncReportingPreference';
import { eraseDeletedOwnerCloudState } from './cloudWallet';
import { getUserWalletStorageKey, LEGACY_UNOWNED_STORAGE_KEY, USER_STORAGE_KEY_PREFIX } from './walletStore';

const RECEIPT_PREFIX = 'libremiles.wallet.erasure.v1:';
const PARTNERS = ['air-india', 'indigo', 'accor', 'marriott', 'singapore-airlines', 'qatar-airways', 'virgin-atlantic'] as const;
type Partner = typeof PARTNERS[number];
function canClear(provider: unknown): provider is Partner {
  return PARTNERS.some((p) => p === provider);
}

export type DeviceErasure = { ownerId: string; providers: Partner[] };

export function createDeviceErasure(ownerId: string, accounts: readonly RewardAccount[]): DeviceErasure {
  const providers = accounts.filter((account) => account.syncMemberKey && canClear(account.providerId))
    .map((account) => account.providerId).filter(canClear);
  return { ownerId, providers: [...new Set(providers)] };
}

export function rememberDeviceErasure(receipt: DeviceErasure): Promise<void> {
  return AsyncStorage.setItem(RECEIPT_PREFIX + receipt.ownerId, JSON.stringify(receipt.providers));
}

export function forgetDeviceErasure(ownerId: string): Promise<void> {
  return AsyncStorage.removeItem(RECEIPT_PREFIX + ownerId);
}

export async function readDeviceErasures(): Promise<DeviceErasure[]> {
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(RECEIPT_PREFIX));
  return (await Promise.all(keys.map(async (key) => {
    const ownerId = key.slice(RECEIPT_PREFIX.length);
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(ownerId)) return null;
    // Presence of this owner-specific key is the confirmed receipt. If its
    // provider list cannot be read, still fence hydration and do no cookie work.
    const values: unknown = await AsyncStorage.getItem(key)
      .then((value) => JSON.parse(value ?? '[]')).catch(() => []);
    return { ownerId, providers: Array.isArray(values) ? values.filter(canClear) : [] };
  }))).filter((receipt): receipt is DeviceErasure => receipt !== null);
}

export async function eraseDeviceWallet(
  receipt: DeviceErasure,
  sameOwnerOrSignedOut: () => boolean,
): Promise<'cleared' | 'shared_signins_retained'> {
  const ownerKey = getUserWalletStorageKey(receipt.ownerId);
  const removes = await Promise.allSettled([
    eraseDeletedOwnerCloudState(AsyncStorage, receipt.ownerId),
    eraseDeletedOwnerReportingPreference(receipt.ownerId),
    AsyncStorage.removeItem(ownerKey),
  ]);
  if (removes.some((r) => r.status === 'rejected')) {
    throw new Error('Could not finish clearing this device’s saved wallet');
  }
  if (Platform.OS !== 'ios' || receipt.providers.length === 0) return 'cleared';

  // The existing iOS WebView store partitions by partner domain, not by
  // LibreMiles user. Don't clear a shared domain when this device has another
  // owner's wallet (or an older unowned wallet); no other wallet is read.
  const keys = await AsyncStorage.getAllKeys();
  if (keys.some((key) => key === LEGACY_UNOWNED_STORAGE_KEY ||
      (key.startsWith(USER_STORAGE_KEY_PREFIX) && key !== ownerKey))) return 'shared_signins_retained';
  for (const provider of receipt.providers) {
    if (!sameOwnerOrSignedOut()) return 'shared_signins_retained';
    if (await clearPartnerSession(provider) !== 'cleared') {
      throw new Error('Could not clear a saved partner sign-in on this device');
    }
  }
  return 'cleared';
}
