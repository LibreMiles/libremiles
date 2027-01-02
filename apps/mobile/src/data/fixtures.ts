import type { PartnerSyncDisplayStatus } from '../observability/partnerSyncStatus';
import type { SyncPartner } from '../observability/syncStatusPayload';
import type { FeedItem, RewardAccount } from '../types/wallet';

export const DEMO_REFERENCE_TODAY = '2026-12-17';
export const DEMO_WALLET_NOW_MS = Date.parse(
  `${DEMO_REFERENCE_TODAY}T10:47:00Z`,
);

// Fictitious community observations at the sample clock, independent of when
// the member last updated an individual account. Never seed the live cache.
export const DEMO_PARTNER_HEALTH: Partial<
  Record<SyncPartner, PartnerSyncDisplayStatus>
> = {
  'air-india': { status: 'operational', lastSuccessAt: '2026-12-17T10:00:00Z' },
  'qatar-airways': {
    status: 'operational',
    lastSuccessAt: '2026-12-17T10:00:00Z',
  },
  'singapore-airlines': {
    status: 'operational',
    lastSuccessAt: '2026-12-17T10:00:00Z',
  },
  indigo: { status: 'degraded', lastSuccessAt: '2026-12-17T09:00:00Z' },
  marriott: { status: 'operational', lastSuccessAt: '2026-12-17T09:00:00Z' },
  accor: { status: 'operational', lastSuccessAt: '2026-12-17T10:00:00Z' },
};

export const DEMO_PORTFOLIO_ESTIMATE = {
  formattedValue: '₹1,42,800',
  deltaValue: '+₹46,880',
  deltaPercent: '48.8%',
  periodLabel: 'in 6 months',
  lowValue: '₹95,920',
  highValue: '₹1,42,800',
  history: [95920, 104200, 113800, 122600, 133100, 142800],
  note: 'Illustrative demo valuation across the 6 sample accounts. Real personal accounts keep balances strictly in their own program units unless a defined conversion method exists.',
};

// Sample membership numbers are invented, fixed strings for read-only display.
const DEMO_ACCOUNT_FIXTURES: RewardAccount[] = [
  {
    id: 'demo-air-india',
    programName: 'Air India Maharaja Club',
    providerId: 'air-india',
    category: 'airline',
    balance: 42850,
    unit: 'Points',
    expiryDate: null,
    expiryConfirmed: false,
    pointsExpiry: { amount: 4500, month: 11, year: 2028 },
    membershipId: '517836294',
    membershipTier: 'Silver',
    source: 'demo',
    syncStatus: 'synced',
    statusText: 'Synced 10:42',
    updatedAt: '2026-12-17T10:42:00',
    history: [26000, 31200, 29800, 36400, 39100, 42850],
    historyEntries: [
      { balance: 26000, date: '2026-06-17' },
      { balance: 31200, date: '2026-07-24' },
      { balance: 29800, date: '2026-09-05' },
      { balance: 36400, date: '2026-10-14' },
      { balance: 39100, date: '2026-11-19' },
      { balance: 42850, date: '2026-12-17' },
    ],
  },
  {
    id: 'demo-qatar',
    programName: 'Qatar Privilege Club',
    providerId: 'qatar-airways',
    category: 'airline',
    balance: 74600,
    unit: 'Avios',
    membershipId: '3275804916',
    membershipTier: 'Gold',
    expiryDate: '2028-11-30',
    expiryConfirmed: true,
    source: 'demo',
    syncStatus: 'synced',
    statusText: 'Synced',
    updatedAt: '2026-11-05T09:15:00',
    history: [52000, 58400, 61000, 67800, 71200, 74600],
    historyEntries: [
      { balance: 52000, date: '2025-12-19' },
      { balance: 58400, date: '2026-01-19' },
      { balance: 61000, date: '2026-09-02' },
      { balance: 67800, date: '2026-10-10' },
      { balance: 71200, date: '2026-10-26' },
      { balance: 74600, date: '2026-11-05' },
    ],
  },
  {
    id: 'demo-krisflyer',
    programName: 'Singapore KrisFlyer',
    providerId: 'singapore-airlines',
    category: 'airline',
    balance: 31500,
    unit: 'miles',
    membershipId: '8227195046',
    membershipTier: 'Elite Silver',
    expiryDate: null,
    expiryConfirmed: false,
    pointsExpiry: { amount: 4500, month: 12, year: 2026 },
    source: 'demo',
    syncStatus: 'synced',
    statusText: 'Synced 10:31',
    updatedAt: '2026-12-17T10:31:00',
    history: [18000, 21400, 19800, 26100, 25300, 31500],
    historyEntries: [
      { balance: 18000, date: '2026-06-17' },
      { balance: 21400, date: '2026-07-24' },
      { balance: 19800, date: '2026-09-05' },
      { balance: 26100, date: '2026-10-14' },
      { balance: 25300, date: '2026-11-19' },
      { balance: 31500, date: '2026-12-17' },
    ],
  },
  {
    id: 'demo-indigo',
    programName: 'IndiGo BluChip',
    providerId: 'indigo',
    category: 'airline',
    balance: 12400,
    unit: 'BluChips',
    expiryDate: null,
    expiryConfirmed: false,
    source: 'demo',
    syncStatus: 'synced',
    statusText: 'Synced',
    membershipId: '638407295',
    membershipTier: 'Blu 3',
    updatedAt: '2026-12-17T10:20:00',
    history: [4200, 6500, 8100, 9200, 10800, 12400, 12400],
    historyEntries: [
      { balance: 4200, date: '2026-06-17' },
      { balance: 6500, date: '2026-07-24' },
      { balance: 8100, date: '2026-09-05' },
      { balance: 9200, date: '2026-10-14' },
      { balance: 10800, date: '2026-11-19' },
      { balance: 12400, date: '2026-12-14' },
      { balance: 12400, date: '2026-12-17' },
    ],
  },
  {
    id: 'demo-marriott',
    programName: 'Marriott Bonvoy',
    providerId: 'marriott',
    category: 'hotel',
    balance: 86200,
    unit: 'points',
    expiryDate: null,
    expiryConfirmed: false,
    membershipId: '764208319',
    membershipTier: 'Platinum Elite',
    pointsExpiry: { amount: 86200, month: 8, year: 2028 },
    source: 'demo',
    syncStatus: 'synced',
    statusText: 'Synced',
    updatedAt: '2026-08-12T10:38:00',
    history: [64000, 68500, 72000, 79500, 83100, 86200],
    historyEntries: [
      { balance: 64000, date: '2026-03-11' },
      { balance: 68500, date: '2026-04-10' },
      { balance: 72000, date: '2026-05-16' },
      { balance: 79500, date: '2026-06-11' },
      { balance: 83100, date: '2026-07-13' },
      { balance: 86200, date: '2026-08-12' },
    ],
  },
  {
    id: 'demo-accor',
    programName: 'ALL - Accor Live Limitless',
    providerId: 'accor',
    category: 'hotel',
    balance: 28000,
    unit: 'points',
    expiryDate: null,
    expiryConfirmed: false,
    membershipId: '3087416520914763',
    membershipTier: 'Gold',
    pointsExpiry: { amount: 28000, month: 12, year: 2027 },
    source: 'demo',
    syncStatus: 'synced',
    statusText: 'Synced 10:12',
    updatedAt: '2026-12-17T10:12:00',
    history: [12000, 16000, 18500, 22400, 25000, 28000],
    historyEntries: [
      { balance: 12000, date: '2026-06-17' },
      { balance: 16000, date: '2026-07-24' },
      { balance: 18500, date: '2026-09-05' },
      { balance: 22400, date: '2026-10-14' },
      { balance: 25000, date: '2026-11-19' },
      { balance: 28000, date: '2026-12-17' },
    ],
  },
];

// Use the same observation fields as a synced Wallet, with a fixed sample clock.
export const DEMO_ACCOUNTS: RewardAccount[] = DEMO_ACCOUNT_FIXTURES.map(
  (account) => {
    const sampleTime = account.updatedAt.slice(11);
    return {
      ...account,
      lastSyncedAt: `${account.updatedAt}Z`,
      historyEntries: account.historyEntries?.map((entry) => ({
        ...entry,
        syncedAt: `${entry.date}T${sampleTime}Z`,
      })),
    };
  },
);

export const FEED_ITEMS: FeedItem[] = [
  {
    id: 'feed-air-india-bonus',
    title: '20% more Maharaja Club miles on a limited window',
    summary:
      'Limited-window bonus on Maharaja Club miles credited before 22 December.',
    body: [
      'Example local briefing: Maharaja Club members receive a 20% bonus on qualifying miles credited during the promotional window.',
      'Before moving points, confirm seat availability on your target BOM–SIN or domestic itinerary so points are not locked into a single airline unnecessarily.',
      'This feed entry is a local example included with the LibreMiles prototype. No live feed service is contacted.',
    ],
    providerId: 'air-india',
    providerName: 'Air India Maharaja Club',
    tag: 'Transfer bonus',
    timeLabel: 'Ends 22 Dec',
    endsLabel: 'Ends 22 Dec',
    category: 'latest',
    artType: 'wing',
    transferNote: '10,000 pts → 12,000 Maharaja miles (illustrative)',
  },
  {
    id: 'feed-qatar-avios',
    title: 'Privilege Club Avios award notes for January',
    summary:
      'Check partner award space and peak dates before locking a long-haul Avios booking.',
    body: [
      'Example local update: Qatar Privilege Club members can review partner award availability separately from cash fares.',
      'Plan large multi-passenger bookings early if you intend to split travel across calendar months.',
    ],
    providerId: 'qatar-airways',
    providerName: 'Qatar Privilege Club',
    tag: 'Program note',
    timeLabel: '12 min',
    category: 'latest',
    artType: 'wing',
  },
  {
    id: 'feed-marriott-weekend',
    title: 'A new points offer for weekend stays',
    summary:
      'Earn bonus Bonvoy points on two-night weekend stays at participating properties.',
    body: [
      'Example local hotel offer: Register before check-in to earn bonus Marriott Bonvoy points on eligible Friday–Sunday stays.',
      'Compare cash rates against points redemption value in your own wallet before locking a non-refundable booking.',
    ],
    providerId: 'marriott',
    providerName: 'Marriott Bonvoy',
    tag: 'Hotel offer',
    timeLabel: '48 min',
    category: 'latest',
    artType: 'hotel',
  },
  {
    id: 'feed-accor-weekend',
    title: 'ALL Accor weekend stay offer',
    summary:
      'Earn bonus ALL points on eligible weekend stays at participating hotels.',
    body: [
      'Example local hotel note: Members can review participating properties and stay dates in the official Accor offer terms before booking.',
    ],
    providerId: 'accor',
    providerName: 'ALL - Accor Live Limitless',
    tag: 'Hotel offer',
    timeLabel: '2 hr',
    category: 'latest',
    artType: 'hotel',
  },
  {
    id: 'feed-krisflyer-bom-sin',
    title: 'BOM–SIN KrisFlyer Saver awards open for Q1',
    summary:
      'Check Saver Economy and Business availability before your December miles batch expires.',
    body: [
      'Example personalised alert: Your sample account shows 4,500 miles expiring in December. Check the exact deadline with KrisFlyer before booking.',
      'Singapore KrisFlyer miles expire by calendar batch rather than rolling account activity.',
    ],
    providerId: 'singapore-airlines',
    providerName: 'Singapore KrisFlyer',
    tag: 'Expiry strategy',
    timeLabel: 'For you',
    category: 'for-you',
    artType: 'route',
    transferNote: 'BOM → SIN · Sample route award guide',
  },
];
