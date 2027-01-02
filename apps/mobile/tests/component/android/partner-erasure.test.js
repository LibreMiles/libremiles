jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@sentry/react-native', () => ({}));
const mockNative = {
  bindAndroidProfile: jest.fn(),
  clearAndroidProfile: jest.fn(),
  clearAndroidOwner: jest.fn(),
  clearOwnerPartnerStores: jest.fn(),
  clearLegacyPartnerSignIns: jest.fn(),
  hasPartnerData: jest.fn(),
};
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  requireOptionalNativeModule: () => mockNative,
}));

const {
  clearOwnedPartnerStores,
} = require('../../../src/loyalty-accounts/partnerSession');
const {
  eraseDeviceWallet,
  eraseUnconfirmedDeviceWallet,
} = require('../../../src/data/accountDeletionLocal');
const storage = require('@react-native-async-storage/async-storage');
const { getUserWalletStorageKey } = require('../../../src/data/walletStore');
const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';

beforeEach(async () => {
  for (const method of Object.values(mockNative)) method.mockReset();
  await storage.clear();
});

test.each([
  ['cleared', 'cleared'],
  ['retired', 'cleared'],
  ['failed', 'failed'],
  [null, 'failed'],
  ['unexpected', 'failed'],
  [undefined, 'failed'],
])(
  'Android unlink with %s dispatches only to the selected UID/provider and returns %s',
  async (native, expected) => {
    mockNative.clearAndroidProfile.mockResolvedValue(native);
    await expect(clearOwnedPartnerStores(owner, 'emirates')).resolves.toBe(
      expected,
    );
    expect(mockNative.clearAndroidProfile.mock.calls).toEqual([
      [owner, 'emirates'],
    ]);
    expect(mockNative.clearAndroidOwner).not.toHaveBeenCalled();
    expect(mockNative.clearOwnerPartnerStores).not.toHaveBeenCalled();
  },
);

test('a proven receipt erases only its Android owner, including when no partner was linked', async () => {
  mockNative.clearAndroidOwner.mockResolvedValue(true);
  await storage.setItem(getUserWalletStorageKey(owner), 'saved A');
  await storage.setItem(getUserWalletStorageKey(other), 'saved B');
  await expect(
    eraseDeviceWallet({ ownerId: owner, providers: [] }),
  ).resolves.toBe('cleared');
  expect(await storage.getItem(getUserWalletStorageKey(owner))).toBeNull();
  expect(await storage.getItem(getUserWalletStorageKey(other))).toBe('saved B');
  expect(mockNative.clearAndroidOwner.mock.calls).toEqual([[owner]]);
  expect(mockNative.clearAndroidProfile).not.toHaveBeenCalled();
  expect(mockNative.clearOwnerPartnerStores).not.toHaveBeenCalled();
  expect(mockNative.clearLegacyPartnerSignIns).not.toHaveBeenCalled();
  expect(mockNative.hasPartnerData).not.toHaveBeenCalled();
});

test.each([false, null, undefined, 'unexpected'])(
  'Android owner cleanup does not report success for native %s',
  async (value) => {
    mockNative.clearAndroidOwner.mockResolvedValue(value);
    await expect(
      eraseDeviceWallet({ ownerId: owner, providers: [] }),
    ).rejects.toThrow(/private partner sign-ins/);
  },
);

test('unconfirmed device-only erasure never changes a partner session', async () => {
  await eraseUnconfirmedDeviceWallet(owner);
  expect(mockNative.clearAndroidOwner).not.toHaveBeenCalled();
  expect(mockNative.clearAndroidProfile).not.toHaveBeenCalled();
});
