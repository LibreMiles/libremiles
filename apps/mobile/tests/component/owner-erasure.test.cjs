jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../../src/loyalty-accounts/partnerSession', () => ({
  clearOwnedPartnerStores: jest.fn(),
  clearLegacyPartnerSignIns: jest.fn(),
  hasPartnerSiteData: jest.fn(),
}));
const storage = require('@react-native-async-storage/async-storage');
const native = require('../../src/loyalty-accounts/partnerSession');
const {
  createDeviceErasure,
  eraseDeviceWallet,
  eraseUnconfirmedDeviceWallet,
} = require('../../src/data/accountDeletionLocal');
const { getUserWalletStorageKey } = require('../../src/data/walletStore');
const {
  acceptCloudWalletNotice,
  getCloudWalletStatus,
} = require('../../src/data/cloudWallet');
const {
  getSyncReportingEnabled,
  setSyncReportingEnabled,
} = require('../../src/observability/syncReportingPreference');

beforeEach(async () => {
  await storage.clear();
  jest.clearAllMocks();
  native.clearOwnedPartnerStores.mockResolvedValue('cleared');
  native.hasPartnerSiteData.mockResolvedValue(false);
});
test.each([false, true, null])(
  'a confirmed receipt clears all owned stores including abandoned sign-ins and keeps legacy (%s)',
  async (legacyState) => {
    const receipt = createDeviceErasure('former-owner', []);
    native.hasPartnerSiteData.mockResolvedValue(legacyState);
    await storage.setItem(getUserWalletStorageKey('former-owner'), 'erase');
    await storage.setItem(getUserWalletStorageKey('other-owner'), 'keep');
    await expect(eraseDeviceWallet(receipt)).resolves.toBe(
      legacyState === false ? 'cleared' : 'shared_signins_retained',
    );
    expect(native.clearOwnedPartnerStores).toHaveBeenCalledWith('former-owner');
    expect(native.clearLegacyPartnerSignIns).not.toHaveBeenCalled();
    expect(
      await storage.getItem(getUserWalletStorageKey('former-owner')),
    ).toBeNull();
    expect(await storage.getItem(getUserWalletStorageKey('other-owner'))).toBe(
      'keep',
    );
  },
);
test.each(['failed', 'unavailable'])(
  'unsuccessful native removal (%s) leaves cleanup pending; never substitutes a legacy clear',
  async (result) => {
    const receipt = createDeviceErasure('former-owner', [
      { providerId: 'marriott', syncMemberKey: 'fixture' },
    ]);
    native.clearOwnedPartnerStores.mockResolvedValue(result);
    await expect(eraseDeviceWallet(receipt)).rejects.toThrow(
      'private partner sign-ins',
    );
    expect(native.clearOwnedPartnerStores).toHaveBeenCalledWith('former-owner');
    expect(native.clearLegacyPartnerSignIns).not.toHaveBeenCalled();
  },
);

test('an explicitly local-only wipe removes only the requested UID without retiring it or inspecting WebKit', async () => {
  const owner = 'local-only-owner';
  const other = 'other-live-owner';
  const mark = '2026-12-25T08:00:00Z';
  for (const id of [owner, other]) {
    await storage.setItem(getUserWalletStorageKey(id), 'saved-' + id);
    expect((await acceptCloudWalletNotice(storage, id, mark)).ok).toBe(true);
    await setSyncReportingEnabled(id, true);
  }
  await eraseUnconfirmedDeviceWallet(owner);
  expect(await storage.getItem(getUserWalletStorageKey(owner))).toBeNull();
  expect(await storage.getItem(getUserWalletStorageKey(other))).toBe(
    'saved-' + other,
  );
  expect(
    (await getCloudWalletStatus(storage, other)).status.noticeAcceptedAt,
  ).toBe(mark);
  expect(
    (await getCloudWalletStatus(storage, owner)).status.noticeAcceptedAt,
  ).toBeNull();
  expect(await getSyncReportingEnabled(owner)).toBe(false);
  expect(await getSyncReportingEnabled(other)).toBe(true);
  expect((await acceptCloudWalletNotice(storage, owner, mark)).ok).toBe(true);
  await setSyncReportingEnabled(owner, true);
  expect(await getSyncReportingEnabled(owner)).toBe(true);
  expect(native.clearOwnedPartnerStores).not.toHaveBeenCalled();
  expect(native.clearLegacyPartnerSignIns).not.toHaveBeenCalled();
  expect(native.hasPartnerSiteData).not.toHaveBeenCalled();
});
