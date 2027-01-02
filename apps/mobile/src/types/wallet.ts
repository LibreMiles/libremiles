export type SessionKind = 'signed_out' | 'guest' | 'authenticated';

export type ThemePreference = 'light' | 'dark' | 'system';

export type TabRoute = 'wallet' | 'feed' | 'expiries' | 'profile';

export type AccountCategory = 'airline' | 'hotel' | 'card' | 'other';

export type ProviderId =
  | 'air-india'
  | 'indigo'
  | 'marriott'
  | 'singapore-airlines'
  | 'qatar-airways'
  | 'virgin-atlantic'
  | 'british-airways'
  | 'cathay-pacific'
  | 'united'
  | 'flying-blue'
  | 'aeroplan'
  | 'etihad'
  | 'turkish-airlines'
  | 'vietnam-airlines'
  | 'ihg'
  | 'hilton'
  | 'itc'
  | 'wyndham'
  | 'radisson'
  | 'accor'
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

export interface PointsExpiryMonthYear {
  amount: number;
  /** Calendar month 1..12 */
  month: number;
  /** 4-digit calendar year */
  year: number;
}

export interface BalanceHistoryEntry {
  balance: number;
  /** Calendar date in YYYY-MM-DD format */
  date: string;
  /** ISO-8601 timestamp when this balance was synced from the partner website */
  syncedAt?: string;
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
  /** Month/year points expiry reported by partners such as Air India without an exact day */
  pointsExpiry?: PointsExpiryMonthYear;
  source: 'manual' | 'demo' | 'synced';
  syncMemberKey?: string;
  /** True when the cloud Wallet has a private membership verifier for this row. Never the verifier itself. */
  membershipEnrolled?: boolean;
  /** Device-only retry for an observation actually made by this app. Never sent to cloud storage. */
  pendingMembershipEnrollmentAt?: string;
  /** Owner-scoped membership hash enrolled for cross-device linking. Never a raw member ID. */
  enrolledMemberKey?: string;
  membershipId?: string;
  membershipTier?: string;
  syncStatus: SyncStatus;
  statusText: string;
  updatedAt: string;
  /** Explicit ISO-8601 UTC/offset timestamp recorded when a provider sync completes */
  lastSyncedAt?: string;
  history?: number[];
  historyEntries?: BalanceHistoryEntry[];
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
  expiryReminders: boolean;
  syncIssues: boolean;
  monthlySummary: boolean;
}

export interface PendingWalletRemoval {
  id: string;
  accountId: string;
  removedAt: string;
}

export interface PersistedWalletState {
  version: 2;
  ownerUserId: string;
  hasCompletedOnboarding: boolean;
  personalAccounts: RewardAccount[];
  pendingWalletRemovals?: PendingWalletRemoval[];
  settings: AppSettings;
  savedFeedIds: string[];
}

export interface AuthSessionUser {
  id: string;
  email: string | null;
  fullName: string | null;
  avatarUrl: string | null;
  provider: 'google';
}

export type ActiveModalScreen =
  | { type: 'none' }
  | { type: 'add'; providerId?: Exclude<ProviderId, 'custom'> }
  | {
      type: 'manual';
      accountId?: string;
      prefillProgram?: string;
      prefillProviderId?: ProviderId;
      prefillCategory?: AccountCategory;
      prefillUnit?: string;
    }
  | { type: 'details'; accountId: string }
  | { type: 'feed-editor' }
  | { type: 'article'; articleId: string }
  | { type: 'expiry-batch'; entryId: string };
