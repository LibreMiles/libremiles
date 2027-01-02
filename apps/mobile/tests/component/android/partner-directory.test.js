jest.mock('@sentry/react-native', () => ({}));
jest.mock('../../../src/state/WalletContext', () => {
  const wallet = {
    palette: require('../../../src/theme/tokens').LIGHT_THEME,
    resolvedTheme: 'light',
    personalAccounts: [],
    authUser: { id: '11111111-1111-4111-8111-111111111111' },
    sessionKind: 'authenticated',
    setModal: jest.fn(),
    setActiveTab: jest.fn(),
    beginPartnerSyncAttempt: jest.fn(),
  };
  return { useWallet: () => wallet };
});
jest.mock('../../../src/loyalty-accounts/partnerSession', () => ({
  supportsPartnerBrowser: () => true,
  usesAndroidPartnerFixture: () => false,
}));
jest.mock('../../../src/components/PartnerSyncStatusLine', () => ({
  PartnerSyncStatusLine: () => null,
}));
jest.mock('../../../src/loyalty-accounts/PartnerWebView', () => ({
  PartnerWebView: ({ partnerId, ownerId }) =>
    require('react').createElement(require('react-native').Text, {
      testID: `browser-${partnerId}`,
      accessibilityLabel: ownerId,
    }),
}));

const React = require('react');
const { Platform } = require('react-native');
const rtl = require('@testing-library/react-native');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const { AddAccountScreen } = require('../../../src/screens/AddAccountScreen');

test.each([
  ['air-india', 'Connect Air India'],
  ['indigo', 'Connect IndiGo'],
  ['accor', 'Connect ALL Accor'],
  ['marriott', 'Connect Marriott Bonvoy'],
  ['singapore-airlines', 'Connect KrisFlyer'],
  ['qatar-airways', 'Connect Privilege Club'],
  ['virgin-atlantic', 'Connect Flying Club'],
  ['emirates', 'Connect Emirates Skywards'],
  ['british-airways', 'Connect British Airways Club'],
])(
  'an authorized Android %s entry opens its shared partner pilot',
  async (partner, label) => {
    expect(Platform.OS).toBe('android');
    await rtl.render(
      React.createElement(
        SafeAreaProvider,
        {
          initialMetrics: {
            frame: { x: 0, y: 0, width: 400, height: 840 },
            insets: { top: 0, bottom: 0, left: 0, right: 0 },
          },
        },
        React.createElement(AddAccountScreen, {
          onClose: jest.fn(),
          initialProviderId: partner,
        }),
      ),
    );
    expect(rtl.screen.getByTestId('provider-preview-manual')).toBeOnTheScreen();
    await rtl.fireEvent.press(rtl.screen.getByText(label));
    expect(await rtl.screen.findByTestId(`browser-${partner}`)).toHaveProp(
      'accessibilityLabel',
      '11111111-1111-4111-8111-111111111111',
    );
  },
);

test('Android Back returns from a partner preview to the directory; the native pilot owns Back during sign-in', async () => {
  const { BackHandler } = require('react-native');
  const handlers = new Set();
  const listener = jest
    .spyOn(BackHandler, 'addEventListener')
    .mockImplementation((_, handler) => {
      handlers.add(handler);
      return { remove: () => handlers.delete(handler) };
    });
  const onClose = jest.fn();
  const back = async () => {
    const handler = [...handlers].at(-1);
    expect(handler).toBeDefined();
    await rtl.act(() => {
      expect(handler()).toBe(true);
    });
  };
  try {
    await rtl.render(
      React.createElement(
        SafeAreaProvider,
        {
          initialMetrics: {
            frame: { x: 0, y: 0, width: 400, height: 840 },
            insets: { top: 0, bottom: 0, left: 0, right: 0 },
          },
        },
        React.createElement(AddAccountScreen, { onClose }),
      ),
    );
    await rtl.fireEvent.press(rtl.screen.getByTestId('provider-add-emirates'));
    expect(rtl.screen.getByText('Connect Emirates Skywards')).toBeOnTheScreen();
    await back();
    expect(rtl.screen.getByTestId('provider-add-emirates')).toBeOnTheScreen();
    expect(onClose).not.toHaveBeenCalled();

    await rtl.fireEvent.press(rtl.screen.getByTestId('provider-add-emirates'));
    await rtl.fireEvent.press(
      rtl.screen.getByText('Connect Emirates Skywards'),
    );
    expect(rtl.screen.getByTestId('browser-emirates')).toBeOnTheScreen();
    expect(handlers.size).toBe(0);
    const [nativeModal] = rtl.screen.container.queryAll(
      (node) =>
        node.props.visible !== false &&
        typeof node.props.onRequestClose === 'function',
    );
    expect(nativeModal).toBeDefined();
    await rtl.fireEvent(nativeModal, 'requestClose');
    expect(rtl.screen.getByText('Connect Emirates Skywards')).toBeOnTheScreen();
    expect(onClose).not.toHaveBeenCalled();

    await back();
    await back();
    expect(onClose).toHaveBeenCalledTimes(1);
  } finally {
    listener.mockRestore();
  }
});
