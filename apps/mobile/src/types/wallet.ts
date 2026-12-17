export type WalletMode = 'personal' | 'demo';

export type ThemePreference = 'light' | 'dark' | 'system';

export type TabRoute = 'wallet' | 'accounts' | 'feed' | 'expiries' | 'settings';

export type AccountCategory = 'airline' | 'hotel' | 'card' | 'other';

export type ProviderId =
  | 'air-india'
  | 'indigo'
  | 'marriott'
  | 'singapore-airlines'
  | 'hdfc'
  | 'axis'
  | 'accor'
  | 'amex'
  | 'emirates'
  | 'custom';

export type SyncStatus = 'manual' | 'synced' | 'stale' | 'demo';

export interface ExpiryBatch {
  id: string;
  amount: number;
  unit: string;
  /** Calendar date in YYYY-MM-DD format */
  date: string;
  confirmed: boolean;
  note?: string;
}

export interface RewardAccount {
  id: string;
  programName: string;
  providerId: ProviderId;
  category: AccountCategory;
  balance: number;
  unit: string;
  /** Optional single calendar date in YYYY-MM-DD format for manual entries */
  expiryDate: string | null;
  /** Confirmed vs manual/estimated expiry status */
  expiryConfirmed: boolean;
  batches?: ExpiryBatch[];
  source: 'manual' | 'demo';
  syncStatus: SyncStatus;
  statusText: string;
  updatedAt: string;
  history?: number[];
}

export interface FeedItem {
  id: string;
  title: string;
  summary: string;
  body: string[];
  providerId: ProviderId;
  providerName: string;
  tag: string;
  timeLabel: string;
  category: 'for-you' | 'latest';
  artType: 'wing' | 'card-pink' | 'card-blue' | 'hotel' | 'route';
  cardLabel?: string;
  endsLabel?: string;
  transferNote?: string;
}

export interface AppSettings {
  theme: ThemePreference;
  hideBalances: boolean;
  expiryReminders: boolean;
  syncIssues: boolean;
  monthlySummary: boolean;
}

export interface PersistedWalletState {
  version: 1;
  hasCompletedOnboarding: boolean;
  walletMode: WalletMode;
  personalAccounts: RewardAccount[];
  settings: AppSettings;
  savedFeedIds: string[];
}

export type ActiveModalScreen =
  | { type: 'none' }
  | { type: 'welcome' }
  | { type: 'add' }
  | { type: 'manual'; accountId?: string; prefillProgram?: string; prefillProviderId?: ProviderId; prefillCategory?: AccountCategory; prefillUnit?: string }
  | { type: 'details'; accountId: string }
  | { type: 'article'; articleId: string }
  | { type: 'expiry-batch'; entryId: string };
