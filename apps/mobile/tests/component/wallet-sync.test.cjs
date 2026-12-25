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
jest.mock('../../src/auth/googleAuth', () => ({
  restoreGoogleSession: jest.fn(),
  subscribeGoogleAuthChanges: () => () => {},
}));
jest.mock('../../src/data/cloudWallet', () => ({
  ...jest.requireActual('../../src/data/cloudWallet'),
  getCloudWalletStatus: async () => ({
    ok: false,
    error: 'Cloud unavailable in this device-storage fixture.',
  }),
}));
jest.mock('../../src/data/walletRemote', () => ({
  supabaseCloudWalletTransport: jest.fn(),
}));
jest.mock('../../src/auth/supabase', () => ({
  getSupabaseClient: jest.fn(),
}));

const React = require('react');
const { Pressable, Text } = require('react-native');
const rtl = require('@testing-library/react-native');
const storage = require('@react-native-async-storage/async-storage');
const { restoreGoogleSession } = require('../../src/auth/googleAuth');
const { getUserWalletStorageKey } = require('../../src/data/storage');
const { WalletProvider, useWallet } = require('../../src/state/WalletContext');

const owner = {
  id: 'synthetic-wallet-owner',
  email: null,
  fullName: null,
  avatarUrl: null,
  provider: 'google',
};
const summary = {
  memberId: '123456789',
  balance: 4200,
  tier: 'Blu 2',
  pointsExpiry: { amount: 600, month: 6, year: 2027 },
};
const storageKey = getUserWalletStorageKey(owner.id);

function WalletSyncHarness() {
  const wallet = useWallet();
  const [result, setResult] = React.useState(null);
  if (!wallet.hydrated || wallet.authUser?.id !== owner.id) {
    return React.createElement(Text, null, 'Restoring wallet');
  }

  const account = wallet.personalAccounts[0];
  const sync = async (incoming) => {
    setResult(await wallet.saveIndiGoSync(owner.id, incoming, account?.id));
  };
  const action = (name, onPress) =>
    React.createElement(
      Pressable,
      { accessibilityRole: 'button', onPress },
      React.createElement(Text, null, name),
    );

  return React.createElement(
    React.Fragment,
    null,
    React.createElement(
      Text,
      null,
      account ? 'Saved balance: ' + account.balance : 'Empty wallet',
    ),
    result && React.createElement(Text, { accessibilityRole: 'alert' }, result),
    action('Save verified balance', () => sync(summary)),
    action('Update with different membership', () =>
      sync({ ...summary, memberId: '987654321', balance: 12 }),
    ),
    action('Update balance', () => sync({ ...summary, balance: 4500 })),
    action('Open partner site', () => wallet.beginPartnerSyncAttempt(owner.id)),
  );
}

beforeEach(async () => {
  await storage.clear();
  restoreGoogleSession.mockResolvedValue({ user: owner });
});

test('a failed save rolls back the visible and persisted balance, and retry updates both', async () => {
  await rtl.render(
    React.createElement(
      WalletProvider,
      null,
      React.createElement(WalletSyncHarness),
    ),
  );
  const user = rtl.userEvent.setup();
  await user.press(
    await rtl.screen.findByRole('button', { name: 'Save verified balance' }),
  );
  expect(await rtl.screen.findByText('Saved balance: 4200')).toBeVisible();
  const original = await storage.getItem(storageKey);
  expect(JSON.parse(original).personalAccounts[0].balance).toBe(4200);

  await user.press(
    rtl.screen.getByRole('button', {
      name: 'Update with different membership',
    }),
  );
  expect(
    await rtl.screen.findByText(/saved balance is unchanged/),
  ).toBeVisible();
  expect(rtl.screen.getByText('Saved balance: 4200')).toBeVisible();
  expect(await storage.getItem(storageKey)).toBe(original);

  storage.setItem.mockRejectedValueOnce(
    new Error('Synthetic disk write failure'),
  );
  await user.press(rtl.screen.getByRole('button', { name: 'Update balance' }));
  expect(
    await rtl.screen.findByText(/couldn’t save the balance/),
  ).toBeVisible();
  expect(rtl.screen.getByText('Saved balance: 4200')).toBeVisible();
  expect(await storage.getItem(storageKey)).toBe(original);

  await user.press(rtl.screen.getByRole('button', { name: 'Update balance' }));
  expect(await rtl.screen.findByText('Saved balance: 4500')).toBeVisible();
  expect(rtl.screen.queryByRole('alert')).not.toBeOnTheScreen();
  const {
    personalAccounts: [saved],
  } = JSON.parse(await storage.getItem(storageKey));
  expect(saved).toMatchObject({
    balance: 4500,
    membershipTier: 'Blu 2',
    pointsExpiry: summary.pointsExpiry,
  });
});

test('opening a partner site records its owner even when no account is saved', async () => {
  await rtl.render(
    React.createElement(
      WalletProvider,
      null,
      React.createElement(WalletSyncHarness),
    ),
  );
  const user = rtl.userEvent.setup();
  const open = await rtl.screen.findByRole('button', {
    name: 'Open partner site',
  });
  const marker = 'libremiles.wallet.partner-site-opened.v1:' + owner.id;
  expect(await storage.getAllKeys()).not.toContain(marker);
  await user.press(open);
  await rtl.waitFor(async () =>
    expect(await storage.getAllKeys()).toContain(marker),
  );
  expect(await storage.getItem(storageKey)).toBeNull();
});
