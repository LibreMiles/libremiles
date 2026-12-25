import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { ProviderId, RewardAccount } from '../types/wallet';
import { clearPartnerSession, hasPartnerSiteData } from '../loyalty-accounts/partnerSession';
import { getPartnerIntegration, PARTNER_INTEGRATION_IDS } from '../loyalty-accounts/registry';
import { clearLocalOwnerReportingPreference, eraseDeletedOwnerReportingPreference } from '../observability/syncReportingPreference';
import { clearLocalOwnerCloudState, eraseDeletedOwnerCloudState } from './cloudWallet';
import { getUserWalletStorageKey, LEGACY_UNOWNED_STORAGE_KEY, USER_STORAGE_KEY_PREFIX } from './walletStore';

const RECEIPT_PREFIX = 'libremiles.wallet.erasure.v1:';
const PARTNER_SITE_OPENED_PREFIX = 'libremiles.wallet.partner-site-opened.v1:';
const partnerSiteOpenedKey = (ownerId: string) => PARTNER_SITE_OPENED_PREFIX + encodeURIComponent(ownerId);

/**
 * Records that this owner opened a partner site. An owner who closes it before
 * an account is saved has no wallet on disk, so without this the shared-device
 * guard in eraseDeviceWallet could not see them.
 */
export function rememberPartnerSiteOpened(ownerId: string): Promise<void> {
  return AsyncStorage.setItem(partnerSiteOpenedKey(ownerId), '1');
}

export function isErasablePartner(provider: unknown): provider is ProviderId {
  // Re-use the integration catalog; the native module independently restricts
  // the actual domain scope. Never pass an arbitrary domain to WebKit.
  return typeof provider === 'string' && getPartnerIntegration(provider as ProviderId)?.providerId === provider;
}

export type DeviceErasure = { ownerId: string; providers: ProviderId[] };

export function createDeviceErasure(ownerId: string, accounts: readonly RewardAccount[]): DeviceErasure {
  const providers = accounts.filter((account) => account.syncMemberKey && isErasablePartner(account.providerId))
    .map((account) => account.providerId).filter(isErasablePartner);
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
    return { ownerId, providers: Array.isArray(values) ? values.filter(isErasablePartner) : [] };
  }))).filter((receipt): receipt is DeviceErasure => receipt !== null);
}

export async function eraseDeviceWallet(
  receipt: DeviceErasure,
  sameOwnerOrSignedOut: () => boolean,
  allowPartnerCleanup = false,
): Promise<'cleared' | 'shared_signins_retained'> {
  const ownerKey = getUserWalletStorageKey(receipt.ownerId);
  const removes = await Promise.allSettled([
    eraseDeletedOwnerCloudState(AsyncStorage, receipt.ownerId),
    eraseDeletedOwnerReportingPreference(receipt.ownerId),
    AsyncStorage.removeItem(ownerKey),
    AsyncStorage.removeItem(partnerSiteOpenedKey(receipt.ownerId)),
  ]);
  if (removes.some((r) => r.status === 'rejected')) {
    throw new Error('Could not finish clearing this device’s saved wallet');
  }
  if (Platform.OS !== 'ios') return 'cleared';
  if (!sameOwnerOrSignedOut()) return 'shared_signins_retained';

  // The existing iOS WebView store partitions by partner domain, not by
  // LibreMiles user. Don't clear a shared domain when this device has another
  // owner's wallet (or an older unowned wallet), or another owner has opened a
  // partner site; no other wallet is read.
  const keys = await AsyncStorage.getAllKeys();
  if (keys.some((key) => key === LEGACY_UNOWNED_STORAGE_KEY ||
      (key.startsWith(USER_STORAGE_KEY_PREFIX) && key !== ownerKey) ||
      key.startsWith(PARTNER_SITE_OPENED_PREFIX))) return 'shared_signins_retained';
  // An old receipt does not prove who last used a shared WebView store.
  // Only the uninterrupted, just-confirmed deletion can clear partner sign-ins.
  // It clears every partner, since one opened but closed before an account was
  // saved is not in the receipt.
  if (allowPartnerCleanup) {
    const linked = new Set(receipt.providers);
    const unlinked = PARTNER_INTEGRATION_IDS.filter((provider) => !linked.has(provider));
    for (const provider of [...linked, ...unlinked]) {
      if (!sameOwnerOrSignedOut()) return 'shared_signins_retained';
      // An unlinked partner that can't be cleared is reported by the check below.
      if (await clearPartnerSession(provider) !== 'cleared' && linked.has(provider)) {
        throw new Error('Could not clear a saved partner sign-in on this device');
      }
    }
  }
  if (!sameOwnerOrSignedOut()) return 'shared_signins_retained';
  // Report anything still in the store: recovery clears nothing, and an
  // unlinked partner may have failed to clear.
  return (await hasPartnerSiteData()) === false ? 'cleared' : 'shared_signins_retained';
}

export async function eraseUnconfirmedDeviceWallet(ownerId: string): Promise<void> {
  // Caller requires explicit device-only consent while signed out. Cloud
  // deletion isn't proven: don't revoke Auth, touch WebKit, or retire the UID.
  const results = await Promise.allSettled([
    clearLocalOwnerCloudState(AsyncStorage, ownerId),
    clearLocalOwnerReportingPreference(ownerId),
    AsyncStorage.removeItem(getUserWalletStorageKey(ownerId)),
    AsyncStorage.removeItem(partnerSiteOpenedKey(ownerId)),
  ]);
  if (results.some((r) => r.status === 'rejected')) throw new Error('Could not clear the saved wallet on this device');
}
