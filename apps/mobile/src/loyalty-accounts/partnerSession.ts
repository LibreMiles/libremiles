import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { ProviderId } from '../types/wallet';

interface PartnerSessionNativeModule {
  clear(): Promise<boolean>;
  hasPartnerData?(): Promise<boolean>;
  clearLegacyPartnerSignIns?(): Promise<boolean>;
  clearProvider?(providerId: string): Promise<boolean>;
}

const partnerSessionModule = requireOptionalNativeModule<PartnerSessionNativeModule>('PartnerSession');

export type PartnerSessionClearResult = 'cleared' | 'unavailable' | 'failed';

/**
 * Clears WebView site data and cookies for an allowlisted synced partner domain
 * inside the app-local iOS WKWebsiteDataStore without reading or exposing values to JS.
 */
export async function clearPartnerSession(providerId: ProviderId): Promise<PartnerSessionClearResult> {
  if (!partnerSessionModule) {
    return 'unavailable';
  }
  try {
    if (typeof partnerSessionModule.clearProvider === 'function') {
      const cleared = await partnerSessionModule.clearProvider(providerId);
      return cleared ? 'cleared' : 'failed';
    }
    if (providerId === 'air-india') {
      const cleared = await partnerSessionModule.clear();
      return cleared ? 'cleared' : 'failed';
    }
    return 'unavailable';
  } catch {
    return 'failed';
  }
}

export function canClearLegacyPartnerSignIns(): boolean {
  return Platform.OS === 'ios' && typeof partnerSessionModule?.clearLegacyPartnerSignIns === 'function';
}

/** Use only after explicit consent that the old iOS store is shared. */
export async function clearLegacyPartnerSignIns(): Promise<PartnerSessionClearResult> {
  if (Platform.OS !== 'ios' || typeof partnerSessionModule?.clearLegacyPartnerSignIns !== 'function') {
    return 'unavailable';
  }
  try {
    return (await partnerSessionModule.clearLegacyPartnerSignIns()) ? 'cleared' : 'failed';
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
