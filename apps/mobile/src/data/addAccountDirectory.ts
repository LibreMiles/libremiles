import type {
  AccountCategory,
  ActiveModalScreen,
  ProviderId,
  RewardAccount,
} from '../types/wallet';
import type { ProviderCatalogEntry } from './providers';

export type SetupFilter = 'available' | 'connected' | 'planned';
type SavedAccount = Pick<
  RewardAccount,
  | 'id'
  | 'programName'
  | 'providerId'
  | 'category'
  | 'unit'
  | 'source'
  | 'balance'
  | 'membershipTier'
  | 'syncStatus'
  | 'statusText'
  | 'updatedAt'
  | 'lastSyncedAt'
>;
export type AddDirectoryRow =
  | {
      kind: 'available' | 'planned';
      key: string;
      name: string;
      providerId: ProviderId;
      provider: ProviderCatalogEntry;
    }
  | {
      kind: 'connected';
      key: string;
      name: string;
      providerId: ProviderId;
      accountId: string;
      provider?: ProviderCatalogEntry;
      position: number;
      count: number;
      canAddAnother: boolean;
      canOpenSetup: boolean;
      balance: number;
      unit: string;
      membershipTier?: string;
      source: SavedAccount['source'];
      syncStatus: SavedAccount['syncStatus'];
      statusText: string;
      updatedAt: string;
      lastSyncedAt?: string;
    };

/** Manual editing is a signed-in native Wallet feature, independent of partner sync. */
export const supportsManualWallet = (platform: string) =>
  platform === 'ios' || platform === 'android';

export function manualEntryForProvider(
  provider: ProviderCatalogEntry,
): Extract<ActiveModalScreen, { type: 'manual' }> {
  return {
    type: 'manual',
    prefillProviderId: provider.id,
    prefillProgram: provider.programName,
    prefillCategory: provider.category,
    prefillUnit: provider.defaultUnit,
  };
}

export function addAccountDirectory(
  catalog: readonly ProviderCatalogEntry[],
  accounts: readonly SavedAccount[],
  availability: SetupFilter,
  category: 'all' | AccountCategory,
  query: string,
  supportsPilot: (id: ProviderId) => boolean,
  manualSetup = false,
) {
  const term = query.trim().toLowerCase();
  const includes = (...values: string[]) =>
    values.some((value) => value.toLowerCase().includes(term));
  const catalogById = new Map<ProviderId, ProviderCatalogEntry>(
    catalog.map((provider) => [provider.id, provider]),
  );
  const saved = accounts.filter((account) => account.source !== 'demo');
  const byProvider = new Map<ProviderId, SavedAccount[]>();
  for (const account of saved) {
    const group = byProvider.get(account.providerId) ?? [];
    group.push(account);
    byProvider.set(account.providerId, group);
  }
  const matchesProvider = (p: ProviderCatalogEntry) =>
    includes(p.programName, p.id.replace(/-/g, ' '), p.defaultUnit, p.category);
  const matchesAccount = (a: SavedAccount) => {
    const provider = catalogById.get(a.providerId);
    return (
      includes(a.programName, a.unit, a.category) ||
      (provider !== undefined && matchesProvider(provider))
    );
  };
  const providers = catalog.filter(
    (p) =>
      (category === 'all' || p.category === category) && matchesProvider(p),
  );
  const available = providers.filter(
    (p) =>
      !byProvider.has(p.id) &&
      p.setupAvailability !== 'planned' &&
      (manualSetup || supportsPilot(p.id)),
  );
  const comingSoon = providers.filter(
    (p) =>
      !byProvider.has(p.id) &&
      (p.setupAvailability === 'planned' ||
        (!manualSetup && !supportsPilot(p.id))),
  );
  const connected: AddDirectoryRow[] = saved
    .filter(
      (a) =>
        (category === 'all' || a.category === category) && matchesAccount(a),
    )
    .map((account) => {
      const provider = catalogById.get(account.providerId);
      const group = provider ? byProvider.get(account.providerId)! : [account];
      const position = group.indexOf(account) + 1;
      const manualOnly = group.every((entry) => entry.source === 'manual');
      return {
        kind: 'connected',
        key: account.id,
        name: account.programName,
        providerId: account.providerId,
        accountId: account.id,
        provider,
        position,
        count: group.length,
        balance: account.balance,
        unit: account.unit,
        membershipTier: account.membershipTier,
        source: account.source,
        syncStatus: account.syncStatus,
        statusText: account.statusText,
        updatedAt: account.updatedAt,
        lastSyncedAt: account.lastSyncedAt,
        canAddAnother: false,
        canOpenSetup: Boolean(
          provider &&
            position === 1 &&
            manualOnly &&
            supportsPilot(provider.id) &&
            provider.setupAvailability !== 'planned',
        ),
      };
    });
  const searchFallback = Boolean(
    term &&
      availability === 'available' &&
      !available.length &&
      connected.length,
  );
  const listed = availability === 'planned' ? comingSoon : available;
  const rows: AddDirectoryRow[] =
    availability === 'connected' || searchFallback
      ? connected
      : listed.map((provider) => ({
          kind: availability === 'planned' ? 'planned' : 'available',
          key: provider.id,
          name: provider.programName,
          providerId: provider.id,
          provider,
        }));
  return {
    rows,
    searchFallback,
    otherConnectedMatches:
      term && availability === 'available' && available.length
        ? connected.length
        : 0,
    hasPlanned: catalog.some(
      (p) =>
        p.setupAvailability === 'planned' ||
        (!manualSetup && !supportsPilot(p.id)),
    ),
    offerCustom: false,
  };
}
