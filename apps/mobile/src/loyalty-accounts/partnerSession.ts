import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { fixturePagesFor } from './android-smoke/fixtures';
import { androidPartnerAvailable } from './androidPartnerRollout';
import type { ProviderId } from '../types/wallet';

type AndroidPartnerMessage = { tag: number; url: string; data: string };

type AndroidPartnerKeyboardOverlap = { tag: number; bottomInset: number };

interface PartnerSessionNativeModule {
  addListener?(
    event: 'partnerMessage',
    listener: (message: AndroidPartnerMessage) => void,
  ): { remove(): void };
  addListener?(
    event: 'partnerKeyboardOverlap',
    listener: (event: AndroidPartnerKeyboardOverlap) => void,
  ): { remove(): void };
  addListener?(
    event: 'partnerNavigationBlocked',
    listener: (event: { tag: number }) => void,
  ): { remove(): void };
  supportsAndroidProfiles?(): boolean;
  isAndroidSmokeBuild?(): boolean;
  isIOSSmokeBuild?(): boolean;
  bindAndroidProfile?(
    tag: number,
    owner: string,
    provider: string,
    smokePages: string | null,
  ): Promise<'ready' | 'pending' | 'unavailable'>;
  clearAndroidProfile?(
    owner: string,
    provider: string,
  ): Promise<'cleared' | 'retired' | 'failed'>;
  clearAndroidOwner?(owner: string): Promise<boolean>;
  preparePartnerStore?(ownerId: string, providerId: string): Promise<string>;
  clearOwnerPartnerStore?(
    ownerId: string,
    providerId: string,
  ): Promise<boolean>;
  clearOwnerPartnerStores?(ownerId: string): Promise<boolean>;
  hasPartnerData?(): Promise<boolean>;
  clearLegacyPartnerSignIns?(): Promise<boolean>;
}

const partnerSessionModule =
  requireOptionalNativeModule<PartnerSessionNativeModule>('PartnerSession');

export type PartnerSessionClearResult = 'cleared' | 'unavailable' | 'failed';

/** Never substitute a shared store when running in Expo Go or an older binary. */
export async function preparePartnerStore(
  ownerId: string,
  providerId: ProviderId,
): Promise<string | null> {
  try {
    const id = await partnerSessionModule?.preparePartnerStore?.(
      ownerId,
      providerId,
    );
    return typeof id === 'string' &&
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
      ? id
      : null;
  } catch {
    return null;
  }
}

/** Unlink only this provider, or clear all isolated stores for a confirmed deleted UID. */
export async function clearOwnedPartnerStores(
  ownerId: string,
  providerId?: ProviderId,
): Promise<PartnerSessionClearResult> {
  try {
    if (Platform.OS === 'android') {
      if (providerId === undefined) {
        // An older/manual-only Android build without this method cannot have
        // created profiles. A real native failure, by contrast, keeps the receipt.
        if (typeof partnerSessionModule?.clearAndroidOwner !== 'function') {
          // A profile-capable installation missing its erase method cannot
          // prove cleanup; only truly older/Expo Go builds may skip it.
          return typeof partnerSessionModule?.bindAndroidProfile === 'function'
            ? 'unavailable'
            : 'cleared';
        }
        return (await partnerSessionModule.clearAndroidOwner(ownerId)) === true
          ? 'cleared'
          : 'failed';
      }
      if (typeof partnerSessionModule?.clearAndroidProfile !== 'function')
        return 'unavailable';
      const result = await partnerSessionModule.clearAndroidProfile(
        ownerId,
        providerId,
      );
      // Chromium may only remove the files on restart. 'retired' confirms the
      // old profile no longer binds, so a new partner setup won't reuse it.
      return result === 'cleared' || result === 'retired'
        ? 'cleared'
        : 'failed';
    }
    if (Platform.OS !== 'ios') return 'unavailable';
    if (providerId !== undefined) {
      if (typeof partnerSessionModule?.clearOwnerPartnerStore !== 'function')
        return 'unavailable';
      return (await partnerSessionModule.clearOwnerPartnerStore(
        ownerId,
        providerId,
      )) === true
        ? 'cleared'
        : 'failed';
    }
    if (typeof partnerSessionModule?.clearOwnerPartnerStores !== 'function')
      return 'unavailable';
    return (await partnerSessionModule.clearOwnerPartnerStores(ownerId)) ===
      true
      ? 'cleared'
      : 'failed';
  } catch {
    return 'failed';
  }
}

export function canClearLegacyPartnerSignIns(): boolean {
  return (
    Platform.OS === 'ios' &&
    typeof partnerSessionModule?.clearLegacyPartnerSignIns === 'function'
  );
}

/** Use only after explicit consent that the old iOS store is shared. */
export async function clearLegacyPartnerSignIns(): Promise<PartnerSessionClearResult> {
  if (
    Platform.OS !== 'ios' ||
    typeof partnerSessionModule?.clearLegacyPartnerSignIns !== 'function'
  ) {
    return 'unavailable';
  }
  try {
    return (await partnerSessionModule.clearLegacyPartnerSignIns())
      ? 'cleared'
      : 'failed';
  } catch {
    return 'failed';
  }
}

/** null means the installed native module could not prove that the store is empty. */
export async function hasPartnerSiteData(): Promise<boolean | null> {
  try {
    const result = await partnerSessionModule?.hasPartnerData?.();
    return typeof result === 'boolean' ? result : null;
  } catch {
    return null;
  }
}

export function isAndroidPartnerSmokeBuild(): boolean {
  return (
    Platform.OS === 'android' &&
    partnerSessionModule?.isAndroidSmokeBuild?.() === true
  );
}

export function usesAndroidPartnerFixture(): boolean {
  return (
    isAndroidPartnerSmokeBuild() &&
    process.env.EXPO_PUBLIC_ANDROID_PARTNER_SMOKE === 'true'
  );
}

export function isIOSPartnerSmokeBuild(): boolean {
  return (
    Platform.OS === 'ios' && partnerSessionModule?.isIOSSmokeBuild?.() === true
  );
}

export function usesIOSPartnerFixture(): boolean {
  return (
    isIOSPartnerSmokeBuild() &&
    process.env.EXPO_PUBLIC_IOS_PARTNER_SMOKE === 'true'
  );
}

export function usesPartnerFixture(): boolean {
  return usesAndroidPartnerFixture() || usesIOSPartnerFixture();
}

/** Native Android offers the implemented adapters when isolated profiles exist. Expo Go stays manual. */
export function supportsPartnerBrowser(provider: ProviderId): boolean {
  if (Platform.OS === 'ios') return true;
  if (Platform.OS !== 'android') return false;
  try {
    return androidPartnerAvailable(provider, {
      isolatedProfiles:
        partnerSessionModule?.supportsAndroidProfiles?.() === true,
      smokePackage: partnerSessionModule?.isAndroidSmokeBuild?.() === true,
      fixtureRequested:
        process.env.EXPO_PUBLIC_ANDROID_PARTNER_SMOKE === 'true',
    });
  } catch {
    return false;
  }
}

export async function bindAndroidPartnerProfile(
  tag: number,
  owner: string,
  provider: ProviderId,
) {
  try {
    const pages = usesAndroidPartnerFixture()
      ? fixturePagesFor(provider)
      : null;
    return (
      (await partnerSessionModule?.bindAndroidProfile?.(
        tag,
        owner,
        provider,
        pages ? JSON.stringify(pages) : null,
      )) ?? 'unavailable'
    );
  } catch {
    return 'unavailable';
  }
}

export function observeAndroidPartnerMessages(
  listener: (message: AndroidPartnerMessage) => void,
) {
  return partnerSessionModule?.addListener?.('partnerMessage', listener);
}

export function observeAndroidPartnerKeyboardOverlap(
  listener: (event: AndroidPartnerKeyboardOverlap) => void,
) {
  return partnerSessionModule?.addListener?.(
    'partnerKeyboardOverlap',
    listener,
  );
}

export function observeAndroidPartnerNavigationBlocked(
  listener: (event: { tag: number }) => void,
) {
  return partnerSessionModule?.addListener?.(
    'partnerNavigationBlocked',
    listener,
  );
}
