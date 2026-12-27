import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { ProviderId } from '../types/wallet';

interface PartnerSessionNativeModule {
  preparePartnerStore?(ownerId: string, providerId: string): Promise<string>;
  clearOwnerPartnerStore?(ownerId: string, providerId: string): Promise<boolean>;
  clearOwnerPartnerStores?(ownerId: string): Promise<boolean>;
  hasPartnerData?(): Promise<boolean>;
  clearLegacyPartnerSignIns?(): Promise<boolean>;
}

const partnerSessionModule = requireOptionalNativeModule<PartnerSessionNativeModule>('PartnerSession');

export type PartnerSessionClearResult = 'cleared' | 'unavailable' | 'failed';

/** Never substitute a shared store when running in Expo Go or an older binary. */
export async function preparePartnerStore(ownerId: string, providerId: ProviderId): Promise<string | null> {
  try {
    const id = await partnerSessionModule?.preparePartnerStore?.(ownerId, providerId);
    return typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id : null;
  } catch { return null; }
}

/** Unlink only this provider, or clear all isolated stores for a confirmed deleted UID. */
export async function clearOwnedPartnerStores(ownerId: string, providerId?: ProviderId): Promise<PartnerSessionClearResult> {
  try {
    const ok = providerId !== undefined
      ? await partnerSessionModule?.clearOwnerPartnerStore?.(ownerId, providerId)
      : await partnerSessionModule?.clearOwnerPartnerStores?.(ownerId);
    return ok === undefined ? 'unavailable' : ok ? 'cleared' : 'failed';
  } catch { return 'failed'; }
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
