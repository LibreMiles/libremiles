import { requireOptionalNativeModule } from 'expo';
import type { ProviderId } from '../types/wallet';

interface PartnerSessionNativeModule {
  clear(): Promise<boolean>;
  clearProvider?(providerId: string): Promise<boolean>;
}

const partnerSessionModule = requireOptionalNativeModule<PartnerSessionNativeModule>('AirIndiaSession');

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
