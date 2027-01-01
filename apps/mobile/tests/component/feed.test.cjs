jest.mock('../../src/state/WalletContext', () => ({ useWallet: jest.fn() }));
jest.mock('../../src/data/feedConnection', () => ({
  liveConnection: jest.fn(),
}));

const React = require('react');
const rtl = require('@testing-library/react-native');
const { act, render, userEvent } = rtl;
const { SafeAreaProvider } = require('react-native-safe-area-context');
const { FeedScreen } = require('../../src/screens/FeedScreen');
const { FeedEditorScreen } = require('../../src/screens/FeedEditorScreen');
const { useWallet } = require('../../src/state/WalletContext');
const { liveConnection } = require('../../src/data/feedConnection');
const { LIGHT_THEME } = require('../../src/theme/tokens');

const owner = 'synthetic-editor';
const draft = {
  id: 'synthetic-story',
  storyKey: 'synthetic-draft',
  revision: 3,
  topic: 'guides',
  providerIds: ['indigo'],
  tags: [],
  title: 'Synthetic draft',
  summary: 'An original synthetic brief.',
  imageId: null,
  details: null,
  sourceName: 'Example program',
  sourceUrl: 'https://example.test/official',
  sourceVerifiedAt: null,
  publishedAt: null,
  deadline: null,
  draftDeadline: null,
};

const published = {
  ...draft,
  title: 'Synthetic published story',
  sourceVerifiedAt: '2026-12-01T00:00:00Z',
  publishedAt: '2026-12-01T00:00:00Z',
};

const initialMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

function setup(component, props) {
  return render(
    React.createElement(
      SafeAreaProvider,
      { initialMetrics },
      React.createElement(component, props),
    ),
  );
}

beforeEach(() => {
  liveConnection.mockReset();
  useWallet.mockReset();
  useWallet.mockReturnValue({
    authUser: { id: owner },
    isGuestMode: false,
    personalAccounts: [],
    accounts: [],
    referenceToday: '2026-12-01',
    palette: LIGHT_THEME,
  });
});

test('loading Feed surfaces failures and Retry displays the published story', async () => {
  let rejectFirstRequest;
  const firstRequest = new Promise((_, reject) => {
    rejectFirstRequest = reject;
  });
  const latest = jest
    .fn()
    .mockReturnValueOnce(firstRequest)
    .mockResolvedValueOnce([published]);
  liveConnection.mockReturnValue({ latest });

  await setup(FeedScreen);
  expect(rtl.screen.getByText('Loading published stories…')).toBeVisible();
  await act(async () => {
    rejectFirstRequest(new Error('Synthetic offline failure'));
  });
  expect(
    rtl.screen.getByText('Couldn’t load the feed. Check your connection.'),
  ).toBeVisible();
  expect(rtl.screen.queryByText(published.title)).not.toBeOnTheScreen();

  await userEvent
    .setup()
    .press(rtl.screen.getByRole('button', { name: 'Retry' }));
  expect(await rtl.screen.findByText(published.title)).toBeVisible();
  expect(
    rtl.screen.queryByRole('button', { name: 'Retry' }),
  ).not.toBeOnTheScreen();
  expect(latest).toHaveBeenCalledTimes(2);
});

test('editor cannot publish without both preview and source confirmation', async () => {
  const approve = jest.fn().mockResolvedValue(published);
  liveConnection.mockReturnValue({
    drafts: jest.fn().mockResolvedValue([draft]),
    approve,
  });
  await setup(FeedEditorScreen, { owner, onClose: jest.fn() });
  const user = userEvent.setup();
  await user.press(
    await rtl.screen.findByRole('button', { name: new RegExp(draft.title) }),
  );

  const publishButton = () =>
    rtl.screen.getByRole('button', { name: 'Approve and publish revision 3' });
  expect(publishButton()).toBeDisabled();
  await user.press(rtl.screen.getByRole('checkbox'));
  expect(publishButton()).toBeDisabled();
  expect(approve).not.toHaveBeenCalled();

  await user.press(
    rtl.screen.getByRole('button', { name: 'Open reader preview' }),
  );
  expect(rtl.screen.getByText('PRIVATE PREVIEW')).toBeVisible();
  await user.press(rtl.screen.getByRole('button', { name: /Review/ }));
  await user.press(rtl.screen.getByRole('checkbox'));
  expect(publishButton()).toBeDisabled();
  await user.press(rtl.screen.getByRole('checkbox'));
  expect(publishButton()).toBeEnabled();
  await user.press(publishButton());

  expect(await rtl.screen.findByText('Story published')).toBeVisible();
  expect(approve).toHaveBeenCalledTimes(1);
  expect(approve).toHaveBeenCalledWith(draft, true);
  expect(liveConnection).toHaveBeenCalledWith(owner);
});

test('editor with the wrong identity cannot render controls or read drafts', async () => {
  await setup(FeedEditorScreen, {
    owner: 'another-synthetic-owner',
    onClose: jest.fn(),
  });
  expect(rtl.screen.queryByText('Review queue')).not.toBeOnTheScreen();
  expect(liveConnection).not.toHaveBeenCalled();
});

async function pullToRefresh(testID) {
  const [scroll] = rtl.screen.container.queryAll(
    (element) => element.props.refreshControl?.props.testID === testID,
  );
  await act(() => scroll.props.refreshControl.props.onRefresh());
}

test('pulling down in a published article shows the latest revision', async () => {
  const updated = { ...published, title: 'Updated published story' };
  const latest = jest
    .fn()
    .mockResolvedValueOnce([published])
    .mockResolvedValueOnce([updated])
    .mockRejectedValueOnce(new Error('Offline'));
  liveConnection.mockReturnValue({ latest });

  await setup(FeedScreen);
  await userEvent.setup().press(await rtl.screen.findByText(published.title));
  await pullToRefresh('feed-pull-to-refresh');
  expect(await rtl.screen.findByText(updated.title)).toBeVisible();

  await pullToRefresh('feed-pull-to-refresh');
  expect(
    await rtl.screen.findByText(
      'Couldn’t refresh this story. Pull down to try again.',
    ),
  ).toBeVisible();
  expect(rtl.screen.getByText(updated.title)).toBeVisible();
  expect(latest).toHaveBeenCalledTimes(3);
});

test('pulling down in the editor queue reloads drafts', async () => {
  const revised = { ...draft, title: 'Updated queue draft' };
  const drafts = jest
    .fn()
    .mockResolvedValueOnce([draft])
    .mockResolvedValueOnce([revised]);
  liveConnection.mockReturnValue({ drafts });

  await setup(FeedEditorScreen, { owner, onClose: jest.fn() });
  expect(await rtl.screen.findByText(draft.title)).toBeVisible();
  await pullToRefresh('editor-pull-to-refresh');
  expect(await rtl.screen.findByText(revised.title)).toBeVisible();
  expect(drafts).toHaveBeenCalledTimes(2);
});
