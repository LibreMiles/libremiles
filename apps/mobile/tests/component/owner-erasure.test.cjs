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
  rememberPartnerSiteOpened,
} = require('../../src/data/accountDeletionLocal');
const {
  PARTNER_INTEGRATION_IDS,
} = require('../../src/loyalty-accounts/registry');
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
const clearedPartners = () =>
  native.clearPartnerSession.mock.calls.map(([provider]) => provider);

test('a partner site opened but never linked is cleared with the account, and not left in its place', async () => {
  await rememberPartnerSiteOpened('abandoned-pilot');
  const receipt = createDeviceErasure('abandoned-pilot', [
    { providerId: 'marriott' },
  ]);
  expect(receipt.providers).toEqual([]);
  await expect(eraseDeviceWallet(receipt, () => true, true)).resolves.toBe(
    'cleared',
  );
  expect(clearedPartners()).toEqual([...PARTNER_INTEGRATION_IDS]);
  expect(clearedPartners()).toContain('marriott');
  expect(await storage.getAllKeys()).not.toContainEqual(
    expect.stringContaining('abandoned-pilot'),
  );
});
test('an unlinked partner that cannot be cleared is reported as retained, not as a failed cleanup', async () => {
  const receipt = createDeviceErasure('abandoned-pilot', []);
  native.clearPartnerSession.mockImplementation(async (provider) =>
    provider === 'marriott' ? 'failed' : 'cleared',
  );
  native.hasPartnerSiteData.mockResolvedValueOnce(true);
  await expect(eraseDeviceWallet(receipt, () => true, true)).resolves.toBe(
    'shared_signins_retained',
  );
  expect(clearedPartners()).toEqual([...PARTNER_INTEGRATION_IDS]);

  const linked = createDeviceErasure('linked-owner', [
    { providerId: 'marriott', syncMemberKey: 'fixture' },
  ]);
  await expect(eraseDeviceWallet(linked, () => true, true)).rejects.toThrow(
    'Could not clear a saved partner sign-in',
  );
});
test('recovery cannot attribute an abandoned sign-in, so it keeps it and says so', async () => {
  const receipt = createDeviceErasure('abandoned-pilot', []);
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
test.each([
  [
    'has a wallet',
    () => storage.setItem(getUserWalletStorageKey('other-owner'), 'keep me'),
  ],
  [
    'only opened a partner site and saved nothing',
    () => rememberPartnerSiteOpened('other-owner'),
  ],
  [
    'left an older unowned wallet',
    () => storage.setItem('libremiles.wallet.state.v1', 'legacy'),
  ],
])(
  'keeps every partner sign-in when someone else on this device %s',
  async (_, arrange) => {
    await arrange();
    const before = await storage.getAllKeys();
    const receipt = createDeviceErasure('former-owner', [
      { providerId: 'marriott', syncMemberKey: 'fixture' },
    ]);
    await expect(eraseDeviceWallet(receipt, () => true, true)).resolves.toBe(
      'shared_signins_retained',
    );
    expect(native.clearPartnerSession).not.toHaveBeenCalled();
    expect(await storage.getAllKeys()).toEqual(expect.arrayContaining(before));
  },
);
test('stops clearing partners as soon as another owner signs in', async () => {
  const receipt = createDeviceErasure('former-owner', []);
  let sameOwner = true;
  native.clearPartnerSession.mockImplementationOnce(async () => {
    sameOwner = false;
    return 'cleared';
  });
  await expect(eraseDeviceWallet(receipt, () => sameOwner, true)).resolves.toBe(
    'shared_signins_retained',
  );
  expect(native.clearPartnerSession).toHaveBeenCalledTimes(1);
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
  expect(clearedPartners()[0]).toBe('marriott');
  expect(clearedPartners().sort()).toEqual([...PARTNER_INTEGRATION_IDS].sort());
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
