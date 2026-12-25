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
  getSupabaseClient: () => ({ client: null }),
}));

jest.mock('@sentry/react-native', () => ({}));
jest.mock('react-native-webview', () => ({
  WebView: () => {
    throw new Error('Manual entry must not open a partner WebView');
  },
}));

// Drive the actual AppShell and WalletProvider; only device/services are fixtures.
const React = require('react');
const { Platform } = require('react-native');
const rtl = require('@testing-library/react-native');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const {
  DebugDiagnosticsProvider,
} = require('../../../src/components/DebugDiagnosticsPanel');
const { WalletProvider } = require('../../../src/state/WalletContext');
const { AppShell } = require('../../../App');
const { restoreGoogleSession } = require('../../../src/auth/googleAuth');
const storage = require('@react-native-async-storage/async-storage');
const { getUserWalletStorageKey } = require('../../../src/data/storage');
const owner = {
  id: 'synthetic-manual-owner',
  email: null,
  fullName: null,
  avatarUrl: null,
  provider: 'google',
};
const key = getUserWalletStorageKey(owner.id);

const el = React.createElement;

async function mount() {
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
  expect(Platform.OS).toBe('android');
  await storage.clear();
  restoreGoogleSession.mockResolvedValue({ user: owner });
});

test('fresh Android Wallet: add a named program, relaunch, edit expiry precision, remove it; custom works too', async () => {
  const app = await mount();
  await press('wallet-first-add');
  expect(rtl.screen.queryByText('Connect British Airways Club')).toBeNull();
  await press('provider-add-qatar-airways');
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
  await press('wallet-account-row');
  expect(await rtl.screen.findByText('Manual tracking')).toBeOnTheScreen();
  expect(rtl.screen.queryByText('Sync supported')).toBeNull();
  expect(rtl.screen.queryByText('No expiry date set')).toBeNull();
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
});

test('guest demo stays read-only', async () => {
  restoreGoogleSession.mockResolvedValue({ user: null });
  await mount();
  await press('welcome-guest');
  expect(
    await rtl.screen.findByTestId('wallet-guest-preview'),
  ).toBeOnTheScreen();
  expect(rtl.screen.queryByTestId('wallet-first-add')).toBeNull();
  const guestRow = rtl.screen.getAllByTestId('wallet-account-row')[0];
  await rtl.fireEvent.press(guestRow);
  expect(
    await rtl.screen.findByText('Read-only guest preview'),
  ).toBeOnTheScreen();
  expect(rtl.screen.queryByTestId('account-edit-manual')).toBeNull();
  expect(rtl.screen.queryByText('Remove account')).toBeNull();
});
