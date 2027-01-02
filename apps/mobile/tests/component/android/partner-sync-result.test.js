jest.mock('@sentry/react-native', () => ({}));
jest.mock('../../../src/state/WalletContext', () => ({ useWallet: jest.fn() }));
jest.mock('../../../src/loyalty-accounts/partnerSession', () => ({
  clearOwnedPartnerStores: jest.fn(),
}));

const React = require('react');
const rtl = require('@testing-library/react-native');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const { useWallet } = require('../../../src/state/WalletContext');
const { LIGHT_THEME } = require('../../../src/theme/tokens');
const {
  PartnerSyncResultModal,
} = require('../../../src/components/PartnerSyncResultModal');
const {
  partnerSyncSuccessResult,
  partnerSyncFailureResult,
} = require('../../../src/loyalty-accounts/partnerSyncResult');

async function renderResult(fields) {
  useWallet.mockReturnValue({
    palette: LIGHT_THEME,
    resolvedTheme: 'light',
  });
  await rtl.render(
    React.createElement(
      SafeAreaProvider,
      {
        initialMetrics: {
          frame: { x: 0, y: 0, width: 400, height: 840 },
          insets: { top: 0, bottom: 0, left: 0, right: 0 },
        },
      },
      React.createElement(PartnerSyncResultModal, {
        result: partnerSyncSuccessResult('ALL Accor', fields),
        onDone: jest.fn(),
      }),
    ),
  );
}

test('the sync result expiry row exposes the full Points expiry label', async () => {
  await renderResult([
    { label: 'Balance', value: '11,200 Reward points' },
    { label: 'Tier', value: 'Gold' },
    { label: 'Expiry', value: '11,200 in Nov 2030' },
  ]);
  const expiry = rtl.screen.getByTestId('partner-sync-expiry');
  expect(expiry).toHaveTextContent('Points expiry · 11,200 in Nov 2030');
  expect(rtl.screen.queryByText('in Nov 2030')).toBeNull();
  expect(rtl.screen.queryByText('11,200 in Nov 2030')).toBeNull();
});

const {
  clearOwnedPartnerStores,
} = require('../../../src/loyalty-accounts/partnerSession');
const {
  PARTNER_ACCOUNT_MISMATCH_MESSAGE,
} = require('../../../src/utils/walletMessages');
const owner = 'fixture-wallet-owner';
const scope = { ownerId: owner, providerId: 'british-airways' };

function resultView(props) {
  return React.createElement(
    SafeAreaProvider,
    {
      initialMetrics: {
        frame: { x: 0, y: 0, width: 400, height: 840 },
        insets: { top: 0, bottom: 0, left: 0, right: 0 },
      },
    },
    React.createElement(PartnerSyncResultModal, props),
  );
}

function signedInAs(id) {
  useWallet.mockReturnValue({
    palette: LIGHT_THEME,
    resolvedTheme: 'light',
    authUser: { id },
    sessionKind: 'authenticated',
  });
}

function failedResult(message = PARTNER_ACCOUNT_MISMATCH_MESSAGE) {
  return {
    result: partnerSyncFailureResult('British Airways Club', message),
    onDone: jest.fn(),
    onRetry: jest.fn(),
    signInScope: scope,
  };
}

function switchSignInButton() {
  return rtl.screen.getByRole('button', {
    name: 'Use a different partner account',
  });
}

beforeEach(() => clearOwnedPartnerStores.mockReset());

test('mismatch clears only the active owner and provider before reopening sign-in', async () => {
  signedInAs(owner);
  let complete;
  clearOwnedPartnerStores.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  const props = failedResult();
  await rtl.render(resultView(props));

  expect(
    rtl.screen.queryByRole('button', { name: 'Retry partner sync' }),
  ).toBeNull();
  await rtl.fireEvent.press(switchSignInButton());
  expect(switchSignInButton()).toBeDisabled();
  expect(clearOwnedPartnerStores.mock.calls).toEqual([
    [owner, 'british-airways'],
  ]);
  expect(props.onRetry).not.toHaveBeenCalled();
  await rtl.act(() => complete('cleared'));
  expect(props.onRetry).toHaveBeenCalledTimes(1);
});

test('failed profile reset preserves the result and offers a recovery instruction', async () => {
  signedInAs(owner);
  clearOwnedPartnerStores.mockResolvedValueOnce('failed');
  const props = failedResult();
  await rtl.render(resultView(props));
  await rtl.fireEvent.press(switchSignInButton());
  expect(rtl.screen.getByRole('alert')).toHaveTextContent(/restart LibreMiles/);
  expect(switchSignInButton()).toBeEnabled();
  expect(props.onRetry).not.toHaveBeenCalled();
});

test('transient failures do not clear partner sign-in; an owner change cancels the retry', async () => {
  signedInAs(owner);
  const transient = failedResult('Couldn’t verify membership. Try again.');
  const view = await rtl.render(resultView(transient));
  await rtl.fireEvent.press(
    rtl.screen.getByRole('button', { name: 'Retry partner sync' }),
  );
  expect(transient.onRetry).toHaveBeenCalledTimes(1);
  expect(clearOwnedPartnerStores).not.toHaveBeenCalled();

  let complete;
  clearOwnedPartnerStores.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  const mismatch = failedResult();
  await view.rerender(resultView(mismatch));
  await rtl.fireEvent.press(switchSignInButton());
  signedInAs('another-owner');
  await view.rerender(resultView(mismatch));
  expect(
    rtl.screen.queryByRole('button', {
      name: 'Use a different partner account',
    }),
  ).toBeNull();
  await rtl.act(() => complete('cleared'));
  expect(mismatch.onRetry).not.toHaveBeenCalled();
});
