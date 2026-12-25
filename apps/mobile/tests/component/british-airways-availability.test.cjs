jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('../../src/state/WalletContext', () => ({ useWallet: jest.fn() }));

const React = require('react');
const rtl = require('@testing-library/react-native');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const { useWallet } = require('../../src/state/WalletContext');
const { LIGHT_THEME } = require('../../src/theme/tokens');

test('iOS development: a fresh Wallet can select British Airways without a pilot flag', async () => {
  const oldFlag = process.env.EXPO_PUBLIC_ENABLE_BRITISH_AIRWAYS_PILOT;
  delete process.env.EXPO_PUBLIC_ENABLE_BRITISH_AIRWAYS_PILOT;
  try {
    const { AddAccountScreen } = require('../../src/screens/AddAccountScreen');
    useWallet.mockReturnValue({
      palette: LIGHT_THEME,
      resolvedTheme: 'light',
      personalAccounts: [],
      authUser: { id: 'synthetic-owner' },
      sessionKind: 'authenticated',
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
    expect(
      rtl.screen.getByRole('button', { name: 'Connect British Airways Club' }),
    ).toBeVisible();
  } finally {
    if (oldFlag === undefined)
      delete process.env.EXPO_PUBLIC_ENABLE_BRITISH_AIRWAYS_PILOT;
    else process.env.EXPO_PUBLIC_ENABLE_BRITISH_AIRWAYS_PILOT = oldFlag;
  }
});
