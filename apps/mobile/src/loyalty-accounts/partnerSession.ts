import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { fixturePagesFor } from './android-smoke/fixtures';
import { androidPartnerAvailable } from './androidPartnerRollout';
import type { ProviderId } from '../types/wallet';

type AndroidPartnerMessage = { tag: number; url: string; data: string };

interface PartnerSessionNativeModule {
  addListener?(event: 'partnerMessage', listener: (message: AndroidPartnerMessage) => void): { remove(): void };
  clear?(): Promise<boolean>;
  supportsAndroidProfiles?(): boolean;
  isAndroidSmokeBuild?(): boolean;
  bindAndroidProfile?(tag: number, owner: string, provider: string, smokePages: string | null): Promise<'ready' | 'pending' | 'unavailable'>;
  clearAndroidProfile?(owner: string, provider: string): Promise<'cleared' | 'retired' | 'failed'>;
  clearAndroidOwner?(owner: string): Promise<boolean>;
  hasPartnerData?(): Promise<boolean>;
  clearProvider?(providerId: string): Promise<boolean>;
}

const partnerSessionModule = requireOptionalNativeModule<PartnerSessionNativeModule>('PartnerSession');

export type PartnerSessionClearResult = 'cleared' | 'unavailable' | 'failed';

/**
 * Clears WebView site data and cookies for an allowlisted synced partner domain
 * inside the app-local iOS WKWebsiteDataStore without reading or exposing values to JS.
 */
export async function clearPartnerSession(providerId: ProviderId, ownerId?: string): Promise<PartnerSessionClearResult> {
  if (!partnerSessionModule) {
    return 'unavailable';
  }
  try {
    if (Platform.OS === 'android') {
      if (!ownerId || !partnerSessionModule.clearAndroidProfile) return 'unavailable';
      const result = await partnerSessionModule.clearAndroidProfile(ownerId, providerId);
      return result === 'cleared' || result === 'retired' ? 'cleared' : 'failed';
    }
    if (typeof partnerSessionModule.clearProvider === 'function') {
      const cleared = await partnerSessionModule.clearProvider(providerId);
      return cleared ? 'cleared' : 'failed';
    }
    if (providerId === 'air-india' && partnerSessionModule.clear) {
      const cleared = await partnerSessionModule.clear();
      return cleared ? 'cleared' : 'failed';
    }
    return 'unavailable';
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
  return Platform.OS === 'android' && partnerSessionModule?.isAndroidSmokeBuild?.() === true;
}

export function usesAndroidPartnerFixture(): boolean {
  return isAndroidPartnerSmokeBuild() && process.env.EXPO_PUBLIC_ANDROID_PARTNER_SMOKE === 'true';
}

/** Android approval is per partner; the manual beta and Expo Go do not get live connectors. */
export function supportsPartnerBrowser(provider: ProviderId): boolean {
  if (Platform.OS === 'ios') return true;
  if (Platform.OS !== 'android') return false;
  try {
    return androidPartnerAvailable(provider, {
      isolatedProfiles: partnerSessionModule?.supportsAndroidProfiles?.() === true,
      smokePackage: partnerSessionModule?.isAndroidSmokeBuild?.() === true,
      fixtureRequested: process.env.EXPO_PUBLIC_ANDROID_PARTNER_SMOKE === 'true',
      authorizedProviders: process.env.EXPO_PUBLIC_ANDROID_PARTNER_SYNC_PROVIDERS ?? '',
    });
  } catch {
    return false;
  }
}

export async function bindAndroidPartnerProfile(tag: number, owner: string, provider: ProviderId) {
  try {
    const pages = usesAndroidPartnerFixture() ? fixturePagesFor(provider) : null;
    return await partnerSessionModule?.bindAndroidProfile?.(tag, owner, provider, pages ? JSON.stringify(pages) : null) ?? 'unavailable';
  } catch {
    return 'unavailable';
  }
}

export async function clearAndroidPartnerOwner(owner: string): Promise<boolean> {
  try {
    // Builds without the module cannot have created an Android partner profile.
    return await partnerSessionModule?.clearAndroidOwner?.(owner) ?? true;
  } catch {
    return false;
  }
}

export function observeAndroidPartnerMessages(listener: (message: AndroidPartnerMessage) => void) {
  return partnerSessionModule?.addListener?.('partnerMessage', listener);
}
