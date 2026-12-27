jest.mock('../../src/state/WalletContext', () => ({ useWallet: jest.fn() }));
jest.mock('../../src/loyalty-accounts/partnerSession', () => ({
  preparePartnerStore: jest.fn(),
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
const { render, act } = rtl;
const { useWallet } = require('../../src/state/WalletContext');
const {
  preparePartnerStore,
} = require('../../src/loyalty-accounts/partnerSession');
const { PartnerWebView } = require('../../src/loyalty-accounts/PartnerWebView');

const view = (owner, partner = 'air-india', extra = {}) =>
  React.createElement(PartnerWebView, {
    ownerId: owner,
    partnerId: partner,
    source: { uri: 'https://placeholder.invalid' },
    ...extra,
  });
const auth = (id) =>
  useWallet.mockReturnValue({
    sessionKind: id ? 'authenticated' : 'signed_out',
    authUser: id ? { id } : null,
  });
const deferred = () => {
  let finish;
  const promise = new Promise((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
};
beforeEach(() => {
  preparePartnerStore.mockReset();
  useWallet.mockReset();
});

test('mounts no WebView before positive binding or on stale owner; preserves policy callbacks once bound', async () => {
  auth('owner-A');
  const a = deferred(),
    b = deferred();
  preparePartnerStore
    .mockReturnValueOnce(a.promise)
    .mockReturnValueOnce(b.promise);
  const policy = jest.fn(),
    received = jest.fn();
  const app = await render(view('owner-A'));
  expect(rtl.screen.queryByTestId('native-browser')).toBeNull();
  auth('owner-B');
  await app.rerender(view('owner-A'));
  await act(() => a.finish('stale-id'));
  expect(rtl.screen.queryByTestId('native-browser')).toBeNull();
  await app.rerender(
    view('owner-B', 'marriott', {
      onShouldStartLoadWithRequest: policy,
      onMessage: received,
      sharedCookiesEnabled: true,
    }),
  );
  expect(rtl.screen.queryByTestId('native-browser')).toBeNull();
  await act(() => b.finish('owned-id'));
  expect(rtl.screen.getByTestId('native-browser').props).toMatchObject({
    nativeID: 'libremiles-partner:owned-id',
    sharedCookiesEnabled: false,
    useSharedProcessPool: false,
    onShouldStartLoadWithRequest: policy,
    onMessage: received,
  });
  expect(preparePartnerStore.mock.calls).toEqual([
    ['owner-A', 'air-india'],
    ['owner-B', 'marriott'],
  ]);
  auth(null);
  await app.rerender(view('owner-B', 'marriott'));
  expect(rtl.screen.queryByTestId('native-browser')).toBeNull();
});

test('missing native support refuses source; private retry still requires a valid owner/provider', async () => {
  auth('A');
  preparePartnerStore
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce('emirates-id');
  const app = await render(view('A', 'emirates'));
  expect(
    rtl.screen.getByText(/Private partner sign-in couldn’t open/),
  ).toBeTruthy();
  expect(rtl.screen.queryByTestId('native-browser')).toBeNull();
  await app.rerender(view('A', 'emirates', { incognito: true }));
  expect(rtl.screen.getByTestId('native-browser').props).toMatchObject({
    nativeID: 'libremiles-partner:emirates-id',
    incognito: true,
  });
  expect(preparePartnerStore).toHaveBeenCalledTimes(2);
});
