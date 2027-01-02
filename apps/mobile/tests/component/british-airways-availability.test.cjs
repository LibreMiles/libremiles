jest.mock('react-native-webview', () => ({ WebView: jest.fn(() => null) }));
jest.mock('../../src/loyalty-accounts/partnerSession', () => ({
  supportsPartnerBrowser: () => true,
  usesIOSPartnerFixture: () => false,
  preparePartnerStore: jest
    .fn()
    .mockResolvedValue('12345678-1234-1234-1234-123456789012'),
}));
jest.mock('../../src/state/WalletContext', () => ({ useWallet: jest.fn() }));

const React = require('react');
const rtl = require('@testing-library/react-native');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const { WebView } = require('react-native-webview');
const { useWallet } = require('../../src/state/WalletContext');
const { LIGHT_THEME } = require('../../src/theme/tokens');

test('a fresh iOS Wallet can open the British Airways sign-in flow', async () => {
  const { AddAccountScreen } = require('../../src/screens/AddAccountScreen');
  const beginPartnerSyncAttempt = jest.fn();
  useWallet.mockReturnValue({
    palette: LIGHT_THEME,
    resolvedTheme: 'light',
    personalAccounts: [],
    authUser: { id: 'synthetic-owner' },
    sessionKind: 'authenticated',
    beginPartnerSyncAttempt,
  });

  await rtl.render(
    React.createElement(
      SafeAreaProvider,
      {
        initialMetrics: {
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 47, left: 0, right: 0, bottom: 34 },
        },
      },
      React.createElement(AddAccountScreen, { onClose: jest.fn() }),
    ),
  );
  const user = rtl.userEvent.setup();
  await user.press(
    rtl.screen.getByRole('button', { name: 'British Airways Club, Set up' }),
  );
  await user.press(
    rtl.screen.getByRole('button', { name: 'Connect British Airways Club' }),
  );
  expect(beginPartnerSyncAttempt).toHaveBeenCalledWith('synthetic-owner');
  expect(rtl.screen.getByText('Syncing account information')).toBeVisible();
  expect(WebView.mock.calls.at(-1)?.[0].source).toEqual({
    uri: 'https://www.britishairways.com/nx/b/customerhub/en/gbr/your-account/',
  });
});
