import { ProviderId } from '../types/wallet';

export type PartnerProviderId = Exclude<ProviderId, 'custom'>;

export interface PartnerLoginEntry {
  officialUrl: string;
  /** Verified hostname allowed when opening the official website */
  officialHost: string;
  /** Partner-specific instructions shown in provider selection and account details */
  accountInstructions: string;
  /** Message displayed after returning from the official provider browser */
  returnedMessage: string;
}

export interface PartnerIntegrationAdapter {
  providerId: PartnerProviderId;
  automaticSyncAvailable: boolean;
  loginEntry: PartnerLoginEntry;
}

export interface PartnerPortalLaunchResult {
  ok: boolean;
  status: 'returned_from_browser' | 'blocked' | 'unavailable' | 'error';
  url?: string;
  message: string;
}
