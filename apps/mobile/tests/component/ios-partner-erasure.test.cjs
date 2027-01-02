const mockNative = {
  clearAndroidProfile: jest.fn(),
  clearAndroidOwner: jest.fn(),
  clearOwnerPartnerStore: jest.fn(),
  clearOwnerPartnerStores: jest.fn(),
  clearLegacyPartnerSignIns: jest.fn(),
};
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  requireOptionalNativeModule: () => mockNative,
}));

const {
  clearOwnedPartnerStores,
} = require('../../src/loyalty-accounts/partnerSession');
const owner = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  for (const method of Object.values(mockNative)) method.mockReset();
});

test.each([
  [true, 'cleared'],
  [false, 'failed'],
  [null, 'failed'],
  [undefined, 'failed'],
  ['cleared', 'failed'],
])(
  'iOS native cleanup only succeeds for exact true (%s)',
  async (value, expected) => {
    mockNative.clearOwnerPartnerStore.mockResolvedValue(value);
    mockNative.clearOwnerPartnerStores.mockResolvedValue(value);
    await expect(clearOwnedPartnerStores(owner, 'emirates')).resolves.toBe(
      expected,
    );
    await expect(clearOwnedPartnerStores(owner)).resolves.toBe(expected);
    expect(mockNative.clearOwnerPartnerStore.mock.calls).toEqual([
      [owner, 'emirates'],
    ]);
    expect(mockNative.clearOwnerPartnerStores.mock.calls).toEqual([[owner]]);
    expect(mockNative.clearLegacyPartnerSignIns).not.toHaveBeenCalled();
    expect(mockNative.clearAndroidOwner).not.toHaveBeenCalled();
    expect(mockNative.clearAndroidProfile).not.toHaveBeenCalled();
  },
);
