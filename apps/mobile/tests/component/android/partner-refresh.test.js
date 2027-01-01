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
const { DEMO_ACCOUNTS } = require('../../../src/data/fixtures');
const { LIGHT_THEME, DARK_THEME } = require('../../../src/theme/tokens');
const {
  formatHistoryTimestamp,
  formatRelativeSyncTime,
} = require('../../../src/utils/dates');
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

async function renderAccount(account, cloudSync, overrides) {
  wallet(account, cloudSync);
  if (overrides) useWallet.mockReturnValue({ ...useWallet(), ...overrides });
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
    expect(
      rtl.screen.getByRole('button', { name: 'Sync now' }),
    ).toBeOnTheScreen();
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
  await rtl.fireEvent.press(
    rtl.screen.getByRole('button', { name: 'Sync now' }),
  );
  expect(rtl.screen.getByText('Sync IndiGo')).toBeOnTheScreen();

  await rtl.fireEvent.press(rtl.screen.getByRole('button', { name: 'Close' }));
  expect(rtl.screen.queryByText('Sync IndiGo')).toBeNull();
  expect(
    rtl.screen.getByRole('button', { name: 'Sync now' }),
  ).toBeOnTheScreen();
});

test('pulling down on account details refreshes the Wallet without opening the partner', async () => {
  let resolveSync;
  const syncNow = jest.fn(
    () =>
      new Promise((resolve) => {
        resolveSync = resolve;
      }),
  );
  await renderAccount(
    {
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
    },
    { syncNow, syncing: false },
  );

  const [scroll] = rtl.screen.container.queryAll(
    (element) =>
      element.props.refreshControl?.props.testID === 'wallet-pull-to-refresh',
  );
  const refresh = () => scroll.props.refreshControl.props.onRefresh();
  await rtl.act(refresh);
  await rtl.act(refresh);
  expect(syncNow).toHaveBeenCalledTimes(1);
  expect(rtl.screen.queryByText('Sync IndiGo')).toBeNull();

  await rtl.act(async () => resolveSync(true));
  expect(
    rtl.screen.getByRole('button', { name: 'Sync now' }),
  ).toBeOnTheScreen();
});

test('balance history shows the sync age and opens the exact details for the tapped entry', async () => {
  const syncedAt = new Date(Date.now() - 5 * 60_000).toISOString();
  await renderAccount({
    id: 'linked-indigo-history',
    providerId: 'indigo',
    programName: 'IndiGo BluChip',
    category: 'airline',
    unit: 'BluChips',
    source: 'synced',
    membershipTier: 'Blu 3',
    balance: 10783,
    expiryDate: null,
    expiryConfirmed: false,
    syncMemberKey: 'a'.repeat(64),
    syncStatus: 'synced',
    statusText: 'Synced',
    lastSyncedAt: syncedAt,
    updatedAt: syncedAt,
    historyEntries: [
      { balance: 10000, date: '2026-01-01' },
      { balance: 11000, date: '2026-01-02' },
      { balance: 10783, date: '2026-01-03' },
      { balance: 10783, date: syncedAt.slice(0, 10), syncedAt },
    ],
  });

  const latest = rtl.screen.getByRole('button', {
    name: '10,783 BluChips, Synced 5 mins ago, No change',
  });
  expect(rtl.within(latest).getByText('Synced 5 mins ago')).toBeOnTheScreen();
  await rtl.fireEvent.press(latest);
  const popupHeader = () =>
    rtl.screen.getByRole('header', {
      name: 'Balance history entry, IndiGo BluChip',
    });
  const popup = () =>
    rtl.within(rtl.screen.getByTestId('balance-history-dialog'));
  const latestPopup = popup();
  expect(popupHeader()).toBeOnTheScreen();
  const exactTime = formatHistoryTimestamp(syncedAt);
  expect(exactTime).toMatch(
    /, \d{2}:\d{2}:\d{2} (?:[^()]+ \()?UTC(?:[+−]\d{2}:\d{2})?\)?$/,
  );
  expect(latestPopup.getByText(exactTime)).toBeOnTheScreen();
  expect(latestPopup.getByText('Synced 5 mins ago')).toBeOnTheScreen();
  const previous = rtl.screen.getByLabelText(
    'Previous balance, 10,783 BluChips',
  );
  const unchanged = rtl.screen.getByLabelText('New balance, 10,783 BluChips');
  for (const tile of [previous, unchanged]) {
    expect(tile).toHaveStyle({ backgroundColor: LIGHT_THEME.surfaceSoft });
    expect(rtl.within(tile).queryByText('No change')).toBeNull();
  }
  const noChangePill = latestPopup.getByLabelText('No change');
  expect(rtl.within(noChangePill).getByText('No change')).toBeOnTheScreen();
  expect(rtl.screen.queryByLabelText('0.0%')).toBeNull();

  await rtl.fireEvent.press(rtl.screen.getByRole('button', { name: 'Done' }));
  expect(
    rtl.screen.queryByRole('header', {
      name: 'Balance history entry, IndiGo BluChip',
    }),
  ).toBeNull();

  const open = (name) =>
    rtl.fireEvent.press(rtl.screen.getByRole('button', { name }));
  const close = () => open('Done');

  await open(/11,000 BluChips, Synced .*, \+1,000/);
  expect(
    rtl.screen.getByLabelText('Previous balance, 10,000 BluChips'),
  ).toBeOnTheScreen();
  expect(rtl.screen.getByLabelText('+1,000')).toBeOnTheScreen();
  expect(rtl.screen.getByLabelText('+10.0%')).toBeOnTheScreen();
  const gained = rtl.screen.getByLabelText('New balance, 11,000 BluChips');
  expect(rtl.within(gained).getByText('11,000')).toHaveStyle({
    color: LIGHT_THEME.accent,
  });
  await close();

  await open(/10,783 BluChips, Synced .*, -217/);
  expect(
    rtl.screen.getByLabelText('Previous balance, 11,000 BluChips'),
  ).toBeOnTheScreen();
  const decreased = rtl.screen.getByLabelText('New balance, 10,783 BluChips');
  expect(rtl.within(decreased).getByText('10,783')).toHaveStyle({
    color: LIGHT_THEME.warning,
  });
  await close();

  await open(/10,000 BluChips, Synced .*, First record/);
  const dateOnlyPopup = popup();
  expect(
    dateOnlyPopup.getByText('1 Jan 2026 · Time not recorded'),
  ).toBeOnTheScreen();
  expect(
    dateOnlyPopup.getByText(formatRelativeSyncTime('2026-01-01')),
  ).toBeOnTheScreen();
  const firstRecordPill = dateOnlyPopup.getByLabelText('First record');
  expect(
    rtl.within(firstRecordPill).getByText('First record'),
  ).toBeOnTheScreen();
  expect(
    rtl.screen.getByLabelText('Recorded balance, 10,000 BluChips'),
  ).toBeOnTheScreen();
  expect(rtl.screen.queryByLabelText(/^Previous balance,/)).toBeNull();
});

test.each([LIGHT_THEME, DARK_THEME])(
  'guest Qatar balance history shows different colors by year in $mode mode',
  async (palette) => {
    const qatar = DEMO_ACCOUNTS.find((account) => account.id === 'demo-qatar');
    await renderAccount(qatar, undefined, {
      palette,
      resolvedTheme: palette.mode,
      isGuestMode: true,
      sessionKind: 'guest',
      authUser: null,
    });

    const yearHeadings = rtl.screen.getAllByRole('header', { name: /^\d{4}$/ });
    expect(yearHeadings).toHaveLength(2);
    expect(yearHeadings[0]).toHaveTextContent('2026');
    expect(yearHeadings[1]).toHaveTextContent('2025');
    const historyMonth = (name, month) =>
      rtl.within(rtl.screen.getByRole('button', { name })).getByText(month);
    expect(historyMonth(/^74,600 Avios,/, 'NOV')).toHaveStyle({
      color: palette.historyYearMonthColors[1],
    });
    expect(historyMonth(/^58,400 Avios,/, 'JAN')).toHaveStyle({
      color: palette.historyYearMonthColors[1],
    });
    expect(historyMonth(/^52,000 Avios,/, 'DEC')).toHaveStyle({
      color: palette.historyYearMonthColors[0],
    });

    await rtl.fireEvent.press(
      rtl.screen.getByRole('button', { name: /58,400 Avios, .*\+6,400/ }),
    );
    const dialog = rtl.within(rtl.screen.getByTestId('balance-history-dialog'));
    expect(
      dialog.getByLabelText('Previous balance, 52,000 Avios'),
    ).toBeOnTheScreen();
    expect(
      dialog.getByLabelText('New balance, 58,400 Avios'),
    ).toBeOnTheScreen();
  },
);

test('guest Air India still shows a year heading for a single year', async () => {
  const airIndia = DEMO_ACCOUNTS.find(
    (account) => account.id === 'demo-air-india',
  );
  await renderAccount(airIndia, undefined, {
    isGuestMode: true,
    sessionKind: 'guest',
    authUser: null,
  });
  const years = rtl.screen.getAllByRole('header', { name: /^\d{4}$/ });
  expect(years).toHaveLength(1);
  expect(years[0]).toHaveTextContent('2026');
});
