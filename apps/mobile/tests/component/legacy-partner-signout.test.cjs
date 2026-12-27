jest.mock('../../src/state/WalletContext', () => ({ useWallet: jest.fn() }));
const mockNative = {
  clearLegacyPartnerSignIns: jest.fn(),
  clearProvider: jest.fn(),
};
jest.mock('expo', () => ({
  requireOptionalNativeModule: () => mockNative,
}));

const React = require('react');
const rtl = require('@testing-library/react-native');
const { Platform } = require('react-native');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const native = mockNative;
const {
  LegacyPartnerSignOutModal,
} = require('../../src/components/LegacyPartnerSignOutModal');
const {
  canClearLegacyPartnerSignIns,
  clearLegacyPartnerSignIns,
} = require('../../src/loyalty-accounts/partnerSession');
const { useWallet } = require('../../src/state/WalletContext');
const { LIGHT_THEME } = require('../../src/theme/tokens');

const initialMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};
const button = (name) => rtl.screen.getByRole('button', { name });

async function open() {
  const onClose = jest.fn();
  useWallet.mockReturnValue({ palette: LIGHT_THEME });
  await rtl.render(
    React.createElement(
      SafeAreaProvider,
      { initialMetrics },
      React.createElement(LegacyPartnerSignOutModal, { onClose }),
    ),
  );
  return { onClose, user: rtl.userEvent.setup() };
}

beforeEach(() => {
  Platform.OS = 'ios';
  native.clearLegacyPartnerSignIns.mockReset();
  native.clearProvider.mockReset();
});

test('opening or cancelling the confirmation never clears any cookie', async () => {
  const { onClose, user } = await open();
  expect(
    rtl.screen.getByText(/Other people who use LibreMiles here/),
  ).toBeVisible();
  expect(rtl.screen.getByText(/This doesn’t clear Safari/)).toBeVisible();
  expect(native.clearLegacyPartnerSignIns).not.toHaveBeenCalled();
  await user.press(button('Cancel'));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(native.clearLegacyPartnerSignIns).not.toHaveBeenCalled();
  expect(native.clearProvider).not.toHaveBeenCalled();
});

test('only explicit confirmation starts one cleanup, even with repeated taps', async () => {
  let resolve;
  native.clearLegacyPartnerSignIns.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { onClose, user } = await open();
  await user.press(button('Clear shared sign-ins'));
  expect(button('Cancel')).toBeDisabled();
  expect(button('Clearing sign-ins…')).toBeDisabled();
  await user.press(button('Clearing sign-ins…'));
  expect(native.clearLegacyPartnerSignIns).toHaveBeenCalledTimes(1);
  expect(native.clearProvider).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  await rtl.act(async () => resolve(true));
  expect(await rtl.screen.findByRole('alert')).toHaveTextContent(
    'Old shared partner sign-ins were cleared on this device.',
  );
  await user.press(button('Close'));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('a failed or incomplete clear is reported and retry requires another tap', async () => {
  native.clearLegacyPartnerSignIns
    .mockResolvedValueOnce(false)
    .mockRejectedValueOnce(new Error('synthetic native error'))
    .mockResolvedValueOnce(true);
  const { user } = await open();
  await user.press(button('Clear shared sign-ins'));
  expect(await rtl.screen.findByRole('alert')).toHaveTextContent(
    /Some may remain/,
  );
  expect(native.clearLegacyPartnerSignIns).toHaveBeenCalledTimes(1);
  await user.press(button('Try again'));
  expect(await rtl.screen.findByRole('alert')).toHaveTextContent(
    /Some may remain/,
  );
  await user.press(button('Try again'));
  expect(await rtl.screen.findByRole('alert')).toHaveTextContent(
    /were cleared/,
  );
  expect(native.clearLegacyPartnerSignIns).toHaveBeenCalledTimes(3);
});

test.each(['android', 'web'])(
  'does not expose or invoke legacy cleanup on %s',
  async (os) => {
    Platform.OS = os;
    expect(canClearLegacyPartnerSignIns()).toBe(false);
    await expect(clearLegacyPartnerSignIns()).resolves.toBe('unavailable');
    expect(native.clearLegacyPartnerSignIns).not.toHaveBeenCalled();
  },
);

test('older iOS builds do not fall back to a provider or broad wipe', async () => {
  const method = native.clearLegacyPartnerSignIns;
  native.clearLegacyPartnerSignIns = undefined;
  try {
    expect(canClearLegacyPartnerSignIns()).toBe(false);
    await expect(clearLegacyPartnerSignIns()).resolves.toBe('unavailable');
    expect(native.clearProvider).not.toHaveBeenCalled();
  } finally {
    native.clearLegacyPartnerSignIns = method;
  }
});
