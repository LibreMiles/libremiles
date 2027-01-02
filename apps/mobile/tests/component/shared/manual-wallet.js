// The provider and its persistence coordinator are real. Native storage and
// auth are simulated; there is no live partner, network, or hosted account.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-crypto', () => {
  const { createHash, randomUUID } = require('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'sha256' },
    digestStringAsync: async (algorithm, input) =>
      createHash(algorithm).update(input).digest('hex'),
    randomUUID,
  };
});
jest.mock('../../../src/auth/googleAuth', () => ({
  restoreGoogleSession: jest.fn(),
  subscribeGoogleAuthChanges: () => () => {},
}));
jest.mock('../../../src/data/cloudWallet', () => ({
  ...jest.requireActual('../../../src/data/cloudWallet'),
  getCloudWalletStatus: async () => ({
    ok: false,
    error: 'Cloud unavailable in this device-storage fixture.',
  }),
}));
jest.mock('../../../src/data/walletRemote', () => ({
  supabaseCloudWalletTransport: jest.fn(),
}));
jest.mock('../../../src/auth/supabase', () => ({
  getSupabaseClient: jest.fn(() => ({ client: null })),
}));
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  requireOptionalNativeModule: () => ({
    clearOwnerPartnerStore: async () => true,
    clearOwnerPartnerStores: async () => true,
    clearAndroidProfile: async () => 'cleared',
    clearAndroidOwner: async () => true,
  }),
}));

jest.mock('@sentry/react-native', () => ({}));
jest.mock('../../../src/data/feedConnection', () => ({
  liveConnection: jest.fn(),
}));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn().mockResolvedValue({ type: 'cancel' }),
  WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' },
}));
jest.mock('react-native-webview', () => ({
  WebView: () => {
    throw new Error('Manual entry must not open a partner WebView');
  },
}));

// Drive the actual AppShell and WalletProvider; only device/services are fixtures.
const React = require('react');
const { Platform } = require('react-native');
const { openBrowserAsync } = require('expo-web-browser');
const rtl = require('@testing-library/react-native');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const {
  DebugDiagnosticsProvider,
} = require('../../../src/components/DebugDiagnosticsPanel');
const {
  WalletProvider,
  useWallet,
} = require('../../../src/state/WalletContext');
const { AppShell } = require('../../../App');
const { restoreGoogleSession } = require('../../../src/auth/googleAuth');
const { getSupabaseClient } = require('../../../src/auth/supabase');
const storage = require('@react-native-async-storage/async-storage');
const {
  getUserWalletStorageKey,
  createDefaultUserWalletState,
} = require('../../../src/data/storage');
const owner = {
  id: 'synthetic-manual-owner',
  email: null,
  fullName: null,
  avatarUrl: null,
  provider: 'google',
};
const key = getUserWalletStorageKey(owner.id);

const el = React.createElement;

async function mount(observe) {
  function Observer() {
    const wallet = useWallet();
    observe?.(wallet);
    return null;
  }
  return rtl.render(
    el(
      SafeAreaProvider,
      {
        initialMetrics: {
          frame: { x: 0, y: 0, width: 400, height: 840 },
          insets: { top: 0, bottom: 0, left: 0, right: 0 },
        },
      },
      el(
        WalletProvider,
        null,
        el(Observer),
        el(DebugDiagnosticsProvider, null, el(AppShell)),
      ),
    ),
  );
}
const press = async (testID) =>
  rtl.fireEvent.press(await rtl.screen.findByTestId(testID));
const change = async (testID, value) =>
  rtl.fireEvent.changeText(rtl.screen.getByTestId(testID), value);
const snapshot = async () =>
  JSON.parse(await storage.getItem(key)).personalAccounts;
beforeEach(async () => {
  await storage.clear();
  openBrowserAsync.mockClear();
  restoreGoogleSession.mockResolvedValue({ user: owner });
});

test('fresh native Wallet: add a named program, relaunch, edit expiry precision, remove it; custom works too', async () => {
  const app = await mount();
  await press('wallet-first-add');
  expect(rtl.screen.queryByText('Connect British Airways Club')).toBeNull();
  await press('provider-add-qatar-airways');
  if (Platform.OS === 'ios') {
    expect(rtl.screen.getByText('Connect Privilege Club')).toBeOnTheScreen();
    await press('provider-preview-manual');
  }
  expect(rtl.screen.getByTestId('manual-program-name').props.value).toBe(
    'Qatar Privilege Club',
  );
  expect(rtl.screen.getByLabelText('Unit, Avios')).toBeOnTheScreen();
  await change('manual-balance', '1200');
  await change('manual-expiry-date', '2030-11');
  await press('manual-save');
  await rtl.waitFor(async () =>
    expect((await snapshot())[0]).toMatchObject({
      providerId: 'qatar-airways',
      category: 'airline',
      source: 'manual',
      unit: 'Avios',
      balance: 1200,
      expiryDate: null,
      pointsExpiry: { year: 2030, month: 11, amount: 1200 },
    }),
  );
  expect(rtl.screen.queryByText('DAYS LEFT')).toBeNull();
  expect(rtl.screen.getByText('SCHEDULED')).toBeOnTheScreen();
  await app.unmount();
  await mount();
  if (Platform.OS === 'ios') {
    // Our manual balance stays independent when the member chooses Connect.
    await rtl.fireEvent.press(
      rtl.screen.getByRole('button', { name: 'Add account' }),
    );
    await change('provider-search', 'Qatar');
    await rtl.fireEvent.press(
      rtl.screen.getByLabelText('Set up sync for Qatar Privilege Club'),
    );
    expect(rtl.screen.getByText(/separate synced account/)).toBeOnTheScreen();
    expect(rtl.screen.getByText('Connect Privilege Club')).toBeOnTheScreen();
    expect(rtl.screen.queryByTestId('provider-preview-manual')).toBeNull();
    await rtl.fireEvent.press(rtl.screen.getByLabelText('Back'));
    await rtl.fireEvent.press(rtl.screen.getByLabelText('Back'));
  }
  await press('wallet-account-row');
  expect(await rtl.screen.findByText('Manual tracking')).toBeOnTheScreen();
  expect(rtl.screen.queryByText('Sync supported')).toBeNull();
  expect(rtl.screen.queryByText('No expiry date set')).toBeNull();
  const beforeOpening = await snapshot();
  await rtl.fireEvent.press(
    rtl.screen.getByRole('button', {
      name: 'Open Qatar Privilege Club website',
    }),
  );
  expect(openBrowserAsync).toHaveBeenCalledTimes(1);
  expect(openBrowserAsync).toHaveBeenCalledWith(
    'https://www.qatarairways.com/en/Privilege-Club/postLogin/dashboardqrpcuser.html',
    { presentationStyle: 'pageSheet' },
  );
  expect(
    await rtl.screen.findByText(
      'Browser closed. Your wallet balance is unchanged.',
    ),
  ).toBeOnTheScreen();
  expect(await snapshot()).toEqual(beforeOpening);
  await press('account-edit-manual');
  expect(rtl.screen.getByTestId('manual-expiry-date').props.value).toBe(
    '2030-11',
  );
  await change('manual-balance', '1234');
  await change('manual-expiry-date', '2030-11-07');
  await press('manual-save');
  await rtl.waitFor(async () => {
    const [row] = await snapshot();
    expect(row.balance).toBe(1234);
    expect(row.expiryDate).toBe('2030-11-07');
    expect(row.pointsExpiry).toBeUndefined();
  });
  await press('wallet-account-row');
  await press('account-edit-manual');
  await rtl.fireEvent.press(rtl.screen.getByLabelText('Delete account'));
  expect((await snapshot()).length).toBe(1);
  expect(
    rtl.screen.getByText(/other signed-in devices after they sync/),
  ).toBeOnTheScreen();
  await rtl.fireEvent.press(
    rtl.screen.getByLabelText('Confirm delete account'),
  );
  await press('wallet-first-add');
  await change('provider-search', 'Synthetic custom');
  await press('provider-custom-manual');
  expect(rtl.screen.getByTestId('manual-program-name').props.value).toBe('');
  await change('manual-program-name', 'Synthetic custom');
  await change('manual-balance', '200');
  await press('manual-save');
  await rtl.waitFor(async () =>
    expect(await snapshot()).toMatchObject([
      {
        providerId: 'custom',
        balance: 200,
        programName: 'Synthetic custom',
        unit: 'points',
        expiryDate: null,
      },
    ]),
  );
  await press('wallet-account-row');
  expect(rtl.screen.queryByText('Open official website')).toBeNull();
  expect(openBrowserAsync).toHaveBeenCalledTimes(1);
});

test('guest demo stays read-only', async () => {
  restoreGoogleSession.mockResolvedValue({ user: null });
  await mount();
  await press('welcome-guest');
  expect(
    await rtl.screen.findByTestId('wallet-guest-preview'),
  ).toBeOnTheScreen();
  expect(rtl.screen.queryByTestId('wallet-first-add')).toBeNull();
  expect(rtl.screen.getByText(/Today \(demo\): 17 Dec 2026/)).toBeOnTheScreen();
  expect(rtl.screen.queryByText(/6M LOW|in 6 months/)).toBeNull();
  const guestRow = rtl.screen.getAllByTestId('wallet-account-row')[0];
  expect(guestRow.props.accessibilityLabel).toMatch(/Synced 5 mins ago/);
  expect(
    rtl.screen.getByRole('button', {
      name: /Qatar Privilege Club, Gold, Last synced 1 month ago, 74,600 Avios/,
    }),
  ).toBeOnTheScreen();
  expect(
    rtl.screen.getByRole('button', {
      name: /Marriott Bonvoy, Platinum Elite, Last synced 4 months ago, 86,200 points/,
    }),
  ).toBeOnTheScreen();
  await rtl.fireEvent.press(guestRow);
  expect(
    await rtl.screen.findByText('Read-only guest preview'),
  ).toBeOnTheScreen();
  expect(rtl.screen.queryByTestId('account-edit-manual')).toBeNull();
  expect(rtl.screen.queryByText('Remove account')).toBeNull();
  expect(rtl.screen.queryByText('Open official website')).toBeNull();
  const historyRow = rtl.screen.getByRole('button', {
    name: /42,850 Points, Synced 5 mins ago/,
  });
  await rtl.fireEvent.press(historyRow);
  expect(
    rtl.screen.getByRole('header', {
      name: /Balance history entry, Air India/,
    }),
  ).toBeOnTheScreen();
  await rtl.fireEvent.press(rtl.screen.getByRole('button', { name: 'Done' }));
  await rtl.fireEvent.press(
    rtl.screen.getByRole('button', { name: 'Sync now' }),
  );
  expect(await rtl.screen.findByTestId('welcome-guest')).toBeOnTheScreen();
  expect(openBrowserAsync).not.toHaveBeenCalled();
});

test('guest Wallet details show sample membership, status and provider-specific expiry without calling the backend', async () => {
  restoreGoogleSession.mockResolvedValue({ user: null });
  await mount();
  await press('welcome-guest');
  const rpc = jest.fn(() => Promise.resolve({ data: [], error: null }));
  getSupabaseClient.mockReturnValue({ client: { rpc } });
  try {
    const cases = [
      [/Air India Maharaja Club, Silver,/, '517836294', /4,\u200b?500 Points/],
      [/Qatar Privilege Club, Gold,/, '3275804916', '30 Nov 2028'],
      [
        /Singapore KrisFlyer, Elite Silver,/,
        '8227195046',
        /4,\u200b?500 miles/,
      ],
      [/IndiGo BluChip, Blu 3,/, '638407295', 'No fixed expiry'],
      [/Marriott Bonvoy, Platinum Elite,/, '764208319', 'AUG'],
      [
        /ALL - Accor Live Limitless, Gold,/,
        '3087416520914763',
        /28,\u200b?000 points/,
      ],
    ];
    for (const [row, memberId, expiry] of cases) {
      await rtl.fireEvent.press(rtl.screen.getByRole('button', { name: row }));
      expect(rtl.screen.getByText(memberId).props.selectable).toBe(false);
      expect(rtl.screen.getByText('Membership tier')).toBeOnTheScreen();
      expect(rtl.screen.getByText('Points expiry')).toBeOnTheScreen();
      expect(rtl.screen.getAllByText(expiry).length).toBeGreaterThan(0);
      expect(rtl.screen.queryByText('Unavailable')).toBeNull();
      expect(rtl.screen.queryByText('Expiry batches')).toBeNull();
      expect(
        rtl.screen.getByLabelText(
          memberId === '638407295'
            ? /Sample · Sync degraded .*last hour .*community reports/
            : /Sample · Sync operational .*community reports/,
        ),
      ).toBeOnTheScreen();
      if (memberId === '8227195046') {
        const monthWindow = rtl.screen.getByText('0');
        expect(monthWindow).toBeOnTheScreen();
        expect(monthWindow.parent).toHaveStyle({
          borderStyle: 'dashed',
          minHeight: 46,
          justifyContent: 'center',
        });
        expect(rtl.within(monthWindow.parent).queryByText('*')).toBeNull();
        expect(
          rtl.within(monthWindow.parent).getByText('DAYS LEFT'),
        ).toBeOnTheScreen();
        expect(rtl.within(monthWindow.parent).queryByText('—')).toBeNull();
        expect(rtl.screen.queryByText('TODAY')).toBeNull();
        await rtl.fireEvent.press(
          rtl.screen.getByRole('button', {
            name: 'Singapore KrisFlyer, 4,500 miles, Dec 2026, open expiry details',
          }),
        );
        const dialog = rtl.within(
          rtl.screen.getByTestId('expiry-details-dialog'),
        );
        expect(
          dialog.getByText('0–14 possible days remaining'),
        ).toBeOnTheScreen();
        expect(
          dialog.getByText(/The reported month has started/),
        ).toBeOnTheScreen();
        await rtl.fireEvent.press(dialog.getByRole('button', { name: 'Done' }));
      }
      if (memberId === '638407295') {
        expect(
          rtl.screen.getByRole('button', {
            name: /12,400 BluChips, Synced .*, No change/,
          }),
        ).toBeOnTheScreen();
      }
      await rtl.fireEvent.press(rtl.screen.getByLabelText('Back'));
    }
    await press('navigation-expiries');
    expect(rtl.screen.getByText('This month')).toBeOnTheScreen();
    expect(
      rtl.screen.getByText(/BluChips · No fixed expiry/),
    ).toBeOnTheScreen();
    const monthOnlyRow = rtl.screen.getByRole('button', {
      name: 'Air India Maharaja Club, 4,500 Points, Nov 2028, open expiry details',
    });
    const countdown = rtl.within(monthOnlyRow).getByText('685');
    expect(countdown).toBeOnTheScreen();
    expect(countdown.parent).toHaveStyle({
      borderStyle: 'dashed',
      minHeight: 46,
    });
    expect(rtl.within(countdown.parent).queryByText('*')).toBeNull();
    expect(rtl.within(monthOnlyRow).getByText('DAYS LEFT')).toBeOnTheScreen();
    await rtl.fireEvent.press(monthOnlyRow);
    const expiryDialog = () =>
      rtl.within(rtl.screen.getByTestId('expiry-details-dialog'));
    expect(expiryDialog().getByText('Nov 2028')).toBeOnTheScreen();
    expect(
      expiryDialog().getByText('Today (demo): 17 Dec 2026'),
    ).toBeOnTheScreen();
    expect(expiryDialog().getByText(/Exact day unknown/)).toBeOnTheScreen();
    expect(
      expiryDialog().getByText('685–714 possible days remaining'),
    ).toBeOnTheScreen();
    expect(
      expiryDialog().getByText(
        /The countdown is to 1 Nov 2028, the earliest possible date/,
      ),
    ).toBeOnTheScreen();
    await rtl.fireEvent.press(
      expiryDialog().getByRole('button', { name: 'Done' }),
    );
    expect(rtl.screen.queryByTestId('expiry-details-dialog')).toBeNull();

    const exactRow = rtl.screen.getByRole('button', {
      name: 'Qatar Privilege Club, 74,600 Avios, 30 Nov 2028, open expiry details',
    });
    expect(rtl.within(exactRow).getByText('714')).toBeOnTheScreen();
    expect(rtl.within(exactRow).queryByText('*')).toBeNull();
    await rtl.fireEvent.press(exactRow);
    expect(expiryDialog().getByText('30 Nov 2028')).toBeOnTheScreen();
    expect(expiryDialog().queryByText(/Exact day unknown/)).toBeNull();
    await rtl.fireEvent.press(
      expiryDialog().getByRole('button', { name: 'View account' }),
    );
    expect(rtl.screen.getByText('Membership tier')).toBeOnTheScreen();
    expect(rtl.screen.queryByText(/Date not set/)).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    expect(openBrowserAsync).not.toHaveBeenCalled();
  } finally {
    getSupabaseClient.mockReturnValue({ client: null });
  }
});

test('an unsynced catalog program opens manual entry directly', async () => {
  await mount();
  await press('wallet-first-add');
  await press('provider-add-hilton');
  expect(rtl.screen.getByTestId('manual-program-name').props.value).toBe(
    'Hilton Honors',
  );
});

test('the manual editor has visible Back navigation when its account disappears', async () => {
  const state = createDefaultUserWalletState(owner.id);
  const account = {
    id: 'manual-edit-removed',
    programName: 'Sample manual',
    providerId: 'custom',
    category: 'other',
    source: 'manual',
    balance: 100,
    unit: 'points',
    expiryDate: null,
    expiryConfirmed: false,
    syncStatus: 'manual',
    statusText: 'Manual',
    updatedAt: '2026-01-02T00:00:00.000Z',
  };
  await storage.setItem(
    key,
    JSON.stringify({ ...state, personalAccounts: [account] }),
  );
  let wallet;
  await mount((value) => {
    wallet = value;
  });
  await press('wallet-account-row');
  await press('account-edit-manual');

  await rtl.act(async () => {
    expect(wallet.removePersonalAccount(owner.id, account.id, 'manual')).toBe(
      true,
    );
  });
  expect(rtl.screen.getByRole('alert')).toHaveTextContent(
    'This account is no longer in your Wallet.',
  );
  expect(rtl.screen.queryByTestId('manual-save')).toBeNull();
  await rtl.fireEvent.press(rtl.screen.getByRole('button', { name: 'Back' }));
  expect(
    rtl.screen.queryByText('This account is no longer in your Wallet.'),
  ).toBeNull();
});

test('a synced account cannot be manually edited or duplicated from custom setup', async () => {
  const state = createDefaultUserWalletState(owner.id);
  const existing = {
    id: 'synthetic-partner-id',
    programName: 'Qatar Privilege Club',
    providerId: 'qatar-airways',
    category: 'airline',
    source: 'synced',
    balance: 100,
    unit: 'Avios',
    expiryDate: null,
    syncStatus: 'synced',
    statusText: 'Updated',
    updatedAt: '2026-01-02T00:00:00.000Z',
  };
  await storage.setItem(
    key,
    JSON.stringify({ ...state, personalAccounts: [existing] }),
  );
  let wallet;
  await mount((value) => {
    wallet = value;
  });
  await press('wallet-account-row');
  expect(rtl.screen.queryByTestId('account-edit-manual')).toBeNull();
  expect(rtl.screen.queryByText('Open official website')).toBeNull();
  expect(rtl.screen.queryByText(/^DEMO-/)).toBeNull();
  expect(rtl.screen.queryByLabelText(/^Sample · Sync/)).toBeNull();
  expect(rtl.screen.getAllByText('Unavailable').length).toBeGreaterThan(0);
  expect(openBrowserAsync).not.toHaveBeenCalled();
  // Old event handlers cannot write another owner's Wallet, or delete a newly
  // synced account using confirmation from an older manual version.
  const draft = {
    programName: 'Another program',
    balance: 42,
    unit: 'points',
    expiryDate: null,
  };
  expect(wallet.saveManualAccount('previous-owner', draft)).toBeNull();
  expect(
    wallet.saveManualAccount(owner.id, { ...draft, id: existing.id }),
  ).toBeNull();
  expect(
    wallet.removePersonalAccount('previous-owner', existing.id, 'synced'),
  ).toBe(false);
  expect(wallet.removePersonalAccount(owner.id, existing.id, 'manual')).toBe(
    false,
  );
  await rtl.fireEvent.press(rtl.screen.getByLabelText('Back'));
  await rtl.fireEvent.press(
    rtl.screen.getByRole('button', { name: 'Add account' }),
  );
  await change('provider-search', 'Qatar');
  expect(rtl.screen.queryByTestId('provider-add-qatar-airways')).toBeNull();
  await press('provider-custom-manual');
  await change('manual-program-name', 'Qatar Airways');
  await change('manual-balance', '42');
  await press('manual-save');
  expect(rtl.screen.getByText(/already in your Wallet/)).toBeOnTheScreen();
  expect(await snapshot()).toMatchObject([existing]);
});

const partnerPrograms = [
  ['air-india', 'Air India Maharaja Club', 'airline'],
  ['indigo', 'IndiGo BluChip', 'airline'],
  ['accor', 'ALL Accor', 'hotel'],
  ['marriott', 'Marriott Bonvoy', 'hotel'],
  ['singapore-airlines', 'Singapore KrisFlyer', 'airline'],
  ['qatar-airways', 'Qatar Privilege Club', 'airline'],
  ['virgin-atlantic', 'Virgin Atlantic Flying Club', 'airline'],
  ['emirates', 'Emirates Skywards', 'airline'],
  ['british-airways', 'British Airways Club', 'airline'],
];

async function showSyncedPartner(
  providerId,
  programName,
  category,
  linked,
  enrolled = linked,
) {
  const state = createDefaultUserWalletState(owner.id);
  const remoteId = '130e6b91-7d4a-4db5-8a75-123456789abc';
  await storage.setItem(
    key,
    JSON.stringify({
      ...state,
      personalAccounts: [
        {
          id: linked ? 'linked-partner' : `cloud-${remoteId}`,
          providerId,
          programName,
          category,
          source: 'synced',
          balance: 12000,
          unit: 'points',
          expiryDate: null,
          syncStatus: linked ? 'synced' : 'stale',
          statusText: linked ? 'Synced' : 'Cloud copy · Reconnect to refresh',
          syncMemberKey: linked ? 'a'.repeat(64) : undefined,
          membershipEnrolled: enrolled,
          updatedAt: new Date().toISOString(),
          lastSyncedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
        },
      ],
    }),
  );
  await mount();
  if (!linked) {
    expect(
      rtl.screen.getByTestId('wallet-account-row').props.accessibilityLabel,
    ).toMatch(/, Synced 2 hours ago,/);
  }
  await press('wallet-account-row');
}

test.each(partnerPrograms)(
  '%s cloud copy explains the missing membership link and never suggests re-adding',
  async (provider, program, category) => {
    await showSyncedPartner(provider, program, category, false);
    expect(rtl.screen.queryByLabelText('Sync now')).toBeNull();
    expect(rtl.screen.queryByLabelText('Link on this device')).toBeNull();
    expect(rtl.screen.getByText(/originally linked/)).toBeOnTheScreen();
    expect(
      rtl.screen.queryByText(/Reconnect to refresh|remove the copy/i),
    ).toBeNull();
    expect(rtl.screen.queryByTestId('account-edit-manual')).toBeNull();

    // The explicit removal decision is still separate from the read-only notice.
    await rtl.fireEvent.press(
      rtl.screen.getByText('Unlink and remove account'),
    );
    expect(
      rtl.screen.getByText(/other signed-in devices after they sync/),
    ).toBeOnTheScreen();
    expect(
      rtl.screen.getByText(/membership and points stay with the provider/),
    ).toBeOnTheScreen();
    await rtl.fireEvent.press(rtl.screen.getByText('Cancel'));
    expect(await snapshot()).toMatchObject([
      { providerId: provider, balance: 12000 },
    ]);
  },
);

test('disconnect is hidden until cross-device membership enrollment is confirmed', async () => {
  await showSyncedPartner(
    'british-airways',
    'British Airways Club',
    'airline',
    true,
    false,
  );
  expect(rtl.screen.queryByText('Disconnect on this device')).toBeNull();
  if (Platform.OS === 'ios') {
    expect(rtl.screen.getByLabelText('Sync now')).toBeOnTheScreen();
  }
});

test('a linked partner can disconnect on this device without removing the Wallet row', async () => {
  await showSyncedPartner(
    'british-airways',
    'British Airways Club',
    'airline',
    true,
  );
  expect(rtl.screen.getByText('Disconnect on this device')).toBeOnTheScreen();
  await rtl.fireEvent.press(rtl.screen.getByText('Disconnect on this device'));
  expect(
    rtl.screen.getByText(
      /does not remove the account from other signed-in devices/,
    ),
  ).toBeOnTheScreen();
  await rtl.fireEvent.press(rtl.screen.getByText('Disconnect this device'));
  const accounts = await snapshot();
  expect(accounts).toMatchObject([
    { providerId: 'british-airways', balance: 12000, membershipEnrolled: true },
  ]);
  expect(accounts[0].syncMemberKey).toBeUndefined();
  expect(rtl.screen.queryByText('Disconnect on this device')).toBeNull();
  if (Platform.OS === 'ios') {
    // A verified Wallet row can be linked again, even after removing the local key.
    expect(rtl.screen.getByLabelText('Sync now')).toBeOnTheScreen();
  }
});

if (Platform.OS === 'ios') {
  test.each(partnerPrograms)(
    '%s retains the Sync now action on the linked device',
    async (provider, program, category) => {
      await showSyncedPartner(provider, program, category, true);
      expect(rtl.screen.getByLabelText('Sync now')).toBeOnTheScreen();
      expect(
        rtl.screen.queryByText(
          /originally linked|membership isn’t verified here/,
        ),
      ).toBeNull();
    },
  );
}

if (Platform.OS === 'android') {
  const captureHardwareBack = () => {
    const { BackHandler } = require('react-native');
    const handlers = new Set();
    const spy = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation((event, handler) => {
        expect(event).toBe('hardwareBackPress');
        handlers.add(handler);
        return { remove: () => handlers.delete(handler) };
      });
    const deviceBack = async () => {
      const handler = [...handlers].at(-1);
      if (!handler) return false;
      let handled;
      await rtl.act(() => {
        handled = handler();
      });
      return handled;
    };
    return { deviceBack, spy };
  };

  test('Android Back follows manual, directory, and Details routes but leaves Wallet root to Android', async () => {
    const { deviceBack, spy } = captureHardwareBack();

    try {
      await mount();
      expect(
        await rtl.screen.findByTestId('wallet-first-add'),
      ).toBeOnTheScreen();
      expect(await deviceBack()).toBe(false);
      await press('wallet-first-add');
      await press('provider-add-hilton');
      expect(await deviceBack()).toBe(true);
      expect(rtl.screen.getByTestId('provider-add-hilton')).toBeOnTheScreen();
      expect(await deviceBack()).toBe(true);
      expect(rtl.screen.getByTestId('wallet-first-add')).toBeOnTheScreen();
      expect(await deviceBack()).toBe(false);

      await press('wallet-first-add');
      await press('provider-add-hilton');
      await change('manual-balance', '1200');
      await press('manual-save');
      await press('wallet-account-row');
      await press('account-edit-manual');
      expect(await deviceBack()).toBe(true);
      expect(rtl.screen.getByText('Manual tracking')).toBeOnTheScreen();

      await rtl.fireEvent.press(
        rtl.screen.getByRole('button', { name: 'Remove account' }),
      );
      const [confirmation] = rtl.screen.container.queryAll(
        (node) =>
          node.props.visible && typeof node.props.onRequestClose === 'function',
      );
      expect(confirmation).toBeDefined();
      expect(await deviceBack()).toBe(false); // The native Modal owns this Back.
      await rtl.fireEvent(confirmation, 'requestClose');
      expect(await snapshot()).toHaveLength(1);
      expect(rtl.screen.getByText('Manual tracking')).toBeOnTheScreen();
      expect(await deviceBack()).toBe(true);
      expect(rtl.screen.getByTestId('wallet-account-row')).toBeOnTheScreen();
      expect(await deviceBack()).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  test('Android Back keeps the Feed editor open during a request and returns through previews', async () => {
    const { liveConnection } = require('../../../src/data/feedConnection');
    const { deviceBack, spy } = captureHardwareBack();
    let finishLoad;
    liveConnection.mockReturnValue({
      drafts: () =>
        new Promise((resolve) => {
          finishLoad = resolve;
        }),
    });
    const draft = {
      id: 'synthetic-system-back-story',
      storyKey: 'synthetic-system-back',
      revision: 3,
      topic: 'guides',
      providerIds: ['indigo'],
      tags: [],
      title: 'Synthetic system back draft',
      summary: 'A local example.',
      imageId: null,
      details: null,
      sourceName: 'Example program',
      sourceUrl: 'https://example.test/official',
      sourceVerifiedAt: null,
      publishedAt: null,
      deadline: null,
      draftDeadline: null,
    };

    try {
      let wallet;
      await mount((value) => {
        wallet = value;
      });
      await rtl.screen.findByTestId('wallet-first-add');
      await rtl.act(() => wallet.setModal({ type: 'feed-editor' }));
      expect(await deviceBack()).toBe(true);
      expect(rtl.screen.getByText('Review queue')).toBeOnTheScreen();
      await rtl.act(() => finishLoad([draft]));
      await rtl.fireEvent.press(
        await rtl.screen.findByRole('button', {
          name: new RegExp(draft.title),
        }),
      );
      const publish = () =>
        rtl.screen.getByRole('button', {
          name: 'Approve and publish revision 3',
        });
      expect(publish()).toBeDisabled();
      await rtl.fireEvent.press(
        rtl.screen.getByRole('button', { name: 'Open reader preview' }),
      );
      expect(rtl.screen.getByText('PRIVATE PREVIEW')).toBeOnTheScreen();
      expect(await deviceBack()).toBe(true);
      await rtl.fireEvent.press(rtl.screen.getByRole('checkbox'));
      expect(publish()).toBeEnabled();
      expect(await deviceBack()).toBe(true);
      // Going back to the queue starts a refresh, so wait until it finishes.
      expect(rtl.screen.getByText('Review queue')).toBeOnTheScreen();
      await rtl.act(() => finishLoad([draft]));
      expect(await deviceBack()).toBe(true);
      expect(rtl.screen.getByTestId('wallet-first-add')).toBeOnTheScreen();
      expect(await deviceBack()).toBe(false);
    } finally {
      liveConnection.mockReset();
      spy.mockRestore();
    }
  });
}
