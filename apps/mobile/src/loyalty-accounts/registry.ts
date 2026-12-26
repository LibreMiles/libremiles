import { ThemeMode } from '../theme/tokens';
import { ProviderId } from '../types/wallet';
import { accorIntegration } from './accor';
import { airIndiaIntegration } from './air-india';
import { britishAirwaysIntegration } from './british-airways';
import { emiratesIntegration } from './emirates';
import { indigoIntegration } from './indigo';
import { marriottIntegration } from './marriott';
import { qatarIntegration } from './qatar-airways';
import { krisflyerIntegration } from './singapore-airlines';
import { virginAtlanticIntegration } from './virgin-atlantic';
import {
  PartnerIntegrationAdapter,
  PartnerTierBadgeMeta,
  PartnerTierIconKind,
  PartnerTierThemeColors,
} from './types';

const PARTNER_INTEGRATIONS: Partial<Record<ProviderId, PartnerIntegrationAdapter>> = {
  accor: accorIntegration,
  'british-airways': britishAirwaysIntegration,
  emirates: emiratesIntegration,
  'air-india': airIndiaIntegration,
  indigo: indigoIntegration,
  marriott: marriottIntegration,
  'singapore-airlines': krisflyerIntegration,
  'qatar-airways': qatarIntegration,
  'virgin-atlantic': virginAtlanticIntegration,
};

/** Every partner whose site the app can open, and so may hold a sign-in for. */
export const PARTNER_INTEGRATION_IDS = Object.keys(PARTNER_INTEGRATIONS) as readonly ProviderId[];

export function getPartnerIntegration(
  providerId: ProviderId
): PartnerIntegrationAdapter | undefined {
  return PARTNER_INTEGRATIONS[providerId];
}

export interface ResolvedPartnerTierBadge {
  label: string;
  icon: PartnerTierIconKind;
  /** Theme-matched colors for known partner tiers, or null to use the neutral fallback palette */
  colors: PartnerTierThemeColors | null;
  known: boolean;
}

/** Unique display tiers for a partner, keeping catalog order and dropping alias keys. */
export function listPartnerTiers(providerId: ProviderId): PartnerTierBadgeMeta[] {
  const tierBadges = getPartnerIntegration(providerId)?.tierBadges;
  if (!tierBadges) return [];

  const seen = new Set<string>();
  const tiers: PartnerTierBadgeMeta[] = [];
  for (const meta of Object.values(tierBadges)) {
    const key = meta.label.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    tiers.push(meta);
  }
  return tiers;
}

/**
 * Provider-aware membership tier badge lookup.
 * Returns null when tier is absent, partner metadata when defined, or a readable neutral fallback for unknown tiers.
 */
export function resolvePartnerTierBadge(
  providerId: ProviderId,
  tier: string | null | undefined,
  themeMode: ThemeMode
): ResolvedPartnerTierBadge | null {
  if (typeof tier !== 'string') return null;
  const trimmed = tier.trim();
  if (!trimmed) return null;

  const adapter = getPartnerIntegration(providerId);
  const tierBadges = adapter?.tierBadges;
  if (tierBadges) {
    const normalized = trimmed.toLowerCase();
    const matched = Object.entries(tierBadges).find(([key]) => key.toLowerCase() === normalized)?.[1];
    if (matched) {
      return {
        label: matched.label,
        icon: matched.icon,
        colors: themeMode === 'dark' ? matched.dark : matched.light,
        known: true,
      };
    }
  }

  return {
    label: trimmed,
    icon: 'badge-check',
    colors: null,
    known: false,
  };
}

export type AutoSyncStatusLabel = 'Sync supported' | 'Auto-sync coming soon';

export interface AutoSyncStatus {
  supported: boolean;
  label: AutoSyncStatusLabel;
}

/** Map a partner adapter capability flag to the single shared UI status label. */
export function resolveAutoSyncStatus(
  adapter: Pick<PartnerIntegrationAdapter, 'automaticSyncAvailable'> | undefined
): AutoSyncStatus {
  const supported = adapter?.automaticSyncAvailable === true;
  return {
    supported,
    label: supported ? 'Sync supported' : 'Auto-sync coming soon',
  };
}

export function getProviderAutoSyncStatus(providerId: ProviderId): AutoSyncStatus {
  return resolveAutoSyncStatus(getPartnerIntegration(providerId));
}


export function supportsPartnerSetup(providerId: ProviderId, platform: string): boolean {
  return platform === 'ios' && getProviderAutoSyncStatus(providerId).supported;
}
