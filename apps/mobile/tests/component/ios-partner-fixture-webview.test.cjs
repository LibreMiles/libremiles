jest.mock('../../src/state/WalletContext', () => ({ useWallet: jest.fn() }));
jest.mock('../../src/loyalty-accounts/partnerSession', () => ({
  supportsPartnerBrowser: () => true,
  preparePartnerStore: jest.fn(),
  usesIOSPartnerFixture: () => true,
}));
jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    WebView: React.forwardRef((props, ref) =>
      React.createElement(View, { ...props, ref, testID: 'native-browser' }),
    ),
  };
});
const React = require('react');
const rtl = require('@testing-library/react-native');
const { useWallet } = require('../../src/state/WalletContext');
const {
  preparePartnerStore,
} = require('../../src/loyalty-accounts/partnerSession');
const { PartnerWebView } = require('../../src/loyalty-accounts/PartnerWebView');
const {
  BRITISH_AIRWAYS_ACCOUNT_URL,
} = require('../../src/loyalty-accounts/british-airways');

const LOGIN_URL = 'https://www.britishairways.com/nx/b/account/login';

beforeEach(() => {
  preparePartnerStore.mockReset();
  useWallet.mockReset();
  useWallet.mockReturnValue({
    sessionKind: 'authenticated',
    authUser: { id: 'owner-A' },
  });
  preparePartnerStore.mockResolvedValue('owned-id');
});

test('iOS smoke fixtures serve HTML and allow the current route document once', async () => {
  await rtl.render(
    React.createElement(PartnerWebView, {
      ownerId: 'owner-A',
      partnerId: 'british-airways',
      source: { uri: BRITISH_AIRWAYS_ACCOUNT_URL },
      onShouldStartLoadWithRequest: () => true,
    }),
  );
  const browser = await rtl.screen.findByTestId('native-browser');
  expect(browser.props.source.html).toMatch(/British Airways Club/);
  expect(browser.props.source.baseUrl).toBe(BRITISH_AIRWAYS_ACCOUNT_URL);
  expect(browser.props.source.uri).toBeUndefined();

  const decide = browser.props.onShouldStartLoadWithRequest;
  expect(decide({ url: BRITISH_AIRWAYS_ACCOUNT_URL })).toBe(true);
  expect(decide({ url: BRITISH_AIRWAYS_ACCOUNT_URL })).toBe(false);
  expect(decide({ url: LOGIN_URL })).toBe(false);

  await rtl.waitFor(() => {
    expect(rtl.screen.getByTestId('native-browser').props.source.html).toMatch(
      /Start synthetic sign-in/,
    );
  });
  const loginBrowser = rtl.screen.getByTestId('native-browser');
  expect(loginBrowser.props.source.baseUrl).toBe(LOGIN_URL);
  expect(
    loginBrowser.props.onShouldStartLoadWithRequest({ url: LOGIN_URL }),
  ).toBe(true);
  expect(
    loginBrowser.props.onShouldStartLoadWithRequest({
      url: 'https://www.britishairways.com/travel/home/public/en_gb/',
    }),
  ).toBe(false);
});
