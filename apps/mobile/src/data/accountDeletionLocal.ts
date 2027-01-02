import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { ProviderId, RewardAccount } from '../types/wallet';
import {
  clearOwnedPartnerStores,
  hasPartnerSiteData,
} from '../loyalty-accounts/partnerSession';
import { getPartnerIntegration } from '../loyalty-accounts/registry';
import {
  clearLocalOwnerReportingPreference,
  eraseDeletedOwnerReportingPreference,
} from '../observability/syncReportingPreference';
import {
  clearLocalOwnerCloudState,
  eraseDeletedOwnerCloudState,
} from './cloudWallet';
import { getUserWalletStorageKey } from './walletStore';

const RECEIPT_PREFIX = 'libremiles.wallet.erasure.v1:';
export function isErasablePartner(provider: unknown): provider is ProviderId {
  // Re-use the integration catalog; the native module independently restricts
  // the actual domain scope. Never pass an arbitrary domain to WebKit.
  return (
    typeof provider === 'string' &&
    getPartnerIntegration(provider as ProviderId)?.providerId === provider
  );
}

export type DeviceErasure = { ownerId: string; providers: ProviderId[] };

export function createDeviceErasure(
  ownerId: string,
  accounts: readonly RewardAccount[],
): DeviceErasure {
  const providers = accounts
    .filter(
      (account) =>
        account.syncMemberKey && isErasablePartner(account.providerId),
    )
    .map((account) => account.providerId)
    .filter(isErasablePartner);
  return { ownerId, providers: [...new Set(providers)] };
}

export function rememberDeviceErasure(receipt: DeviceErasure): Promise<void> {
  return AsyncStorage.setItem(
    RECEIPT_PREFIX + receipt.ownerId,
    JSON.stringify(receipt.providers),
  );
}

export function forgetDeviceErasure(ownerId: string): Promise<void> {
  return AsyncStorage.removeItem(RECEIPT_PREFIX + ownerId);
}

export async function readDeviceErasures(): Promise<DeviceErasure[]> {
  const keys = (await AsyncStorage.getAllKeys()).filter((key) =>
    key.startsWith(RECEIPT_PREFIX),
  );
  return (
    await Promise.all(
      keys.map(async (key) => {
        const ownerId = key.slice(RECEIPT_PREFIX.length);
        if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(ownerId))
          return null;
        // Presence of this owner-specific key is the confirmed receipt. If its
        // provider list cannot be read, owner-scoped receipts still fence hydration.
        const values: unknown = await AsyncStorage.getItem(key)
          .then((value) => JSON.parse(value ?? '[]'))
          .catch(() => []);
        return {
          ownerId,
          providers: Array.isArray(values)
            ? values.filter(isErasablePartner)
            : [],
        };
      }),
    )
  ).filter((receipt): receipt is DeviceErasure => receipt !== null);
}

export async function eraseDeviceWallet(
  receipt: DeviceErasure,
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
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return 'cleared';
  // Both immediate confirmation and receipt recovery prove the same exact UID.
  // An abandoned sign-in has no Wallet row but does have a native owner binding.
  // Never clear the old default store automatically, even for a linked partner.
  if ((await clearOwnedPartnerStores(receipt.ownerId)) !== 'cleared') {
    throw new Error(
      'Could not finish removing private partner sign-ins on this device',
    );
  }
  return Platform.OS === 'android' || (await hasPartnerSiteData()) === false
    ? 'cleared'
    : 'shared_signins_retained';
}

export async function eraseUnconfirmedDeviceWallet(
  ownerId: string,
): Promise<void> {
  // Caller requires explicit device-only consent while signed out. Cloud
  // deletion isn't proven: don’t revoke Auth, alter browser profiles, or retire the UID.
  const results = await Promise.allSettled([
    clearLocalOwnerCloudState(AsyncStorage, ownerId),
    clearLocalOwnerReportingPreference(ownerId),
    AsyncStorage.removeItem(getUserWalletStorageKey(ownerId)),
  ]);
  if (results.some((r) => r.status === 'rejected'))
    throw new Error('Could not clear the saved wallet on this device');
}
