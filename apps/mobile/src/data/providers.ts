import { AccountCategory, ProviderId, RewardAccount } from '../types/wallet';

export interface ProviderCatalogEntry {
  id: Exclude<ProviderId, 'custom'>;
  programName: string;
  category: AccountCategory;
  defaultUnit: string;
}

export const POPULAR_PROVIDERS: ProviderCatalogEntry[] = [
  {
    id: 'air-india',
    programName: 'Air India Maharaja Club',
    category: 'airline',
    defaultUnit: 'points',
  },
  {
    id: 'indigo',
    programName: 'IndiGo BluChip',
    category: 'airline',
    defaultUnit: 'BluChips',
  },
  {
    id: 'marriott',
    programName: 'Marriott Bonvoy',
    category: 'hotel',
    defaultUnit: 'points',
  },
  {
    id: 'singapore-airlines',
    programName: 'Singapore KrisFlyer',
    category: 'airline',
    defaultUnit: 'miles',
  },
  {
    id: 'qatar-airways',
    programName: 'Qatar Privilege Club',
    category: 'airline',
    defaultUnit: 'Avios',
  },
  {
    id: 'virgin-atlantic',
    programName: 'Virgin Atlantic Flying Club',
    category: 'airline',
    defaultUnit: 'points',
  },
  {
    id: 'hdfc',
    programName: 'HDFC Infinia',
    category: 'card',
    defaultUnit: 'points',
  },
  {
    id: 'axis',
    programName: 'Axis EDGE Miles',
    category: 'card',
    defaultUnit: 'EDGE Miles',
  },
  {
    id: 'emirates',
    programName: 'Emirates Skywards',
    category: 'airline',
    defaultUnit: 'miles',
  },
  {
    id: 'accor',
    programName: 'ALL - Accor Live Limitless',
    category: 'hotel',
    defaultUnit: 'points',
  },
  {
    id: 'amex',
    programName: 'Amex Membership Rewards',
    category: 'card',
    defaultUnit: 'points',
  },
];

export const UNIT_OPTIONS = ['points', 'miles', 'BluChips', 'EDGE Miles', 'Avios'] as const;

export type ProviderAccountTarget =
  | { status: 'none' }
  | { status: 'single'; account: RewardAccount }
  | { status: 'multiple'; accounts: RewardAccount[] };

/**
 * Resolves existing manual personal accounts for a provider without silently guessing when
 * multiple entries share the same provider.
 */
export function resolveProviderAccountTarget(
  personalAccounts: RewardAccount[],
  providerId: ProviderId
): ProviderAccountTarget {
  if (providerId === 'custom') return { status: 'none' };
  const matches = personalAccounts.filter(
    (acc) => acc.source === 'manual' && acc.providerId === providerId
  );
  if (matches.length === 0) return { status: 'none' };
  if (matches.length === 1) return { status: 'single', account: matches[0]! };
  return { status: 'multiple', accounts: matches };
}
