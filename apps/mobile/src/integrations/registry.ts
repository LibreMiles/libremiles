import { ProviderId } from '../types/wallet';
import { airIndiaIntegration } from './air-india';
import { PartnerIntegrationAdapter } from './types';

const PARTNER_INTEGRATIONS: Partial<Record<ProviderId, PartnerIntegrationAdapter>> = {
  'air-india': airIndiaIntegration,
};

export function getPartnerIntegration(
  providerId: ProviderId
): PartnerIntegrationAdapter | undefined {
  return PARTNER_INTEGRATIONS[providerId];
}

export type AutoSyncStatusLabel = 'Auto-sync supported' | 'Auto-sync coming soon';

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
    label: supported ? 'Auto-sync supported' : 'Auto-sync coming soon',
  };
}

export function getProviderAutoSyncStatus(providerId: ProviderId): AutoSyncStatus {
  return resolveAutoSyncStatus(getPartnerIntegration(providerId));
}
