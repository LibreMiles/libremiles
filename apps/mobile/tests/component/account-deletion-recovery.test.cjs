// Real WalletProvider, lifecycle, recovery notice and journal. Mock the auth
// transport, device files, and the native erase boundary; never contact a service.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-secure-store', () => ({
  deleteItemAsync: jest.fn(),
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
}));
jest.mock('../../src/auth/googleAuth', () => ({
  restoreGoogleSession: jest.fn(),
  signOutDeletedOwner: jest.fn(),
  subscribeGoogleAuthChanges: () => () => {},
}));
jest.mock('../../src/auth/supabase', () => ({
  getSupabaseClient: jest.fn(),
}));
jest.mock('../../src/data/cloudWallet', () => ({
  ...jest.requireActual('../../src/data/cloudWallet'),
  getCloudWalletStatus: async () => ({
    ok: false,
    error: 'Cloud wallet transport is disabled in this fixture.',
  }),
}));
jest.mock('../../src/data/walletRemote', () => ({
  supabaseCloudWalletTransport: jest.fn(),
}));
jest.mock('../../src/loyalty-accounts/partnerSession', () => ({
  clearOwnedPartnerStores: jest.fn(),
  hasPartnerSiteData: jest.fn(),
}));

const React = require('react');
const rtl = require('@testing-library/react-native');
const { Platform, Text } = require('react-native');
const storage = require('@react-native-async-storage/async-storage');
const secure = require('expo-secure-store');
const { getSupabaseClient } = require('../../src/auth/supabase');
const {
  restoreGoogleSession,
  signOutDeletedOwner,
} = require('../../src/auth/googleAuth');
const {
  rememberDeletionCheck,
  rememberLocalWalletRemoval,
  readDeletionChecks,
  readDeletionTicket,
} = require('../../src/data/accountDeletionJournal');
const {
  clearOwnedPartnerStores,
  hasPartnerSiteData,
} = require('../../src/loyalty-accounts/partnerSession');
const { getUserWalletStorageKey } = require('../../src/data/walletStore');
const {
  DeletionRecoveryNotice,
} = require('../../src/components/DeletionRecoveryNotice');
const { WalletProvider, useWallet } = require('../../src/state/WalletContext');

const a = '40000000-0000-4000-8000-000000000001';
const b = '40000000-0000-4000-8000-000000000002';
const endpoint = 'http://127.0.0.1:55431';
const ticket = (id) => 'v1.' + id + '.1800000000.' + 'A'.repeat(43);
const secureValues = new Map();
const readStatus = new Map();
const initialSet = storage.setItem.getMockImplementation();
const originalFetch = global.fetch;
const oldUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const oldKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const sessionFor = (id) => ({
  id,
  email: 'fixture@example.test',
  fullName: 'Fixture',
  avatarUrl: null,
  provider: 'google',
});
const status = (code, body) => ({ status: code, json: async () => body });

function Harness() {
  const { authHydrated, authBusy, authUser } = useWallet();
  return React.createElement(
    React.Fragment,
    null,
    React.createElement(
      Text,
      null,
      authHydrated ? (authUser?.id ?? 'Signed out') : 'Restoring identity',
    ),
    React.createElement(Text, null, authBusy ? 'Auth busy' : 'Auth ready'),
    React.createElement(DeletionRecoveryNotice),
  );
}

const open = () =>
  rtl.render(
    React.createElement(WalletProvider, null, React.createElement(Harness)),
  );
const button = (name) => rtl.screen.getByRole('button', { name });
async function seedCheck(id, removed = false) {
  const check = { endpoint, receipt: { ownerId: id, providers: [] } };
  await rememberDeletionCheck(check, ticket(id));
  if (removed) await rememberLocalWalletRemoval(check);
}
function savedWallet(id) {
  return JSON.stringify({
    version: 2,
    ownerUserId: id,
    hasCompletedOnboarding: true,
    settings: {
      theme: 'light',
      expiryReminders: true,
      syncIssues: true,
      monthlySummary: false,
    },
    savedFeedIds: [],
    personalAccounts: [],
  });
}
function setEnvironment(key, value) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

beforeEach(async () => {
  jest.clearAllMocks();
  storage.setItem.mockImplementation(initialSet);
  await storage.clear();
  secureValues.clear();
  readStatus.clear();
  secure.setItemAsync.mockImplementation(async (key, value) => {
    secureValues.set(key, value);
  });
  secure.getItemAsync.mockImplementation(
    async (key) => secureValues.get(key) ?? null,
  );
  secure.deleteItemAsync.mockImplementation(async (key) => {
    secureValues.delete(key);
  });
  setEnvironment('EXPO_PUBLIC_SUPABASE_URL', endpoint);
  setEnvironment(
    'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'sb_publishable_recovery_fixture',
  );
  getSupabaseClient.mockReturnValue({
    client: {
      auth: {
        getSession: async () => ({ data: { session: null }, error: null }),
      },
    },
  });
  restoreGoogleSession.mockResolvedValue({ user: null, session: null });
  signOutDeletedOwner.mockResolvedValue(true);
  clearOwnedPartnerStores.mockResolvedValue('cleared');
  hasPartnerSiteData.mockResolvedValue(false);
  global.fetch = jest.fn(async (url, init) => {
    expect(url).toBe(endpoint + '/functions/v1/delete-account');
    const body = JSON.parse(init.body);
    expect(Object.keys(body)).toEqual(['status']);
    expect(init.headers.Authorization).toBeUndefined();
    const response = readStatus.get(body.status);
    return response ? await response() : status(503, { code: 'unavailable' });
  });
});

afterEach(() => {
  setEnvironment('EXPO_PUBLIC_SUPABASE_URL', oldUrl);
  setEnvironment('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY', oldKey);
  global.fetch = originalFetch;
});

test('local-only recovery after relaunch does not delay another UID, and only later positive proof retires the requested owner', async () => {
  await seedCheck(a, true);
  await storage.setItem(getUserWalletStorageKey(b), savedWallet(b));
  restoreGoogleSession.mockResolvedValue({
    user: sessionFor(b),
    session: null,
  });
  let release;
  readStatus.set(
    ticket(a),
    () =>
      new Promise((done) => {
        release = done;
      }),
  );
  await open();
  expect(await rtl.screen.findByText(b)).toBeVisible();
  expect(rtl.screen.getByText('Auth ready')).toBeVisible();
  await rtl.waitFor(() => expect(typeof release).toBe('function'));
  expect(clearOwnedPartnerStores).not.toHaveBeenCalled();
  expect(await readDeletionTicket(a)).toBe(ticket(a));

  await rtl.act(async () => release(status(503, { code: 'unavailable' })));
  expect(
    rtl.screen.getByText(/Cloud account deletion is still unconfirmed/),
  ).toBeVisible();
  expect(
    rtl.screen.queryByRole('button', {
      name: 'Remove this wallet from this device only',
    }),
  ).toBeNull();
  const user = rtl.userEvent.setup();
  readStatus.set(ticket(a), () => status(200, { deleted: false }));
  await user.press(button('Check deletion status'));
  expect(
    await rtl.screen.findByText(/cloud account still existed/),
  ).toBeVisible();
  expect(await readDeletionTicket(a)).toBe(ticket(a));
  expect(clearOwnedPartnerStores).not.toHaveBeenCalled();

  readStatus.set(ticket(a), () => status(200, { deleted: true }));
  await user.press(button('Check deletion status'));
  expect(
    await rtl.screen.findByText(
      /account from the deletion request was deleted/,
    ),
  ).toBeVisible();
  expect(rtl.screen.getByText(b)).toBeVisible();
  expect(await storage.getItem(getUserWalletStorageKey(b))).toBe(
    savedWallet(b),
  );
  expect(clearOwnedPartnerStores.mock.calls).toEqual([[a]]);
  expect(signOutDeletedOwner).toHaveBeenCalledTimes(1);
  expect(signOutDeletedOwner.mock.calls[0][0]).toBe(a);
  expect(signOutDeletedOwner.mock.calls[0][1]()).toBe(false);
  expect(await readDeletionTicket(a)).toBeNull();
  expect(await readDeletionChecks()).toEqual([]);
});

test('explicit server rejection of a local-only ticket ends status retry without erasure', async () => {
  await seedCheck(a, true);
  readStatus.set(ticket(a), () =>
    status(403, { code: 'invalid_status_ticket' }),
  );
  await open();
  expect(
    await rtl.screen.findByText(/deletion status check is no longer valid/),
  ).toBeVisible();
  expect(await readDeletionChecks()).toEqual([]);
  expect(await readDeletionTicket(a)).toBeNull();
  expect(clearOwnedPartnerStores).not.toHaveBeenCalled();
  expect(signOutDeletedOwner).not.toHaveBeenCalled();
  expect(
    rtl.screen.queryByRole('button', { name: 'Check deletion status' }),
  ).toBeNull();
});

test('one older locally removed receipt does not prevent a different unconfirmed device-only wipe; marker write failure keeps its proof', async () => {
  await seedCheck(a, true);
  await seedCheck(b);
  await storage.setItem(getUserWalletStorageKey(b), savedWallet(b));
  await open();
  await rtl.screen.findByRole('button', {
    name: 'Remove this wallet from this device only',
  });
  const user = rtl.userEvent.setup();
  const pressRemove = () =>
    user.press(button('Remove this wallet from this device only'));
  await pressRemove();
  expect(await storage.getItem(getUserWalletStorageKey(b))).toBe(
    savedWallet(b),
  );
  await user.press(button('Cancel'));
  expect(await storage.getItem(getUserWalletStorageKey(b))).toBe(
    savedWallet(b),
  );
  let failMarker = true;
  storage.setItem.mockImplementation((key, value) => {
    if (
      failMarker &&
      key.endsWith('deletion-check.v1:' + b) &&
      JSON.parse(value).localWalletRemoved
    ) {
      return Promise.reject(new Error('Synthetic marker write failure'));
    }
    return initialSet(key, value);
  });
  await pressRemove();
  await user.press(button('Confirm removal from this device only'));
  expect(await storage.getItem(getUserWalletStorageKey(b))).toBeNull();
  expect(await readDeletionTicket(b)).toBe(ticket(b));
  expect(
    (await readDeletionChecks()).find((check) => check.receipt.ownerId === b)
      ?.localWalletRemoved,
  ).toBeUndefined();
  expect(
    await rtl.screen.findByRole('button', {
      name: 'Remove this wallet from this device only',
    }),
  ).toBeEnabled();

  failMarker = false;
  await pressRemove();
  await user.press(button('Confirm removal from this device only'));
  expect(
    await rtl.screen.findByText(/Cloud account deletion is still unconfirmed/),
  ).toBeVisible();
  expect(
    (await readDeletionChecks()).every((check) => check.localWalletRemoved),
  ).toBe(true);
  expect(await readDeletionTicket(a)).toBe(ticket(a));
  expect(await readDeletionTicket(b)).toBe(ticket(b));
  expect(clearOwnedPartnerStores).not.toHaveBeenCalled();
  expect(signOutDeletedOwner).not.toHaveBeenCalled();
  expect(
    rtl.screen.queryByRole('button', {
      name: 'Remove this wallet from this device only',
    }),
  ).toBeNull();
});

test('a reopened same UID is never fenced by a local-only marker while status stays unknown', async () => {
  await seedCheck(a, true);
  restoreGoogleSession.mockResolvedValue({
    user: sessionFor(a),
    session: null,
  });
  await open();
  expect(await rtl.screen.findByText(a)).toBeVisible();
  expect(rtl.screen.getByText('Auth ready')).toBeVisible();
  await rtl.waitFor(() =>
    expect(button('Check deletion status')).toBeEnabled(),
  );
  expect(await readDeletionTicket(a)).toBe(ticket(a));
  expect(clearOwnedPartnerStores).not.toHaveBeenCalled();

  readStatus.set(ticket(a), () => status(200, { deleted: true }));
  const user = rtl.userEvent.setup();
  await user.press(button('Check deletion status'));
  expect(await rtl.screen.findByText('Signed out')).toBeVisible();
  expect(clearOwnedPartnerStores.mock.calls).toEqual([[a]]);
  expect(await readDeletionTicket(a)).toBeNull();
});

test.each(['ios', 'android'])(
  'device-only notice accurately describes future cleanup on %s',
  async (os) => {
    const previousPlatform = Platform.OS;
    Platform.OS = os;
    try {
      await seedCheck(a, true);
      await open();
      const notice = await rtl.screen.findByText(
        /Cloud account deletion is still unconfirmed/,
      );
      expect(notice).toHaveTextContent(/Partner sign-ins haven’t changed/);
      if (os === 'ios') {
        expect(notice).toHaveTextContent(
          /finish clearing that account’s private partner sign-ins/,
        );
      } else {
        expect(notice).not.toHaveTextContent(
          /finish clearing|private partner sign-ins/,
        );
        expect(notice).toHaveTextContent(/sign out on the provider’s own page/);
      }
      expect(clearOwnedPartnerStores).not.toHaveBeenCalled();
    } finally {
      Platform.OS = previousPlatform;
    }
  },
);
