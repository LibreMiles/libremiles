jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../../src/loyalty-accounts/partnerSession', () => ({
  clearPartnerSession: jest.fn(),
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
  native.clearPartnerSession.mockResolvedValue('cleared');
  native.hasPartnerSiteData.mockResolvedValue(false);
});
test('a pilot abandoned before linking cannot be attributed or erased; its retention is reported', async () => {
  const receipt = createDeviceErasure('abandoned-pilot', [
    { providerId: 'marriott' },
  ]);
  expect(receipt.providers).toEqual([]);
  native.hasPartnerSiteData
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(null);
  for (let i = 0; i < 2; i++) {
    await expect(eraseDeviceWallet(receipt, () => true)).resolves.toBe(
      'shared_signins_retained',
    );
  }
  expect(native.clearPartnerSession).not.toHaveBeenCalled();
});
test('recognizes newly integrated providers using the shared registry and never clears other owner sessions', async () => {
  const receipt = createDeviceErasure('former-owner', [
    { providerId: 'emirates', syncMemberKey: 'fixture' },
    { providerId: 'british-airways', syncMemberKey: 'fixture' },
    { providerId: 'hilton', syncMemberKey: 'fixture' },
  ]);
  expect(receipt.providers).toEqual(['emirates', 'british-airways']);
  await storage.setItem(getUserWalletStorageKey('former-owner'), 'old wallet');
  await storage.setItem(getUserWalletStorageKey('other-owner'), 'keep me');
  await expect(eraseDeviceWallet(receipt, () => false)).resolves.toBe(
    'shared_signins_retained',
  );
  await expect(eraseDeviceWallet(receipt, () => true)).resolves.toBe(
    'shared_signins_retained',
  );
  expect(native.clearPartnerSession).not.toHaveBeenCalled();
  expect(native.hasPartnerSiteData).not.toHaveBeenCalled();
  expect(
    await storage.getItem(getUserWalletStorageKey('former-owner')),
  ).toBeNull();
  expect(await storage.getItem(getUserWalletStorageKey('other-owner'))).toBe(
    'keep me',
  );
});
test('even a linked provider is retained on signed-out recovery; only the immediate same-owner operation can clear it', async () => {
  const receipt = createDeviceErasure('former-single-owner', [
    { providerId: 'marriott', syncMemberKey: 'fixture' },
  ]);
  native.hasPartnerSiteData.mockResolvedValueOnce(true);
  await expect(eraseDeviceWallet(receipt, () => true)).resolves.toBe(
    'shared_signins_retained',
  );
  expect(native.clearPartnerSession).not.toHaveBeenCalled();
  await expect(eraseDeviceWallet(receipt, () => true, true)).resolves.toBe(
    'cleared',
  );
  expect(native.clearPartnerSession).toHaveBeenCalledTimes(1);
  expect(native.clearPartnerSession).toHaveBeenCalledWith('marriott');
});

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
  expect(native.clearPartnerSession).not.toHaveBeenCalled();
  expect(native.hasPartnerSiteData).not.toHaveBeenCalled();
});
