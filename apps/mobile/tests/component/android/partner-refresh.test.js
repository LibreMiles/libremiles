jest.mock('@sentry/react-native', () => ({}));
jest.mock('../../../src/loyalty-accounts/partnerSession', () => ({
  supportsPartnerBrowser: () => true,
  usesAndroidPartnerFixture: () => false,
  preparePartnerStore: jest.fn(),
  bindAndroidPartnerProfile: jest.fn(),
  observeAndroidPartnerMessages: () => ({ remove() {} }),
}));
jest.mock('../../../src/state/WalletContext', () => ({ useWallet: jest.fn() }));
jest.mock('../../../src/loyalty-accounts/PartnerWebView', () => ({
  PartnerWebView: () => null,
}));

const React = require('react');
const rtl = require('@testing-library/react-native');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const { useWallet } = require('../../../src/state/WalletContext');
const { LIGHT_THEME } = require('../../../src/theme/tokens');
const {
  AccountDetailsScreen,
} = require('../../../src/screens/AccountDetailsScreen');

const programs = [
  ['air-india', 'Air India Maharaja Club'],
  ['indigo', 'IndiGo BluChip'],
  ['accor', 'ALL Accor'],
  ['marriott', 'Marriott Bonvoy'],
  ['singapore-airlines', 'Singapore KrisFlyer'],
  ['qatar-airways', 'Qatar Privilege Club'],
  ['virgin-atlantic', 'Virgin Atlantic Flying Club'],
  ['emirates', 'Emirates Skywards'],
  ['british-airways', 'British Airways Club'],
];

function wallet(account, cloudSync) {
  useWallet.mockReturnValue({
    palette: LIGHT_THEME,
    resolvedTheme: 'light',
    accounts: [account],
    cloudSync,
    referenceToday: '2027-01-01',
    authUser: { id: '11111111-1111-4111-8111-111111111111' },
    sessionKind: 'authenticated',
    isGuestMode: false,
    exitGuestToSignIn: jest.fn(),
    removePersonalAccount: jest.fn(),
    disconnectPartnerOnThisDevice: jest.fn(),
    setModal: jest.fn(),
    beginPartnerSyncAttempt: jest.fn(),
  });
}

async function renderAccount(account, cloudSync) {
  wallet(account, cloudSync);
  await rtl.render(
    React.createElement(
      SafeAreaProvider,
      {
        initialMetrics: {
          frame: { x: 0, y: 0, width: 400, height: 840 },
          insets: { top: 0, bottom: 0, left: 0, right: 0 },
        },
      },
      React.createElement(AccountDetailsScreen, {
        accountId: account.id,
        onClose: jest.fn(),
      }),
    ),
  );
}

test.each(programs)(
  'a linked Android %s account can refresh from the saved partner session',
  async (providerId, programName) => {
    await renderAccount({
      id: `linked-${providerId}`,
      providerId,
      programName,
      category: 'airline',
      source: 'synced',
      balance: 12000,
      unit: 'points',
      expiryDate: null,
      syncStatus: 'synced',
      statusText: 'Synced',
      syncMemberKey: 'a'.repeat(64),
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(rtl.screen.getByLabelText('Sync now')).toBeOnTheScreen();
  },
);

test.each(programs)(
  'a restored Android %s cloud copy stays view-only',
  async (providerId, programName) => {
    await renderAccount({
      id: `cloud-${providerId}`,
      providerId,
      programName,
      category: 'airline',
      source: 'synced',
      balance: 12000,
      unit: 'points',
      expiryDate: null,
      syncStatus: 'stale',
      statusText: 'Cloud copy · Reconnect to refresh',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(rtl.screen.queryByLabelText('Sync now')).toBeNull();
    expect(rtl.screen.queryByLabelText('Link on this device')).toBeNull();
    expect(rtl.screen.getByText(/originally linked/)).toBeOnTheScreen();
  },
);

test.each(programs)(
  'a restored Android %s cloud copy with an enrolled identity offers Sync now',
  async (providerId, programName) => {
    await renderAccount({
      id: `cloud-${providerId}`,
      providerId,
      programName,
      category: 'airline',
      source: 'synced',
      balance: 12000,
      unit: 'points',
      expiryDate: null,
      syncStatus: 'stale',
      statusText: 'Cloud copy · View only here',
      membershipEnrolled: true,
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(rtl.screen.getByRole('button', { name: 'Sync now' })).toBeOnTheScreen();
  },
);

test('Sync now opens the existing IndiGo sign-in for the restored account on demand', async () => {
  await renderAccount({
    id: 'cloud-indigo',
    providerId: 'indigo',
    programName: 'IndiGo BluChip',
    category: 'airline',
    source: 'synced',
    balance: 10783,
    unit: 'BluChips',
    expiryDate: null,
    syncStatus: 'stale',
    statusText: 'Cloud copy · View only here',
    membershipEnrolled: true,
    updatedAt: '2026-01-02T00:00:00.000Z',
    lastSyncedAt: '2026-01-01T00:00:00.000Z',
  });

  expect(rtl.screen.queryByText('Sync IndiGo')).toBeNull();
  await rtl.fireEvent.press(rtl.screen.getByRole('button', { name: 'Sync now' }));
  expect(rtl.screen.getByText('Sync IndiGo')).toBeOnTheScreen();

  await rtl.fireEvent.press(rtl.screen.getByRole('button', { name: 'Close' }));
  expect(rtl.screen.queryByText('Sync IndiGo')).toBeNull();
  expect(rtl.screen.getByRole('button', { name: 'Sync now' })).toBeOnTheScreen();
});

test('pulling down on account details refreshes the Wallet without opening the partner', async () => {
  let resolveSync;
  const syncNow = jest.fn(() => new Promise((resolve) => { resolveSync = resolve; }));
  await renderAccount({
    id: 'cloud-indigo',
    providerId: 'indigo',
    programName: 'IndiGo BluChip',
    category: 'airline',
    source: 'synced',
    balance: 10783,
    unit: 'BluChips',
    expiryDate: null,
    syncStatus: 'stale',
    statusText: 'Cloud copy · View only here',
    membershipEnrolled: true,
    updatedAt: '2026-01-02T00:00:00.000Z',
    lastSyncedAt: '2026-01-01T00:00:00.000Z',
  }, { syncNow, syncing: false });

  const [scroll] = rtl.screen.container.queryAll(
    (element) => element.props.refreshControl?.props.testID === 'wallet-pull-to-refresh',
  );
  const refresh = () => scroll.props.refreshControl.props.onRefresh();
  await rtl.act(refresh);
  await rtl.act(refresh);
  expect(syncNow).toHaveBeenCalledTimes(1);
  expect(rtl.screen.queryByText('Sync IndiGo')).toBeNull();

  await rtl.act(async () => resolveSync(true));
  expect(rtl.screen.getByRole('button', { name: 'Sync now' })).toBeOnTheScreen();
});
