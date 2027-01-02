import type {
  AccountCategory,
  ProviderId,
  RewardAccount,
} from '../types/wallet';

export interface ProviderCatalogEntry {
  id: Exclude<ProviderId, 'custom'>;
  programName: string;
  category: AccountCategory;
  defaultUnit: string;
  /** Explicitly unavailable for setup. Unmarked catalog entries can appear in Coming soon until setup is ready. */
  setupAvailability?: 'planned';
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
    id: 'emirates',
    programName: 'Emirates Skywards',
    category: 'airline',
    defaultUnit: 'miles',
  },
  {
    id: 'british-airways',
    programName: 'British Airways Club',
    category: 'airline',
    defaultUnit: 'Avios',
  },
  {
    id: 'cathay-pacific',
    programName: 'Cathay Asia Miles',
    category: 'airline',
    defaultUnit: 'Asia Miles',
  },
  {
    id: 'united',
    programName: 'United MileagePlus',
    category: 'airline',
    defaultUnit: 'miles',
  },
  {
    id: 'flying-blue',
    programName: 'Air France-KLM Flying Blue',
    category: 'airline',
    defaultUnit: 'miles',
  },
  {
    id: 'aeroplan',
    programName: 'Air Canada Aeroplan',
    category: 'airline',
    defaultUnit: 'points',
  },
  {
    id: 'etihad',
    programName: 'Etihad Guest',
    category: 'airline',
    defaultUnit: 'Guest Miles',
  },
  {
    id: 'turkish-airlines',
    programName: 'Turkish Miles&Smiles',
    category: 'airline',
    defaultUnit: 'miles',
  },
  {
    id: 'vietnam-airlines',
    programName: 'Vietnam Airlines Lotusmiles',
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
    id: 'ihg',
    programName: 'IHG One Rewards',
    category: 'hotel',
    defaultUnit: 'points',
  },
  {
    id: 'hilton',
    programName: 'Hilton Honors',
    category: 'hotel',
    defaultUnit: 'points',
  },
  {
    id: 'itc',
    programName: 'Club ITC',
    category: 'hotel',
    defaultUnit: 'Green Points',
  },
  {
    id: 'wyndham',
    programName: 'Wyndham Rewards',
    category: 'hotel',
    defaultUnit: 'points',
  },
  {
    id: 'radisson',
    programName: 'Radisson Rewards',
    category: 'hotel',
    defaultUnit: 'points',
  },
];

export const UNIT_OPTIONS = [
  'points',
  'miles',
  'BluChips',
  'Avios',
  'Asia Miles',
  'Guest Miles',
  'Green Points',
] as const;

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
  providerId: ProviderId,
): ProviderAccountTarget {
  if (providerId === 'custom') return { status: 'none' };
  const matches = personalAccounts.filter(
    (acc) => acc.source === 'manual' && acc.providerId === providerId,
  );
  if (matches.length === 0) return { status: 'none' };
  if (matches.length === 1) return { status: 'single', account: matches[0]! };
  return { status: 'multiple', accounts: matches };
}

/** Catalog programs that match a wallet search and are not already in the wallet. */
export function unmatchedCatalogProvidersForSearch(
  query: string,
  filter: 'all' | AccountCategory,
  accounts: ReadonlyArray<Pick<RewardAccount, 'providerId'>>,
): ProviderCatalogEntry[] {
  const searchTerm = query.trim().toLowerCase();
  if (!searchTerm) return [];
  const added = new Set(accounts.map((account) => account.providerId));
  return POPULAR_PROVIDERS.filter((provider) => {
    if (added.has(provider.id) || provider.setupAvailability === 'planned')
      return false;
    if (filter !== 'all' && provider.category !== filter) return false;
    return (
      provider.programName.toLowerCase().includes(searchTerm) ||
      provider.defaultUnit.toLowerCase().includes(searchTerm)
    );
  });
}
