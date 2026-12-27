jest.mock('../../src/state/WalletContext', () => ({ useWallet: jest.fn() }));

const React = require('react');
const rtl = require('@testing-library/react-native');
const { act, render, userEvent } = rtl;
const { Platform } = require('react-native');
const { SafeAreaProvider } = require('react-native-safe-area-context');
const {
  AccountDeletionModal,
} = require('../../src/components/AccountDeletionModal');
const { useWallet } = require('../../src/state/WalletContext');
const { LIGHT_THEME } = require('../../src/theme/tokens');

const intent = { ownerId: 'synthetic-owner', email: 'owner@example.test' };
const initialMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const btn = (name) => rtl.screen.getByRole('button', { name });
async function open(
  permanentlyDeleteAccount,
  verifyAccountDeletionIdentity = jest.fn(),
) {
  const onClose = jest.fn();
  const endAccountDeletion = jest.fn();
  useWallet.mockReturnValue({
    palette: LIGHT_THEME,
    endAccountDeletion,
    permanentlyDeleteAccount,
    verifyAccountDeletionIdentity,
  });
  await render(
    React.createElement(
      SafeAreaProvider,
      { initialMetrics },
      React.createElement(AccountDeletionModal, { intent, onClose }),
    ),
  );
  return { user: userEvent.setup(), onClose, endAccountDeletion };
}

test('disclosure and Cancel do not request permanent deletion', async () => {
  const request = jest.fn();
  const { user, onClose, endAccountDeletion } = await open(request);
  expect(rtl.screen.queryByText(intent.email)).not.toBeOnTheScreen();
  expect(
    rtl.screen.getByText(
      /Unpublished Feed drafts you submitted can stay in the private editor queue/,
    ),
  ).toBeVisible();
  expect(
    rtl.screen.getByText(/including unfinished sign-ins. Old shared sign-ins/),
  ).toBeVisible();
  await user.press(btn('Continue'));
  expect(rtl.screen.getByText(intent.email)).toBeVisible();
  expect(request).not.toHaveBeenCalled();
  await user.press(btn('Cancel'));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(endAccountDeletion).toHaveBeenCalledWith(intent);
  expect(request).not.toHaveBeenCalled();
});

test.each(['android', 'web'])(
  'discloses same-device partner sign-ins may remain on %s',
  async (os) => {
    const platform = Platform.OS;
    Platform.OS = os;
    try {
      await open(jest.fn());
      expect(
        rtl.screen.getByText(/Partner sign-ins on this device may remain/),
      ).toHaveTextContent(/sign out on the provider’s own page/);
      expect(
        rtl.screen.queryByText(/Your private partner sign-ins/),
      ).not.toBeOnTheScreen();
    } finally {
      Platform.OS = platform;
    }
  },
);

test('reauthentication is same-account UX and never submits automatically', async () => {
  const request = jest
    .fn()
    .mockResolvedValueOnce('reauth_required')
    .mockResolvedValueOnce('delete_unconfirmed');
  const reauth = jest
    .fn()
    .mockResolvedValueOnce('wrong_account')
    .mockResolvedValueOnce('verified');
  const { user } = await open(request, reauth);
  await user.press(btn('Continue'));
  await user.press(btn('Permanently delete my account'));
  expect(await rtl.screen.findByText('Verify your sign-in')).toBeVisible();
  expect(rtl.screen.getByText(/without entering a password/)).toBeVisible();
  await user.press(btn('Sign in again'));
  expect(
    await rtl.screen.findByText(
      'That was a different account. Choose the account shown above.',
    ),
  ).toBeVisible();
  expect(request).toHaveBeenCalledTimes(1);
  await user.press(btn('Sign in again'));
  expect(rtl.screen.getByText(intent.email)).toBeVisible();
  expect(request).toHaveBeenCalledTimes(1);
  await user.press(btn('Permanently delete my account'));
  expect(await rtl.screen.findByRole('alert')).toHaveTextContent(
    /We couldn’t confirm whether the account was deleted\./,
  );
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenNthCalledWith(2, intent);
});

test('a pending destructive request disables both Delete and Cancel until it resolves', async () => {
  let finish;
  const request = jest.fn().mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { user, onClose } = await open(request);
  await user.press(btn('Continue'));
  await user.press(btn('Permanently delete my account'));
  expect(btn('Deleting account…')).toBeDisabled();
  expect(btn('Cancel')).toBeDisabled();
  await user.press(btn('Deleting account…'));
  await user.press(btn('Cancel'));
  expect(request).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => {
    finish('unauthorized');
  });
  expect(await rtl.screen.findByRole('alert')).toHaveTextContent(
    /We couldn’t verify this session or confirm deletion\./,
  );
});
