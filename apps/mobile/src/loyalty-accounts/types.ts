import type { ProviderId } from '../types/wallet';

export type PartnerProviderId = Exclude<ProviderId, 'custom'>;

export type PartnerTierIconKind =
  | 'feather-wing'
  | 'crest-star'
  | 'crown-crest'
  | 'diamond-crest'
  | 'badge-check';

export interface PartnerTierThemeColors {
  bg: string;
  text: string;
  border: string;
}

export interface PartnerTierBadgeMeta {
  /** Display label for this partner tier */
  label: string;
  /** Local LibreMiles UI icon identifier */
  icon: PartnerTierIconKind;
  light: PartnerTierThemeColors;
  dark: PartnerTierThemeColors;
}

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
  tierBadges?: Record<string, PartnerTierBadgeMeta>;
}

export interface PartnerPortalLaunchResult {
  ok: boolean;
  status: 'returned_from_browser' | 'blocked' | 'unavailable' | 'error';
  url?: string;
  message: string;
}
