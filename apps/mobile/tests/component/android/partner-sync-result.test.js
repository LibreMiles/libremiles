jest.mock('@sentry/react-native', () => ({}));
jest.mock('../../../src/state/WalletContext', () => ({ useWallet: jest.fn() }));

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
