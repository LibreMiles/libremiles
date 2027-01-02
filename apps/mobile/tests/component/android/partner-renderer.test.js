jest.mock('../../../src/state/WalletContext', () => ({
  useWallet: () => ({
    sessionKind: 'authenticated',
    authUser: { id: 'fixture-owner' },
    palette: { ink: '#111D29', accent: '#006D58' },
  }),
}));
jest.mock('../../../src/loyalty-accounts/partnerSession', () => ({
  bindAndroidPartnerProfile: jest.fn(async () => 'ready'),
  observeAndroidPartnerMessages: () => ({ remove() {} }),
  observeAndroidPartnerNavigationBlocked: jest.fn(() => ({ remove() {} })),
  observeAndroidPartnerKeyboardOverlap: () => ({ remove() {} }),
  supportsPartnerBrowser: () => true,
}));
jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    WebView: React.forwardRef((props, ref) =>
      React.createElement(View, { ...props, ref, testID: 'fake-webview' }),
    ),
  };
});

const React = require('react');
const native = require('react-native');
const rtl = require('@testing-library/react-native');
const {
  PartnerWebView,
} = require('../../../src/loyalty-accounts/PartnerWebView');
const {
  bindAndroidPartnerProfile,
  observeAndroidPartnerNavigationBlocked,
} = require('../../../src/loyalty-accounts/partnerSession');

test('retry replaces the closed Android renderer and rebinds the private store before loading', async () => {
  bindAndroidPartnerProfile.mockClear();
  const nativeHandle = jest.spyOn(native, 'findNodeHandle').mockReturnValue(17);
  const source = { uri: 'https://partner.example.test/sign-in' };
  try {
    await rtl.render(
      React.createElement(PartnerWebView, {
        ownerId: 'fixture-owner',
        partnerId: 'british-airways',
        source,
      }),
    );

    const webview = () => rtl.screen.getByTestId('fake-webview');
    const layout = () => rtl.fireEvent(webview().parent, 'layout');
    expect(webview().props.source).toBeUndefined();
    await layout();
    await rtl.waitFor(() => expect(webview().props.source).toEqual(source));
    await rtl.fireEvent(webview(), 'renderProcessGone', {
      nativeEvent: { didCrash: true },
    });
    expect(rtl.screen.queryByTestId('fake-webview')).toBeNull();
    await rtl.fireEvent.press(
      rtl.screen.getByRole('button', { name: 'Retry partner sign-in' }),
    );
    expect(webview().props.source).toBeUndefined();
    await layout();
    await rtl.waitFor(() => expect(webview().props.source).toEqual(source));
    expect(bindAndroidPartnerProfile.mock.calls).toEqual([
      [17, 'fixture-owner', 'british-airways'],
      [17, 'fixture-owner', 'british-airways'],
    ]);
  } finally {
    nativeHandle.mockRestore();
  }
});

test('an unavailable navigation closes only its own Android sign-in view', async () => {
  observeAndroidPartnerNavigationBlocked.mockClear();
  const nativeHandle = jest.spyOn(native, 'findNodeHandle').mockReturnValue(17);
  try {
    await rtl.render(
      React.createElement(PartnerWebView, {
        ownerId: 'fixture-owner',
        partnerId: 'british-airways',
        source: { uri: 'https://www.britishairways.com/sign-in' },
      }),
    );
    await rtl.fireEvent(
      rtl.screen.getByTestId('fake-webview').parent,
      'layout',
    );
    const onBlocked = observeAndroidPartnerNavigationBlocked.mock.calls[0][0];
    await rtl.act(() => onBlocked({ tag: 18 }));
    expect(rtl.screen.queryByTestId('fake-webview')).not.toBeNull();
    await rtl.act(() => onBlocked({ tag: 17 }));
    expect(rtl.screen.queryByTestId('fake-webview')).toBeNull();
    expect(rtl.screen.getByRole('alert')).toHaveTextContent(
      'This page isn’t an approved sign-in page for this partner.',
    );
  } finally {
    nativeHandle.mockRestore();
  }
});
