import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { addAccountDirectory } from '../data/addAccountDirectory';
import { isSyncPartner } from '../observability/syncStatusPayload';
import {
  DEMO_ACCOUNTS,
  DEMO_PARTNER_HEALTH,
  DEMO_REFERENCE_TODAY,
  FEED_ITEMS,
} from '../data/fixtures';
import {
  POPULAR_PROVIDERS,
  resolveProviderAccountTarget,
  unmatchedCatalogProvidersForSearch,
} from '../data/providers';
import {
  formatInrValue,
  formatSignedInrDelta,
  getPartnerInrRate,
  PARTNER_INR_VALUATIONS,
  summarizePortfolioInr,
} from '../data/valuations';
import {
  airIndiaDestination,
  airIndiaEntries,
  airIndiaIntegration,
  airIndiaPointsUrl,
  airIndiaRetryDelay,
  airIndiaTierStatusUrl,
} from '../loyalty-accounts/air-india';
import {
  applyAirIndiaSync,
  readAirIndiaEnrichment,
  readAirIndiaSummary,
} from '../loyalty-accounts/air-india/sync';
import {
  AIR_INDIA_SUMMARY_SCRIPT,
  buildAirIndiaPilotScript,
} from '../loyalty-accounts/air-india/summaryScript';
import {
  isAllowedOfficialPortalUrl,
  launchPartnerPortal,
} from '../loyalty-accounts/portalLauncher';
import {
  getPartnerIntegration,
  getProviderAutoSyncStatus,
  listPartnerTiers,
  resolveAutoSyncStatus,
  resolvePartnerTierBadge,
} from '../loyalty-accounts/registry';

test('Air India retries only initial connection drops and stops after the public homepage fallback', () => {
  assert.equal(airIndiaRetryDelay(-1005, 0, true), 1000);
  assert.equal(airIndiaRetryDelay(-1005, 1, true), 2500);
  assert.equal(airIndiaRetryDelay(-1005, 2, true), null);
  assert.equal(airIndiaRetryDelay(-1005, 0, false), null);
  assert.equal(airIndiaRetryDelay(-1200, 0, true), null);
  assert.equal(airIndiaEntries[2], 'https://www.airindia.com/in/en.html');
  for (const entry of airIndiaEntries)
    assert.equal(airIndiaDestination(entry), 'air-india');
});

test('Air India keeps sign-in on the official site', () => {
  assert.equal(
    airIndiaDestination('https://www.airindia.com/in/en/maharaja-club.html'),
    'air-india',
  );
  for (const url of [
    'https://accounts.google.com/o/oauth2/v2/auth',
    'https://appleid.apple.com/auth/authorize',
    'https://accounts.google.com.example.org/',
    'https://www.airindia.com@example.org/',
    'http://accounts.google.com/',
    'https://accounts.google.com:8080/',
    'about:blank',
    'invalid',
  ])
    assert.equal(airIndiaDestination(url), 'blocked');
});

test('Air India opens its collapsed mobile sign-in once, then pauses for verification', () => {
  const actions: string[] = [];
  const hidden: string[] = [];
  const sheet = {
    querySelectorAll: () =>
      [
        'Sign In With Google',
        'Sign In With Apple',
        'OR',
        'Send OTP',
        'Email / Mobile',
      ].map((textContent) => ({
        textContent,
        querySelector: () => null,
        style: {
          setProperty: (name: string, value: string) => {
            if (name === 'display' && value === 'none')
              hidden.push(textContent);
          },
        },
      })),
  };
  const stages: string[] = [];
  const window = {
    top: undefined as unknown,
    addEventListener() {},
    ReactNativeWebView: { postMessage: (event: string) => stages.push(event) },
  };
  window.top = window;
  let inspect = () => {};
  let phase = 'loading';
  const mobileLink = {
    getClientRects: () => [],
    getAttribute: (name: string) => (name === 'aria-label' ? 'Sign In' : null),
    click: () => actions.push('sign in'),
  };
  const account = { click: () => actions.push('my account') };
  runInNewContext(AIR_INDIA_SUMMARY_SCRIPT, {
    window,
    location: new URL('https://www.airindia.com/in/en/maharaja-club.html'),
    document: {
      body: { innerText: 'MAHARAJA CLUB' },
      querySelectorAll(selector: string) {
        if (phase === 'loading') return [];
        if (phase === 'login' && selector === '#loginModal') return [sheet];
        if (selector === 'a#signIn-mob') return [mobileLink];
        if (
          phase === 'signed in' &&
          selector === '#signOut-mob:not(.d-none) .myAccbtn'
        )
          return [account];
        if (phase === 'login' && selector.includes('#loginModal.show')) {
          return [{ getClientRects: () => [1], closest: () => null }];
        }
        return [];
      },
    },
    getComputedStyle: () => ({ visibility: 'visible' }),
    setInterval: (callback: () => void) => {
      inspect = callback;
      return 1;
    },
  });
  phase = 'landing';
  for (let i = 0; i < 6; i++) inspect();
  assert.deepEqual(actions, ['sign in']);
  phase = 'login';
  inspect();
  assert.deepEqual(hidden, []);
  phase = 'signed in';
  for (let i = 0; i < 7; i++) inspect();
  assert.deepEqual(actions, ['sign in']);
  assert.deepEqual(stages, ['air-india-verification']);
});

test('Air India uses the signed-in menu after a homepage redirect without reopening sign-in', () => {
  const messages: string[] = [];
  const window = {
    top: undefined as unknown,
    addEventListener() {},
    ReactNativeWebView: {
      postMessage: (event: string) => messages.push(event),
    },
  };
  window.top = window;
  const account = {
    closest: () => ({
      querySelectorAll: () =>
        [
          'Membership ID 123456789 test@example.invalid',
          '123456789',
          '1,234POINTS',
          '1,234POINTS',
          'RED',
        ].map((textContent) => ({ textContent })),
    }),
    click: () => assert.fail('should not leave the signed-in menu'),
  };
  runInNewContext(AIR_INDIA_SUMMARY_SCRIPT, {
    window,
    location: new URL('https://www.airindia.com/in/en.html'),
    document: {
      body: { innerText: 'Search flights' },
      querySelectorAll: (selector: string) =>
        selector.startsWith('#signOut-mob') ? [account] : [],
    },
    setInterval: () => 1,
    clearInterval() {},
  });
  assert.equal(messages.length, 1);
  assert.deepEqual(readAirIndiaSummary(messages[0] ?? ''), {
    memberId: '123456789',
    balance: 1234,
    tier: 'Red',
  });
});

test('Air India summary sends only the linked member, redeemable balance and optional tier', () => {
  const run = (text: string, authVisible = false) => {
    const messages: string[] = [];
    const window = {
      top: undefined as unknown,
      ReactNativeWebView: {
        postMessage: (message: string) => messages.push(message),
      },
      addEventListener() {},
    };
    window.top = window;
    const visibleInput = { getClientRects: () => [1], closest: () => null };
    runInNewContext(AIR_INDIA_SUMMARY_SCRIPT, {
      window,
      location: new URL('https://www.airindia.com/test-account-summary'),
      document: {
        body: { innerText: text },
        querySelectorAll: (selector: string) =>
          authVisible && selector.startsWith('input') ? [visibleInput] : [],
      },
      getComputedStyle: () => ({ visibility: 'visible' }),
      setInterval: () => 1,
      clearInterval() {},
    });
    assert.equal(
      messages[0],
      authVisible ? 'air-india-verification' : 'air-india-checking',
    );
    return messages.slice(1).map(readAirIndiaSummary);
  };
  const card = 'Account Summary\nTest Member\n123456789\nGOLD\nDownload Card';
  assert.deepEqual(run(`${card}\n0 Maharaja Points\n9,999 Tier Points`), [
    { memberId: '123456789', balance: 0, tier: 'Gold' },
  ]);
  assert.deepEqual(
    run('Account Summary\nMaharaja Club ID: 123456789\n5 Maharaja Points'),
    [{ memberId: '123456789', balance: 5, tier: undefined }],
  );
  assert.deepEqual(run(`${card}\n1,234 Tier Points`), []);
  assert.deepEqual(run(`${card}\n2 Maharaja Points\n3 Maharaja Points`), []);
  assert.deepEqual(run(`${card}\n5 Maharaja Points`, true), []);
});

test('removing a synced account preserves other balances and allows a fresh connection', () => {
  const manual = applySaveManualAccount(
    createDefaultUserWalletState('test-owner'),
    {
      programName: 'Singapore KrisFlyer',
      balance: 120,
      unit: 'miles',
      expiryDate: null,
    },
  );
  const key = 'b'.repeat(64);
  const synced = applyAirIndiaSync(manual.nextState, key, { balance: 250 });
  assert.ok(synced);
  const removed = {
    ...synced.state,
    personalAccounts: deletePersonalAccount(
      synced.state.personalAccounts,
      synced.account.id,
    ),
  };
  const restored = sanitizeUserWalletState(
    JSON.parse(JSON.stringify(removed)),
    'test-owner',
  ).state;
  assert.deepEqual(
    restored.personalAccounts.map((a) => [a.id, a.balance]),
    [[manual.saved.id, 120]],
  );
  assert.equal(
    applyAirIndiaSync(restored, key, { balance: 300 }, synced.account.id),
    null,
  );
  const linked = applyAirIndiaSync(restored, key, { balance: 350 });
  assert.equal(linked?.state.personalAccounts.length, 2);
  assert.equal(linked?.account.balance, 350);
});

test('Air India refresh preserves tier and rejects a different member without mutating the balance', () => {
  const original = createDefaultUserWalletState('test-owner');
  const key = 'a'.repeat(64);
  const first = applyAirIndiaSync(original, key, {
    balance: 125,
    tier: 'Silver',
  });
  assert.ok(first);
  const second = applyAirIndiaSync(
    first.state,
    key,
    { balance: 0 },
    first.account.id,
  );
  assert.ok(second);
  assert.equal(second.state.personalAccounts.length, 1);
  assert.equal(second.account.balance, 0);
  assert.equal(second.account.membershipTier, 'Silver');
  assert.equal(
    applyAirIndiaSync(
      first.state,
      'b'.repeat(64),
      { balance: 5 },
      first.account.id,
    ),
    null,
  );
  assert.equal(first.account.balance, 125);
  assert.equal(
    sanitizeUserWalletState(second.state, 'test-owner').state.personalAccounts
      .length,
    1,
  );
});

test('Air India points page reads #points-cards .pointsExpiry without changing total or inventing a day', () => {
  assert.equal(
    airIndiaPointsUrl,
    'https://www.airindia.com/in/en/maharaja-club/points.html',
  );
  assert.equal(
    airIndiaTierStatusUrl,
    'https://www.airindia.com/in/en/maharaja-club/tier-status.html',
  );
  assert.equal(airIndiaDestination(airIndiaPointsUrl), 'air-india');
  assert.equal(airIndiaDestination(airIndiaTierStatusUrl), 'air-india');

  const makePointsDom = (options: {
    amountText: string;
    dateText: string;
    headerText?: string;
    authVisible?: boolean;
    hiddenCard?: boolean;
    extraCards?: number;
  }) => {
    const expiryCard = {
      tagName: 'DIV',
      style: options.hiddenCard ? { display: 'none' } : {},
      getClientRects: () => (options.hiddenCard ? [] : [1]),
      closest: (sel: string) =>
        options.hiddenCard && sel.includes('[hidden]') ? {} : null,
      querySelector: (sel: string) => {
        if (sel === 'span.expiry' || sel === '.expiry') {
          return { textContent: options.headerText ?? 'Points Expiry' };
        }
        if (sel === '.pointsExpiry-inner') {
          return {
            children: [
              {
                tagName: 'DIV',
                textContent: options.amountText,
                getClientRects: () => [1],
              },
              {
                tagName: 'DIV',
                textContent: options.dateText,
                getClientRects: () => [1],
              },
            ],
          };
        }
        return null;
      },
    };
    const cards = Array.from(
      { length: options.extraCards ?? 1 },
      () => expiryCard,
    );
    const messages: string[] = [];
    const window = {
      top: undefined as unknown,
      addEventListener() {},
      ReactNativeWebView: { postMessage: (msg: string) => messages.push(msg) },
    };
    window.top = window;
    const visibleInput = { getClientRects: () => [1], closest: () => null };
    runInNewContext(buildAirIndiaPilotScript('points'), {
      window,
      location: new URL(airIndiaPointsUrl),
      document: {
        body: {
          innerText: [
            'Maharaja Club',
            '42,850 POINTS',
            '9,999 Tier Points',
            options.headerText ?? 'Points Expiry',
            options.amountText,
            options.dateText,
          ].join('\n'),
        },
        querySelectorAll: (selector: string) => {
          if (options.authVisible && selector.startsWith('input'))
            return [visibleInput];
          if (
            selector === '#points-cards .pointsExpiry' ||
            selector === '#points-cards, .pointsExpiry'
          ) {
            return cards;
          }
          if (selector === '#signOut-mob:not(.d-none) .myAccbtn') {
            return [
              {
                closest: () => ({
                  querySelectorAll: () =>
                    ['Membership ID 123456789'].map((textContent) => ({
                      textContent,
                    })),
                }),
              },
            ];
          }
          return [];
        },
      },
      getComputedStyle: (el: { style?: { display?: string } }) => ({
        display: el?.style?.display ?? 'block',
        visibility: 'visible',
      }),
      setInterval: () => 1,
      clearInterval() {},
    });
    return messages;
  };

  const okMsgs = makePointsDom({
    amountText: '4,500 POINTS',
    dateText: 'In Nov 2028',
  });
  assert.equal(okMsgs[0], 'air-india-checking');
  assert.deepEqual(readAirIndiaEnrichment(okMsgs[1] ?? ''), {
    page: 'points',
    memberId: '123456789',
    pointsExpiry: { amount: 4500, month: 11, year: 2028 },
    done: true,
  });

  // Missing month/year finishes cleanly with pointsExpiry omitted; auth-gated pages never read points
  const noDateMsgs = makePointsDom({
    amountText: '0 POINTS',
    dateText: 'No points expiring',
  });
  assert.equal(noDateMsgs[0], 'air-india-checking');
  assert.deepEqual(readAirIndiaEnrichment(noDateMsgs[1] ?? ''), {
    page: 'points',
    memberId: '123456789',
    done: true,
  });

  const authMsgs = makePointsDom({
    amountText: '4,500 POINTS',
    dateText: 'In Nov 2028',
    authVisible: true,
  });
  assert.deepEqual(authMsgs, ['air-india-verification']);

  const hiddenMsgs = makePointsDom({
    amountText: '4,500 POINTS',
    dateText: 'In Nov 2028',
    hiddenCard: true,
  });
  assert.deepEqual(hiddenMsgs, ['air-india-checking']);

  // Empty #points-cards .pointsExpiry shell waits across ticks until async data populates
  let asyncAmount = '';
  let asyncDate = '';
  let asyncInspect = () => {};
  const asyncMessages: string[] = [];
  const asyncWindow = {
    top: undefined as unknown,
    addEventListener() {},
    ReactNativeWebView: {
      postMessage: (msg: string) => asyncMessages.push(msg),
    },
  };
  asyncWindow.top = asyncWindow;
  runInNewContext(buildAirIndiaPilotScript('points'), {
    window: asyncWindow,
    location: new URL(airIndiaPointsUrl),
    document: {
      body: { innerText: 'Points Expiry' },
      querySelectorAll: (selector: string) => {
        if (selector === '#points-cards .pointsExpiry') {
          return [
            {
              tagName: 'DIV',
              getClientRects: () => [1],
              querySelector: (sel: string) => {
                if (sel === 'span.expiry' || sel === '.expiry')
                  return { textContent: 'Points Expiry' };
                if (sel === '.pointsExpiry-inner') {
                  return {
                    children: [
                      {
                        tagName: 'DIV',
                        textContent: asyncAmount,
                        getClientRects: () => [1],
                      },
                      {
                        tagName: 'DIV',
                        textContent: asyncDate,
                        getClientRects: () => [1],
                      },
                    ],
                  };
                }
                return null;
              },
            },
          ];
        }
        return [];
      },
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    setInterval: (cb: () => void) => {
      asyncInspect = cb;
      return 1;
    },
    clearInterval() {},
  });
  for (let i = 0; i < 8; i += 1) asyncInspect();
  assert.deepEqual(asyncMessages, ['air-india-checking']);
  asyncAmount = '6,200 POINTS';
  asyncDate = 'In Dec 2028';
  asyncInspect();
  assert.deepEqual(readAirIndiaEnrichment(asyncMessages[1] ?? ''), {
    page: 'points',
    pointsExpiry: { amount: 6200, month: 12, year: 2028 },
    done: true,
  });
});

test('Air India tier extraction reads explicit tier on Account Summary and Tier Status without inferring from upgrade targets', () => {
  const runSummary = (text: string) => {
    const messages: string[] = [];
    const window = {
      top: undefined as unknown,
      addEventListener() {},
      ReactNativeWebView: { postMessage: (msg: string) => messages.push(msg) },
    };
    window.top = window;
    runInNewContext(AIR_INDIA_SUMMARY_SCRIPT, {
      window,
      location: new URL(
        'https://www.airindia.com/in/en/maharaja-club/account-summary.html',
      ),
      document: {
        body: { innerText: text },
        querySelectorAll: () => [],
      },
      getComputedStyle: () => ({ visibility: 'visible' }),
      setInterval: () => 1,
      clearInterval() {},
    });
    return messages.slice(1).map(readAirIndiaSummary);
  };

  assert.deepEqual(
    runSummary(
      [
        'Account Summary',
        'Maharaja Club ID: 123456789',
        '42,850 Maharaja Points',
        'Current Tier',
        'Silver',
        'Next Tier',
        'Gold',
        '15,000 Tier Points needed to upgrade to Gold',
      ].join('\n'),
    ),
    [{ memberId: '123456789', balance: 42850, tier: 'Silver' }],
  );

  // Upgrade target alone must never be inferred as current tier
  assert.deepEqual(
    runSummary(
      [
        'Account Summary',
        'Maharaja Club ID: 123456789',
        '42,850 Maharaja Points',
        'Upgrade to Gold',
        '15,000 Tier Points needed to reach Platinum',
      ].join('\n'),
    ),
    [{ memberId: '123456789', balance: 42850, tier: undefined }],
  );

  // Tier Status page in tier phase extracts explicit tier and ignores upgrade targets
  const tierMessages: string[] = [];
  const tierWindow = {
    top: undefined as unknown,
    addEventListener() {},
    ReactNativeWebView: {
      postMessage: (msg: string) => tierMessages.push(msg),
    },
  };
  tierWindow.top = tierWindow;
  runInNewContext(buildAirIndiaPilotScript('tier'), {
    window: tierWindow,
    location: new URL(
      'https://www.airindia.com/in/en/maharaja-club/tier-status.html',
    ),
    document: {
      body: {
        innerText: [
          'Tier Status',
          'Maharaja Club ID: 123456789',
          'You are currently a Platinum member',
          'Compare Red Silver Gold Platinum benefits',
        ].join('\n'),
      },
      querySelectorAll: () => [],
    },
    getComputedStyle: () => ({ visibility: 'visible' }),
    setInterval: () => 1,
    clearInterval() {},
  });
  assert.deepEqual(readAirIndiaEnrichment(tierMessages[1] ?? ''), {
    page: 'tier',
    memberId: '123456789',
    tier: 'Platinum',
    done: true,
  });
});

test('Air India sync preserves pointsExpiry and tier on incomplete refresh and formats balances', () => {
  const original = createDefaultUserWalletState('test-owner');
  const key = 'c'.repeat(64);
  const first = applyAirIndiaSync(
    original,
    key,
    {
      balance: 42850,
      tier: 'Silver',
      pointsExpiry: { amount: 4500, month: 11, year: 2028 },
    },
    undefined,
    '2026-12-17T10:00:00Z',
  );
  assert.ok(first);
  assert.equal(first.account.balance, 42850);
  assert.equal(first.account.expiryDate, null);
  assert.equal(first.account.expiryConfirmed, false);
  assert.deepEqual(first.account.pointsExpiry, {
    amount: 4500,
    month: 11,
    year: 2028,
  });
  assert.deepEqual(first.account.historyEntries, [
    { balance: 42850, date: '2026-12-17', syncedAt: '2026-12-17T10:00:00Z' },
  ]);
  assert.equal(formatMonthYearExpiry(11, 2028), 'In Nov 2028');
  assert.equal(daysUntilMonthYearExpiry(11, 2028, '2026-12-19'), 683);
  assert.equal(daysUntilMonthYearExpiry(11, 2028, '2028-11-15'), 0);
  assert.equal(formatBalance(4500), '4,500');

  // Incomplete refresh (only new balance) preserves prior tier and pointsExpiry
  const refresh = applyAirIndiaSync(
    first.state,
    key,
    { balance: 43100 },
    first.account.id,
    '2026-12-18T10:00:00Z',
  );
  assert.ok(refresh);
  assert.equal(refresh.account.balance, 43100);
  assert.equal(refresh.account.membershipTier, 'Silver');
  assert.deepEqual(refresh.account.pointsExpiry, {
    amount: 4500,
    month: 11,
    year: 2028,
  });
  assert.deepEqual(refresh.account.history, [42850, 43100]);
  assert.deepEqual(refresh.account.historyEntries, [
    { balance: 42850, date: '2026-12-17', syncedAt: '2026-12-17T10:00:00Z' },
    { balance: 43100, date: '2026-12-18', syncedAt: '2026-12-18T10:00:00Z' },
  ]);

  const sameBalanceRefresh = applyAirIndiaSync(
    refresh.state,
    key,
    { balance: 43100 },
    first.account.id,
    '2026-12-19T10:00:00Z',
  );
  assert.ok(sameBalanceRefresh);
  assert.deepEqual(sameBalanceRefresh.account.history, [42850, 43100, 43100]);
  assert.deepEqual(sameBalanceRefresh.account.historyEntries, [
    { balance: 42850, date: '2026-12-17', syncedAt: '2026-12-17T10:00:00Z' },
    { balance: 43100, date: '2026-12-18', syncedAt: '2026-12-18T10:00:00Z' },
    { balance: 43100, date: '2026-12-19', syncedAt: '2026-12-19T10:00:00Z' },
  ]);

  // Different member key is rejected without mutating saved fields
  assert.equal(
    applyAirIndiaSync(
      refresh.state,
      'd'.repeat(64),
      { balance: 99, tier: 'Gold' },
      first.account.id,
    ),
    null,
  );

  // Sanitization strips invalid month/year while preserving valid pointsExpiry
  const tampered = JSON.parse(JSON.stringify(refresh.state));
  tampered.personalAccounts[0].pointsExpiry = {
    amount: 4500,
    month: 13,
    year: 2028,
  };
  const sanitizedInvalid = sanitizeUserWalletState(
    tampered,
    'test-owner',
  ).state;
  assert.equal(sanitizedInvalid.personalAccounts[0]?.pointsExpiry, undefined);
  assert.equal(sanitizedInvalid.personalAccounts[0]?.expiryDate, null);

  const validPersisted = sanitizeUserWalletState(
    JSON.parse(JSON.stringify(refresh.state)),
    'test-owner',
  ).state;
  assert.deepEqual(validPersisted.personalAccounts[0]?.pointsExpiry, {
    amount: 4500,
    month: 11,
    year: 2028,
  });
  assert.deepEqual(validPersisted.personalAccounts[0]?.historyEntries, [
    { balance: 42850, date: '2026-12-17', syncedAt: '2026-12-17T10:00:00Z' },
    { balance: 43100, date: '2026-12-18', syncedAt: '2026-12-18T10:00:00Z' },
  ]);
});
import {
  applySaveManualAccount,
  createDefaultUserWalletState,
  createScopedPersistenceQueue,
  deletePersonalAccount,
  getUserWalletStorageKey,
  type KeyValueStore,
  LEGACY_UNOWNED_STORAGE_KEY,
  loadUserWalletStateWithStore,
  sanitizeUserWalletState,
  saveUserWalletStateWithStore,
  ScopedWalletSessionCoordinator,
  upsertPersonalAccount,
} from '../data/walletStore';
import {
  buildMonthGrid,
  daysBetweenCalendarDates,
  daysUntilMonthYearExpiry,
  formatDisplayDate,
  formatMonthYear,
  formatMonthYearExpiry,
  formatRelativeSyncTime,
  getMonthYearChip,
  parseCalendarDate,
} from '../utils/dates';
import {
  extractExpiries,
  formatBalance,
  formatHistoryChange,
  formatPersonalGreeting,
  formatWalletAccountStatus,
  getWalletSyncStatus,
  getNextUpcomingExpiry,
  getUpcomingExpiries,
  inferProviderAndCategory,
  summarizeByUnit,
  undatedPartnerExpiryLabel,
  partnerExpiryWindow,
  validateManualEntry,
} from '../utils/format';
import {
  resolveProfileAvatarDisplay,
  sanitizeHttpsAvatarUrl,
} from '../utils/profileAvatar';

test('parseCalendarDate parses ISO and DD/MM/YYYY and rejects invalid calendar dates', () => {
  assert.deepEqual(parseCalendarDate('2026-12-31'), {
    year: 2026,
    month: 12,
    day: 31,
  });
  assert.deepEqual(parseCalendarDate('31/12/2026'), {
    year: 2026,
    month: 12,
    day: 31,
  });
  assert.deepEqual(parseCalendarDate('2024-02-29'), {
    year: 2024,
    month: 2,
    day: 29,
  });
  assert.equal(parseCalendarDate('2026-02-29'), null); // 2026 is not a leap year
  assert.equal(parseCalendarDate('2026-02-30'), null);
  assert.equal(parseCalendarDate('invalid'), null);
  assert.equal(formatDisplayDate('2026-12-31'), '31 Dec 2026');
  assert.equal(daysBetweenCalendarDates('2026-12-17', '2026-12-31'), 14);
});

test('buildMonthGrid builds Monday-first calendar for December 2026', () => {
  const cells = buildMonthGrid(2026, 12);
  assert.equal(cells.length, 35);
  assert.equal(cells[0]?.day, null);
  assert.equal(cells[1]?.day, 1);
  assert.equal(cells[1]?.isoDate, '2026-12-01');
  assert.equal(cells[31]?.day, 31);
  assert.equal(cells[31]?.isoDate, '2026-12-31');
});

test('validateManualEntry enforces required program, integer balance, and optional calendar expiry', () => {
  const valid = validateManualEntry({
    programName: '  Singapore KrisFlyer  ',
    balanceText: '12,500',
    unit: 'miles',
    expiryText: '31/12/2026',
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.data, {
    programName: 'Singapore KrisFlyer',
    balance: 12500,
    unit: 'miles',
    expiryDate: '2026-12-31',
  });

  const withoutExpiry = validateManualEntry({
    programName: 'Custom Airline',
    balanceText: '0',
    unit: 'points',
    expiryText: '',
  });
  assert.equal(withoutExpiry.ok, true);
  assert.equal(withoutExpiry.data?.expiryDate, null);

  const invalid = validateManualEntry({
    programName: '',
    balanceText: '-10',
    unit: 'miles',
    expiryText: '2026-02-30',
  });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.programName);
  assert.ok(invalid.errors.balance);
  assert.ok(invalid.errors.expiry);
});

test('user-scoped persistence isolates wallets by user.id and leaves legacy unowned data untouched', async () => {
  const mem = new Map<string, string>();
  const legacyPayload = JSON.stringify({
    version: 1,
    hasCompletedOnboarding: true,
    walletMode: 'personal',
    personalAccounts: [
      {
        id: 'legacy-1',
        programName: 'Legacy Air India',
        providerId: 'air-india',
        category: 'airline',
        balance: 9999,
        unit: 'miles',
        expiryDate: null,
        expiryConfirmed: false,
        source: 'manual',
        syncStatus: 'manual',
        statusText: 'Manual · Saved locally',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  });
  mem.set(LEGACY_UNOWNED_STORAGE_KEY, legacyPayload);

  const store: KeyValueStore = {
    async getItem(key) {
      return mem.get(key) ?? null;
    },
    async setItem(key, value) {
      mem.set(key, value);
    },
  };

  // User A does not inherit legacy unowned device data
  const initialA = await loadUserWalletStateWithStore('user-alpha', store);
  assert.equal(initialA.ok, true);
  assert.equal(initialA.state.ownerUserId, 'user-alpha');
  assert.equal(initialA.state.personalAccounts.length, 0);
  assert.equal(mem.get(LEGACY_UNOWNED_STORAGE_KEY), legacyPayload);

  // Add and edit in place for User A
  const first = applySaveManualAccount(initialA.state, {
    programName: 'Singapore KrisFlyer',
    balance: 12500,
    unit: 'miles',
    expiryDate: '2026-12-31',
  });
  assert.equal(first.nextState.personalAccounts.length, 1);
  const savedId = first.saved.id;

  const edited = applySaveManualAccount(first.nextState, {
    id: savedId,
    programName: 'Singapore KrisFlyer',
    balance: 18900,
    unit: 'miles',
    expiryDate: '2027-03-31',
  });
  assert.equal(edited.nextState.personalAccounts.length, 1);
  assert.equal(edited.saved.id, savedId);
  assert.equal(edited.saved.balance, 18900);
  assert.deepEqual(edited.saved.history, [12500, 18900]);

  const expiryOnlyEdit = applySaveManualAccount(edited.nextState, {
    id: savedId,
    programName: 'Singapore KrisFlyer',
    balance: 18900,
    unit: 'miles',
    expiryDate: '2027-06-30',
  });
  assert.deepEqual(expiryOnlyEdit.saved.history, [12500, 18900]);

  const saveA = await saveUserWalletStateWithStore(
    'user-alpha',
    {
      ...edited.nextState,
      settings: { ...edited.nextState.settings, theme: 'dark' },
    },
    store,
  );
  assert.equal(saveA.ok, true);

  // User B has a separate isolated storage key and sees 0 accounts
  const initialB = await loadUserWalletStateWithStore('user-beta', store);
  assert.equal(initialB.ok, true);
  assert.equal(initialB.state.ownerUserId, 'user-beta');
  assert.equal(initialB.state.personalAccounts.length, 0);

  const reloadedA = await loadUserWalletStateWithStore('user-alpha', store);
  assert.equal(reloadedA.ok, true);
  assert.equal(reloadedA.state.settings.theme, 'dark');
  assert.equal(reloadedA.state.personalAccounts.length, 1);
  assert.equal(reloadedA.state.personalAccounts[0]?.balance, 18900);

  // Mismatched owner writes fail closed
  const crossWrite = await saveUserWalletStateWithStore(
    'user-beta',
    reloadedA.state,
    store,
  );
  assert.equal(crossWrite.ok, false);

  // Legacy data remains untouched throughout
  assert.equal(mem.get(LEGACY_UNOWNED_STORAGE_KEY), legacyPayload);

  // Delete removes cleanly
  const afterDelete = deletePersonalAccount(
    reloadedA.state.personalAccounts,
    savedId,
  );
  assert.equal(afterDelete.length, 0);
});

test('ScopedWalletSessionCoordinator prevents stale hydrations, flashes, and cross-account writes', async () => {
  const mem = new Map<string, string>();
  const alphaState = applySaveManualAccount(
    createDefaultUserWalletState('user-alpha'),
    {
      programName: 'Air India Maharaja Club',
      balance: 41000,
      unit: 'points',
      expiryDate: null,
    },
  ).nextState;
  const betaState = applySaveManualAccount(
    createDefaultUserWalletState('user-beta'),
    {
      programName: 'Marriott Bonvoy',
      balance: 82000,
      unit: 'points',
      expiryDate: null,
    },
  ).nextState;

  mem.set(getUserWalletStorageKey('user-alpha'), JSON.stringify(alphaState));
  mem.set(getUserWalletStorageKey('user-beta'), JSON.stringify(betaState));

  let resolveAlphaRead: (v: string | null) => void = () => {
    throw new Error('Expected alpha read to start');
  };
  let alphaReadStarted = false;
  const store: KeyValueStore = {
    async getItem(key) {
      if (key === getUserWalletStorageKey('user-alpha')) {
        return new Promise<string | null>((resolve) => {
          alphaReadStarted = true;
          resolveAlphaRead = resolve;
        });
      }
      return mem.get(key) ?? null;
    },
    async setItem(key, value) {
      mem.set(key, value);
    },
  };

  const coordinator = new ScopedWalletSessionCoordinator(store);

  // Start hydrating User A (slow)
  coordinator.setAuthenticatedUser('user-alpha');
  const alphaHydration = coordinator.hydrateActiveUser();

  // Cannot commit before hydration finishes
  const preHydrationCommit = coordinator.commitForActiveUser(
    'user-alpha',
    (prev) => prev,
  );
  assert.equal(preHydrationCommit.ok, false);

  // Switch to User B before User A resolves
  const switched = coordinator.setAuthenticatedUser('user-beta');
  assert.equal(switched.changed, true);
  assert.equal(switched.snapshot.state?.personalAccounts.length, 0);
  assert.equal(switched.snapshot.hydratedUserId, null);

  const betaResult = await coordinator.hydrateActiveUser();
  assert.equal(betaResult.ok, true);
  assert.equal(betaResult.stale, false);
  assert.equal(
    betaResult.snapshot.state?.personalAccounts[0]?.programName,
    'Marriott Bonvoy',
  );

  // Now resolve User A's stale read late; it must be ignored
  assert.equal(alphaReadStarted, true);
  resolveAlphaRead(mem.get(getUserWalletStorageKey('user-alpha')) ?? null);
  const alphaResult = await alphaHydration;
  assert.equal(alphaResult.stale, true);

  // Active snapshot must still belong exclusively to User B
  const snap = coordinator.getSnapshot();
  assert.equal(snap.activeUserId, 'user-beta');
  assert.equal(snap.hydratedUserId, 'user-beta');
  assert.equal(snap.state?.personalAccounts.length, 1);
  assert.equal(snap.state?.personalAccounts[0]?.programName, 'Marriott Bonvoy');

  // Sign out fails closed synchronously and refuses further commits
  const signedOut = coordinator.setAuthenticatedUser(null);
  assert.equal(signedOut.snapshot.activeUserId, null);
  assert.equal(signedOut.snapshot.state, null);
  const afterSignOutCommit = coordinator.commitForActiveUser(
    'user-beta',
    (prev) => prev,
  );
  assert.equal(afterSignOutCommit.ok, false);
});

test('scoped persistence handles read errors, corrupted JSON, write errors, and serialized queue ordering safely', async () => {
  const failingReadStore: KeyValueStore = {
    async getItem() {
      throw new Error('Disk read failure');
    },
    async setItem() {},
  };
  const failedRead = await loadUserWalletStateWithStore(
    'user-1',
    failingReadStore,
  );
  assert.equal(failedRead.ok, false);
  assert.equal(failedRead.error, 'Disk read failure');
  assert.equal(failedRead.state.personalAccounts.length, 0);

  const corruptJsonStore: KeyValueStore = {
    async getItem() {
      return '{{{not-json';
    },
    async setItem() {},
  };
  const corruptRead = await loadUserWalletStateWithStore(
    'user-1',
    corruptJsonStore,
  );
  assert.equal(corruptRead.ok, false);
  assert.equal(corruptRead.state.personalAccounts.length, 0);

  let shouldFail = true;
  let persistedRaw = '';
  const errors: Array<string | null> = [];
  const flakyStore: KeyValueStore = {
    async getItem() {
      return persistedRaw || null;
    },
    async setItem(_key, value) {
      if (shouldFail) {
        throw new Error('QuotaExceededError');
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
      persistedRaw = value;
    },
  };

  const queue = createScopedPersistenceQueue(flakyStore, (err) =>
    errors.push(err),
  );
  const baseState = createDefaultUserWalletState('user-1');
  const state1 = applySaveManualAccount(baseState, {
    programName: 'Custom Hotel Club',
    balance: 1000,
    unit: 'points',
    expiryDate: null,
  }).nextState;
  const firstWrite = await queue.enqueue('user-1', state1);
  assert.equal(firstWrite.ok, false);
  assert.equal(firstWrite.error, 'QuotaExceededError');

  shouldFail = false;
  const state2 = applySaveManualAccount(state1, {
    programName: 'Air India Maharaja Club',
    balance: 2500,
    unit: 'points',
    expiryDate: '2027-01-15',
  }).nextState;
  const [res2, res3] = await Promise.all([
    queue.enqueue('user-1', state1),
    queue.enqueue('user-1', state2),
  ]);
  assert.equal(res2.ok, true);
  assert.equal(res3.ok, true);
  assert.deepEqual(errors, ['QuotaExceededError', null, null]);

  const reloaded = await loadUserWalletStateWithStore('user-1', flakyStore);
  assert.equal(reloaded.ok, true);
  assert.equal(reloaded.state.personalAccounts.length, 2);
});

test('Air India integration adapter, registry, portal launcher, and multi-account resolution enforce security gates', async () => {
  const airIndia = POPULAR_PROVIDERS.find((p) => p.id === 'air-india');
  assert.ok(airIndia);
  assert.equal(airIndia?.defaultUnit, 'points');
  assert.equal('automaticSyncAvailable' in (airIndia ?? {}), false);

  const airIndiaAdapter = getPartnerIntegration('air-india');
  assert.deepEqual(airIndiaAdapter, airIndiaIntegration);
  assert.equal(
    airIndiaAdapter?.loginEntry.officialUrl,
    'https://www.airindia.com/in/en/maharaja-club.html',
  );
  assert.equal(airIndiaAdapter?.loginEntry.officialHost, 'www.airindia.com');
  assert.equal(airIndiaAdapter?.automaticSyncAvailable, true);
  assert.equal(
    airIndiaAdapter?.loginEntry.accountInstructions,
    'This version can open Air India’s website to view Maharaja Points, but cannot yet read them into LibreMiles automatically.',
  );
  for (const catalogEntry of POPULAR_PROVIDERS) {
    if (
      catalogEntry.id === 'air-india' ||
      catalogEntry.id === 'indigo' ||
      catalogEntry.id === 'accor' ||
      catalogEntry.id === 'marriott' ||
      catalogEntry.id === 'singapore-airlines' ||
      catalogEntry.id === 'qatar-airways' ||
      catalogEntry.id === 'virgin-atlantic' ||
      catalogEntry.id === 'emirates' ||
      catalogEntry.id === 'british-airways'
    ) {
      assert.ok(getPartnerIntegration(catalogEntry.id));
    } else {
      assert.equal(getPartnerIntegration(catalogEntry.id), undefined);
    }
  }
  assert.equal(getPartnerIntegration('custom'), undefined);

  assert.equal(
    isAllowedOfficialPortalUrl(
      airIndiaIntegration.loginEntry.officialUrl,
      'www.airindia.com',
    ),
    true,
  );
  assert.equal(
    isAllowedOfficialPortalUrl(
      'http://www.airindia.com/in/en/maharaja-club.html',
      'www.airindia.com',
    ),
    false,
  );
  assert.equal(
    isAllowedOfficialPortalUrl(
      'https://www.airindia.com.evil.example/maharaja',
      'www.airindia.com',
    ),
    false,
  );

  let openedUrl: string | null = null;
  const mockOpenBrowser = async (url: string) => {
    openedUrl = url;
    return { type: 'cancel' };
  };

  // Guest and signed-out sessions cannot run provider actions
  const guestAttempt = await launchPartnerPortal({
    providerId: 'air-india',
    sessionKind: 'guest',
    openExternalBrowser: mockOpenBrowser,
  });
  assert.equal(guestAttempt.ok, false);
  assert.equal(guestAttempt.status, 'blocked');
  assert.equal(openedUrl, null);

  const signedOutAttempt = await launchPartnerPortal({
    providerId: 'air-india',
    sessionKind: 'signed_out',
    openExternalBrowser: mockOpenBrowser,
  });
  assert.equal(signedOutAttempt.ok, false);
  assert.equal(openedUrl, null);

  // Catalog-only providers without partner adapters stay manual
  const catalogAttempt = await launchPartnerPortal({
    providerId: 'flying-blue',
    sessionKind: 'authenticated',
    openExternalBrowser: mockOpenBrowser,
  });
  assert.equal(catalogAttempt.ok, false);
  assert.equal(catalogAttempt.status, 'unavailable');
  assert.equal(openedUrl, null);

  // Authenticated Air India launch opens official Maharaja Club and only confirms balance unchanged on return
  const okAttempt = await launchPartnerPortal({
    providerId: 'air-india',
    sessionKind: 'authenticated',
    openExternalBrowser: mockOpenBrowser,
  });
  assert.equal(okAttempt.ok, true);
  assert.equal(okAttempt.status, 'returned_from_browser');
  assert.equal(openedUrl, 'https://www.airindia.com/in/en/maharaja-club.html');
  assert.match(okAttempt.message, /unchanged/i);
  assert.doesNotMatch(okAttempt.message, /unavailable/i);

  // Target resolution: 0 -> none, 1 -> single, 2+ -> multiple (no silent pick)
  assert.equal(resolveProviderAccountTarget([], 'air-india').status, 'none');

  const one = upsertPersonalAccount([], {
    programName: 'Air India Maharaja Club',
    providerId: 'air-india',
    category: 'airline',
    balance: 15000,
    unit: 'miles', // preserved on existing entries
    expiryDate: null,
  });
  const singleTarget = resolveProviderAccountTarget(one.accounts, 'air-india');
  assert.equal(singleTarget.status, 'single');
  if (singleTarget.status === 'single') {
    assert.equal(singleTarget.account.unit, 'miles');
  }

  const two = upsertPersonalAccount(one.accounts, {
    programName: 'Air India Family',
    providerId: 'air-india',
    category: 'airline',
    balance: 8000,
    unit: 'points',
    expiryDate: null,
  });
  const multiTarget = resolveProviderAccountTarget(two.accounts, 'air-india');
  assert.equal(multiTarget.status, 'multiple');
  if (multiTarget.status === 'multiple') {
    assert.equal(multiTarget.accounts.length, 2);
  }
});

test('auto-sync status mapping resolves true, false, and absent capability without fake providers', () => {
  const absentStatus = resolveAutoSyncStatus(undefined);
  assert.deepEqual(absentStatus, {
    supported: false,
    label: 'Auto-sync coming soon',
  });

  const falseStatus = resolveAutoSyncStatus({
    ...airIndiaIntegration,
    automaticSyncAvailable: false,
  });
  assert.deepEqual(falseStatus, {
    supported: false,
    label: 'Auto-sync coming soon',
  });

  const trueStatus = resolveAutoSyncStatus(airIndiaIntegration);
  assert.deepEqual(trueStatus, {
    supported: true,
    label: 'Sync supported',
  });

  assert.deepEqual(getProviderAutoSyncStatus('air-india'), {
    supported: true,
    label: 'Sync supported',
  });
  assert.deepEqual(getProviderAutoSyncStatus('indigo'), {
    supported: true,
    label: 'Sync supported',
  });
  assert.equal('pickerSubtitle' in airIndiaIntegration.loginEntry, false);
});

test('extractExpiries and summarizeByUnit keep units separate and sort dates chronologically', () => {
  const { accounts } = upsertPersonalAccount([], {
    programName: 'Custom Hotel Club',
    providerId: 'custom',
    category: 'other',
    balance: 50000,
    unit: 'points',
    expiryDate: null,
  });
  const second = upsertPersonalAccount(accounts, {
    programName: 'Air India Maharaja Club',
    providerId: 'air-india',
    category: 'airline',
    balance: 20000,
    unit: 'points',
    expiryDate: '2027-02-15',
  });
  const third = upsertPersonalAccount(second.accounts, {
    programName: 'Singapore KrisFlyer',
    providerId: 'singapore-airlines',
    category: 'airline',
    balance: 10000,
    unit: 'miles',
    expiryDate: '2026-12-31',
  });

  const summaries = summarizeByUnit(third.accounts);
  assert.equal(summaries.length, 2);
  const milesSummary = summaries.find((s) => s.unit === 'miles');
  const pointsSummary = summaries.find((s) => s.unit === 'points');
  assert.equal(milesSummary?.total, 10000);
  assert.equal(pointsSummary?.total, 70000);

  const expiries = extractExpiries(third.accounts, '2026-12-17');
  assert.equal(expiries.length, 2);
  assert.equal(expiries[0]?.date, '2026-12-31');
  assert.equal(expiries[1]?.date, '2027-02-15');

  const next = getNextUpcomingExpiry(third.accounts, '2026-12-17');
  assert.equal(next?.programName, 'Singapore KrisFlyer');
  assert.equal(next?.daysLeft, 14);
});

test('getNextUpcomingExpiry handles synced Air India month/year alongside exact-day expiries without inventing a day', () => {
  const key = 'e'.repeat(64);
  const syncedOnly = applyAirIndiaSync(
    createDefaultUserWalletState('test-owner'),
    key,
    {
      balance: 42850,
      tier: 'Silver',
      pointsExpiry: { amount: 4500, month: 11, year: 2028 },
    },
  );
  assert.ok(syncedOnly);

  // Expiries calendar keeps exact-day items only; Expiries & Wallet upcoming lists pick up month/year without inventing a day
  assert.equal(
    extractExpiries(syncedOnly.state.personalAccounts, '2026-12-18').length,
    0,
  );
  const upcomingSyncedOnly = getUpcomingExpiries(
    syncedOnly.state.personalAccounts,
    '2026-12-18',
  );
  assert.equal(upcomingSyncedOnly.length, 1);
  assert.equal(upcomingSyncedOnly[0]?.precision, 'month-year');
  assert.equal(formatMonthYear(11, 2028), 'Nov 2028');
  const nextMonthYear = getNextUpcomingExpiry(
    syncedOnly.state.personalAccounts,
    '2026-12-18',
  );
  assert.equal(nextMonthYear?.precision, 'month-year');
  assert.equal(nextMonthYear?.accountId, syncedOnly.account.id);
  assert.equal(nextMonthYear?.amount, 4500);
  assert.equal(nextMonthYear?.date, undefined);
  assert.equal(nextMonthYear?.daysLeft, null);
  assert.deepEqual(getMonthYearChip(11, 2028), {
    monthUpper: 'NOV',
    yearText: '2028',
  });
  assert.equal(formatBalance(nextMonthYear!.amount), '4,500');

  // Current month is included; past months are skipped
  const currentMonth = applyAirIndiaSync(
    createDefaultUserWalletState('test-owner'),
    key,
    {
      balance: 12000,
      pointsExpiry: { amount: 1200, month: 12, year: 2026 },
    },
  );
  assert.ok(currentMonth);
  const currentHit = getNextUpcomingExpiry(
    currentMonth.state.personalAccounts,
    '2026-12-18',
  );
  assert.equal(currentHit?.precision, 'month-year');
  assert.equal(currentHit?.amount, 1200);

  const pastMonth = applyAirIndiaSync(
    createDefaultUserWalletState('test-owner'),
    key,
    {
      balance: 12000,
      pointsExpiry: { amount: 1200, month: 11, year: 2026 },
    },
  );
  assert.ok(pastMonth);
  assert.equal(
    getNextUpcomingExpiry(pastMonth.state.personalAccounts, '2026-12-18'),
    null,
  );

  // Mixed precision: earlier exact-day beats later month/year; earlier month/year beats later exact-day
  const withLaterExactDay = upsertPersonalAccount(
    syncedOnly.state.personalAccounts,
    {
      programName: 'Custom Hotel Club',
      providerId: 'custom',
      category: 'other',
      balance: 25000,
      unit: 'points',
      expiryDate: '2029-01-15',
    },
  ).accounts;
  const earlierMonthYearWins = getNextUpcomingExpiry(
    withLaterExactDay,
    '2026-12-18',
  );
  assert.equal(earlierMonthYearWins?.precision, 'month-year');
  assert.equal(earlierMonthYearWins?.programName, 'Air India Maharaja Club');
  const mixedUpcoming = getUpcomingExpiries(withLaterExactDay, '2026-12-18');
  assert.equal(mixedUpcoming.length, 2);
  assert.equal(mixedUpcoming[0]?.programName, 'Air India Maharaja Club');
  assert.equal(mixedUpcoming[1]?.programName, 'Custom Hotel Club');

  const withEarlierExactDay = upsertPersonalAccount(
    syncedOnly.state.personalAccounts,
    {
      programName: 'Singapore KrisFlyer',
      providerId: 'singapore-airlines',
      category: 'airline',
      balance: 10000,
      unit: 'miles',
      expiryDate: '2027-03-31',
    },
  ).accounts;
  const earlierExactDayWins = getNextUpcomingExpiry(
    withEarlierExactDay,
    '2026-12-18',
  );
  assert.equal(earlierExactDayWins?.precision, 'day');
  assert.equal(earlierExactDayWins?.programName, 'Singapore KrisFlyer');

  // Same month/year tie-break prefers exact-day precision deterministically without inventing a day
  const sameMonthMix = upsertPersonalAccount(
    currentMonth.state.personalAccounts,
    {
      programName: 'Singapore KrisFlyer',
      providerId: 'singapore-airlines',
      category: 'airline',
      balance: 9000,
      unit: 'miles',
      expiryDate: '2026-12-31',
    },
  ).accounts;
  const sameMonthWinner = getNextUpcomingExpiry(sameMonthMix, '2026-12-18');
  assert.equal(sameMonthWinner?.precision, 'day');
  assert.equal(sameMonthWinner?.date, '2026-12-31');

  // Past exact-day is skipped when a future month/year exists
  const pastDayWithFutureMonthYear = upsertPersonalAccount(
    syncedOnly.state.personalAccounts,
    {
      programName: 'Old Manual',
      providerId: 'custom',
      category: 'other',
      balance: 500,
      unit: 'points',
      expiryDate: '2026-12-01',
    },
  ).accounts;
  const futureMonthYearWins = getNextUpcomingExpiry(
    pastDayWithFutureMonthYear,
    '2026-12-18',
  );
  assert.equal(futureMonthYearWins?.precision, 'month-year');
  assert.equal(futureMonthYearWins?.programName, 'Air India Maharaja Club');
});

test('resolvePartnerTierBadge returns Air India light/dark badges, neutral fallback for unknown tiers, and omits absent tiers', () => {
  assert.equal(resolvePartnerTierBadge('air-india', undefined, 'light'), null);
  assert.equal(resolvePartnerTierBadge('air-india', null, 'dark'), null);
  assert.equal(resolvePartnerTierBadge('air-india', '   ', 'light'), null);

  const expectedIcons = {
    red: 'feather-wing',
    silver: 'crest-star',
    gold: 'crown-crest',
    platinum: 'diamond-crest',
  } as const;

  for (const [tierKey, icon] of Object.entries(expectedIcons)) {
    const light = resolvePartnerTierBadge(
      'air-india',
      tierKey.toUpperCase(),
      'light',
    );
    const dark = resolvePartnerTierBadge('air-india', tierKey, 'dark');
    assert.ok(light && dark);
    assert.equal(light.known, true);
    assert.equal(light.icon, icon);
    assert.equal(dark.icon, icon);
    assert.notEqual(light.colors?.bg, dark.colors?.bg);
    assert.notEqual(light.colors?.text, dark.colors?.text);
  }

  const unknownTier = resolvePartnerTierBadge('air-india', 'Emerald', 'light');
  assert.deepEqual(unknownTier, {
    label: 'Emerald',
    icon: 'badge-check',
    colors: null,
    known: false,
  });

  const futurePartnerFallback = resolvePartnerTierBadge(
    'indigo',
    'BluChip Pro',
    'dark',
  );
  assert.deepEqual(futurePartnerFallback, {
    label: 'BluChip Pro',
    icon: 'badge-check',
    colors: null,
    known: false,
  });
});

test('listPartnerTiers returns unique catalog tiers and includes Emirates Skywards', () => {
  assert.deepEqual(
    listPartnerTiers('accor').map((tier) => tier.label),
    ['Classic', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Limitless'],
  );
  assert.deepEqual(
    listPartnerTiers('indigo').map((tier) => tier.label),
    ['Blu 3', 'Blu 2', 'Blu 1'],
  );
  assert.deepEqual(
    listPartnerTiers('emirates').map((tier) => tier.label),
    ['Blue', 'Silver', 'Gold', 'Platinum'],
  );
  assert.deepEqual(
    listPartnerTiers('british-airways').map((tier) => tier.label),
    ['Blue', 'Bronze', 'Silver', 'Gold', 'Gold Guest List'],
  );
  assert.deepEqual(listPartnerTiers('custom'), []);
  assert.equal(
    resolvePartnerTierBadge('emirates', 'Gold', 'light')?.known,
    true,
  );
});

test('relative sync time formats valid timestamps, preserves timestamp across enrichment, and respects date-only/stale/manual boundaries', () => {
  const baseIso = '2026-12-18T14:00:00.000Z';
  const baseMs = Date.parse(baseIso);

  assert.equal(
    formatRelativeSyncTime(baseIso, baseMs + 25_000),
    'Synced just now',
  );
  assert.equal(
    formatRelativeSyncTime(baseIso, baseMs + 60_000),
    'Synced 1 min ago',
  );
  assert.equal(
    formatRelativeSyncTime(baseIso, baseMs + 12 * 60_000),
    'Synced 12 mins ago',
  );
  assert.equal(
    formatRelativeSyncTime(baseIso, baseMs + 60 * 60_000),
    'Synced 1 hour ago',
  );
  assert.equal(
    formatRelativeSyncTime(baseIso, baseMs + 5 * 3_600_000),
    'Synced 5 hours ago',
  );
  assert.equal(
    formatRelativeSyncTime(baseIso, baseMs + 24 * 3_600_000),
    'Synced 1 day ago',
  );
  assert.equal(
    formatRelativeSyncTime(baseIso, baseMs + 4 * 86_400_000),
    'Synced 4 days ago',
  );
  assert.equal(
    formatRelativeSyncTime(baseIso, baseMs + 9 * 86_400_000),
    'Synced 9 days ago',
  );
  assert.equal(
    formatRelativeSyncTime(baseIso, baseMs + 40 * 86_400_000),
    'Synced 1 month ago',
  );
  assert.equal(
    formatRelativeSyncTime(baseIso, baseMs + 80 * 86_400_000),
    'Synced 2 months ago',
  );
  assert.equal(
    formatRelativeSyncTime(baseIso, baseMs + 400 * 86_400_000),
    'Synced 1 year ago',
  );

  // Legacy date-only records never fabricate a time of day
  assert.equal(
    formatRelativeSyncTime('2026-12-15', baseMs),
    'Synced 3 days ago',
  );
  assert.equal(
    formatRelativeSyncTime('not-a-timestamp', baseMs, 'Synced from Air India'),
    'Synced from Air India',
  );

  // Primary sync records explicit timestamp; enrichment preserves it without treating enrichment as a new sync
  const key = 'f'.repeat(64);
  const primary = applyAirIndiaSync(
    createDefaultUserWalletState('test-owner'),
    key,
    { balance: 42850 },
    undefined,
    baseIso,
  );
  assert.ok(primary);
  assert.equal(primary.account.lastSyncedAt, baseIso);
  assert.equal(primary.account.updatedAt, baseIso);

  const laterEnrichmentIso = '2026-12-18T14:05:00.000Z';
  const enriched = applyAirIndiaSync(
    primary.state,
    key,
    {
      balance: 42850,
      tier: 'Gold',
      pointsExpiry: { amount: 4500, month: 11, year: 2028 },
    },
    primary.account.id,
    laterEnrichmentIso,
    { preserveSyncTimestamp: true, expectedLastSyncedAt: baseIso },
  );
  assert.ok(enriched);
  assert.equal(enriched.account.lastSyncedAt, baseIso);
  assert.equal(enriched.account.updatedAt, baseIso);
  assert.deepEqual(enriched.account.history, [42850]);
  assert.deepEqual(enriched.account.historyEntries, [
    {
      balance: 42850,
      date: '2026-12-18',
      syncedAt: '2026-12-18T14:00:00.000Z',
    },
  ]);
  assert.equal(
    formatWalletAccountStatus(enriched.account, baseMs + 3_600_000),
    'Synced 1 hour ago',
  );

  // Storage sanitization preserves valid lastSyncedAt, preserves legacy date-only updatedAt, and drops bogus lastSyncedAt
  const persisted = sanitizeUserWalletState(
    JSON.parse(JSON.stringify(enriched.state)),
    'test-owner',
  ).state;
  assert.equal(persisted.personalAccounts[0]?.lastSyncedAt, baseIso);

  const legacyDateOnlyState = JSON.parse(JSON.stringify(primary.state));
  delete legacyDateOnlyState.personalAccounts[0].lastSyncedAt;
  legacyDateOnlyState.personalAccounts[0].updatedAt = '2026-12-15';
  const legacySanitized = sanitizeUserWalletState(
    legacyDateOnlyState,
    'test-owner',
  ).state;
  assert.equal(legacySanitized.personalAccounts[0]?.lastSyncedAt, undefined);
  assert.equal(
    formatWalletAccountStatus(legacySanitized.personalAccounts[0]!, baseMs),
    'Synced 3 days ago',
  );

  const corruptSyncTime = JSON.parse(JSON.stringify(primary.state));
  corruptSyncTime.personalAccounts[0].lastSyncedAt = '2026-12-18';
  const stripped = sanitizeUserWalletState(corruptSyncTime, 'test-owner').state;
  assert.equal(stripped.personalAccounts[0]?.lastSyncedAt, undefined);

  // Stale, manual, and demo semantics stay intact
  assert.equal(
    formatWalletAccountStatus(
      {
        source: 'synced',
        syncStatus: 'stale',
        statusText: 'Stale · Reconnect Air India',
        updatedAt: baseIso,
        lastSyncedAt: baseIso,
      },
      baseMs,
    ),
    'Sign in to sync',
  );
  assert.equal(
    formatWalletAccountStatus(
      {
        source: 'manual',
        syncStatus: 'manual',
        statusText: 'Manual · Saved locally',
        updatedAt: baseIso,
      },
      baseMs,
    ),
    'Manual · Saved locally',
  );
  assert.equal(
    formatWalletAccountStatus(DEMO_ACCOUNTS[0]!, baseMs),
    'Synced 5 mins ago',
  );
});

test('restored Wallet status shows the partner observation time instead of the cloud update time', () => {
  const restored = {
    source: 'synced',
    syncStatus: 'stale',
    statusText: 'Cloud copy · View only here',
    lastSyncedAt: '2027-01-01T09:00:00.000Z',
    updatedAt: '2027-01-01T11:00:00.000Z',
  } as const;
  const now = Date.parse('2027-01-01T11:00:00.000Z');

  assert.equal(formatWalletAccountStatus(restored, now), 'Synced 2 hours ago');
  assert.equal(
    formatWalletAccountStatus({ ...restored, lastSyncedAt: undefined }, now),
    'Saved balance',
  );
});

test('inferProviderAndCategory resolves known providers and custom fallback', () => {
  assert.deepEqual(inferProviderAndCategory('Air India Maharaja Club'), {
    providerId: 'air-india',
    category: 'airline',
  });
  assert.deepEqual(inferProviderAndCategory('Marriott Bonvoy'), {
    providerId: 'marriott',
    category: 'hotel',
  });
  assert.deepEqual(inferProviderAndCategory('Qatar Privilege Club'), {
    providerId: 'qatar-airways',
    category: 'airline',
  });
  assert.deepEqual(inferProviderAndCategory('Virgin Atlantic Flying Club'), {
    providerId: 'virgin-atlantic',
    category: 'airline',
  });
  assert.deepEqual(inferProviderAndCategory('Avios'), {
    providerId: 'custom',
    category: 'other',
  });
  assert.deepEqual(inferProviderAndCategory('Virgin'), {
    providerId: 'custom',
    category: 'other',
  });
  assert.deepEqual(inferProviderAndCategory('British Airways Club'), {
    providerId: 'british-airways',
    category: 'airline',
  });
  assert.deepEqual(inferProviderAndCategory('Air France-KLM Flying Blue'), {
    providerId: 'flying-blue',
    category: 'airline',
  });
  assert.deepEqual(inferProviderAndCategory('Hilton Honors'), {
    providerId: 'hilton',
    category: 'hotel',
  });
  assert.deepEqual(inferProviderAndCategory('Club ITC'), {
    providerId: 'itc',
    category: 'hotel',
  });
  assert.deepEqual(inferProviderAndCategory('SBI Card Rewards'), {
    providerId: 'custom',
    category: 'other',
  });
  assert.deepEqual(inferProviderAndCategory('Local Coffee Club'), {
    providerId: 'custom',
    category: 'other',
  });
});

test('wallet search suggests catalog programs that are not already added', () => {
  assert.deepEqual(
    unmatchedCatalogProvidersForSearch('Emira', 'all', DEMO_ACCOUNTS).map(
      (entry) => entry.id,
    ),
    ['emirates'],
  );
  assert.deepEqual(
    unmatchedCatalogProvidersForSearch('skywards', 'all', [
      { providerId: 'emirates' },
    ]),
    [],
  );
  assert.deepEqual(
    unmatchedCatalogProvidersForSearch('Emira', 'hotel', DEMO_ACCOUNTS),
    [],
  );
  assert.deepEqual(
    unmatchedCatalogProvidersForSearch('   ', 'all', DEMO_ACCOUNTS),
    [],
  );
  assert.ok(
    unmatchedCatalogProvidersForSearch('british', 'all', DEMO_ACCOUNTS).some(
      (entry) => entry.id === 'british-airways',
    ),
  );
  assert.deepEqual(
    unmatchedCatalogProvidersForSearch('air', 'all', DEMO_ACCOUNTS).map(
      (entry) => entry.id,
    ),
    ['british-airways', 'flying-blue', 'aeroplan', 'vietnam-airlines'],
  );
});

test('coming soon catalog programs stay manual until an adapter is registered', () => {
  const comingSoon = [
    'cathay-pacific',
    'united',
    'flying-blue',
    'aeroplan',
    'etihad',
    'turkish-airlines',
    'vietnam-airlines',
    'ihg',
    'hilton',
    'itc',
    'wyndham',
    'radisson',
  ] as const;
  assert.equal(
    POPULAR_PROVIDERS.some((entry) => entry.category === 'card'),
    false,
  );
  for (const providerId of comingSoon) {
    assert.ok(POPULAR_PROVIDERS.some((entry) => entry.id === providerId));
    assert.equal(getPartnerIntegration(providerId), undefined);
    assert.deepEqual(getProviderAutoSyncStatus(providerId), {
      supported: false,
      label: 'Auto-sync coming soon',
    });
  }
});

test('formatPersonalGreeting greets by first name and falls back without exposing email', () => {
  assert.equal(formatPersonalGreeting('Ashish Patel'), 'Hi, Ashish');
  assert.equal(formatPersonalGreeting('  Maya  '), 'Hi, Maya');
  assert.equal(formatPersonalGreeting('Rohan, Sharma'), 'Hi, Rohan');
  assert.equal(formatPersonalGreeting(null), 'Hi there');
  assert.equal(formatPersonalGreeting(undefined), 'Hi there');
  assert.equal(formatPersonalGreeting('   '), 'Hi there');
  assert.equal(formatPersonalGreeting('ashish@example.com'), 'Hi there');
});

test('resolveProfileAvatarDisplay shows guest icon in guest mode and Google avatar or mark otherwise', () => {
  assert.deepEqual(
    resolveProfileAvatarDisplay({
      isGuestMode: true,
      authUser: { avatarUrl: 'https://lh3.googleusercontent.com/a/photo' },
    }),
    { kind: 'guest' },
  );

  assert.deepEqual(
    resolveProfileAvatarDisplay({
      isGuestMode: false,
      authUser: null,
    }),
    { kind: 'guest' },
  );

  assert.deepEqual(
    resolveProfileAvatarDisplay({
      isGuestMode: false,
      authUser: { avatarUrl: 'https://lh3.googleusercontent.com/a/photo' },
    }),
    { kind: 'google-photo', uri: 'https://lh3.googleusercontent.com/a/photo' },
  );

  assert.deepEqual(
    resolveProfileAvatarDisplay({
      isGuestMode: false,
      authUser: { avatarUrl: 'https://lh3.googleusercontent.com/a/photo' },
      imageLoadFailed: true,
    }),
    { kind: 'google-mark' },
  );

  assert.deepEqual(
    resolveProfileAvatarDisplay({
      isGuestMode: false,
      authUser: { avatarUrl: null },
    }),
    { kind: 'google-mark' },
  );

  assert.equal(sanitizeHttpsAvatarUrl('http://example.com/avatar.png'), null);
  assert.equal(sanitizeHttpsAvatarUrl('javascript:alert(1)'), null);
  assert.deepEqual(
    resolveProfileAvatarDisplay({
      isGuestMode: false,
      authUser: { avatarUrl: 'http://example.com/avatar.png' },
    }),
    { kind: 'google-mark' },
  );
});

test('demo fixtures stay read-only and user sanitization strips demo accounts and mismatched owners', () => {
  assert.equal(DEMO_ACCOUNTS.length, 6);
  const ids = new Set();
  for (const account of DEMO_ACCOUNTS) {
    assert.equal(account.source, 'demo');
    const membershipFormats = {
      'air-india': /^\d{9}$/,
      'qatar-airways': /^\d{9,11}$/,
      'singapore-airlines': /^\d{10}$/,
      indigo: /^\d{9}$/,
      marriott: /^\d{9}$/,
      accor: /^[A-Z0-9]{10,16}$/,
    } as const;
    const format =
      membershipFormats[account.providerId as keyof typeof membershipFormats];
    assert.ok(format, `Missing sample ID format for ${account.providerId}`);
    assert.match(account.membershipId ?? '', format);
    ids.add(account.membershipId);
    assert.equal(account.syncMemberKey, undefined);
    assert.equal(account.membershipEnrolled, undefined);
    assert.equal(
      resolvePartnerTierBadge(
        account.providerId,
        account.membershipTier,
        'light',
      )?.known,
      true,
    );
    assert.ok(
      isSyncPartner(account.providerId) &&
        DEMO_PARTNER_HEALTH[account.providerId],
    );
    assert.ok(account.lastSyncedAt);
    assert.equal(account.historyEntries?.at(-1)?.balance, account.balance);
  }
  assert.equal(ids.size, DEMO_ACCOUNTS.length);
  assert.equal(
    undatedPartnerExpiryLabel({ providerId: 'indigo', source: 'synced' }),
    'No fixed expiry',
  );
  assert.equal(
    undatedPartnerExpiryLabel({
      providerId: 'virgin-atlantic',
      source: 'synced',
    }),
    'Never expire',
  );
  assert.equal(
    undatedPartnerExpiryLabel({ providerId: 'indigo', source: 'manual' }),
    null,
  );
  assert.equal(
    undatedPartnerExpiryLabel({ providerId: 'marriott', source: 'synced' }),
    null,
  );

  // The four month-based partners report amount and month only. Qatar reports
  // a specific day; the activity-based IndiGo example has no fixed deadline.
  const demoUpcoming = getUpcomingExpiries(DEMO_ACCOUNTS, DEMO_REFERENCE_TODAY);
  assert.deepEqual(
    demoUpcoming.map((item) => [item.providerId, item.precision]).sort(),
    [
      ['accor', 'month-year'],
      ['air-india', 'month-year'],
      ['marriott', 'month-year'],
      ['qatar-airways', 'day'],
      ['singapore-airlines', 'month-year'],
    ],
  );
  const next = getNextUpcomingExpiry(DEMO_ACCOUNTS, DEMO_REFERENCE_TODAY);
  assert.equal(next?.providerId, 'singapore-airlines');
  assert.equal(next?.amount, 4500);
  assert.equal(next?.date, undefined);
  assert.equal(next?.daysLeft, null);
  assert.equal(next?.confirmed, true);
  assert.ok(next && next.precision === 'month-year');
  assert.equal(partnerExpiryWindow(next, DEMO_REFERENCE_TODAY), 'This month');
  assert.equal(partnerExpiryWindow(next, '2027-01-01'), 'Month passed');
  assert.equal(partnerExpiryWindow(next, '2026-11-30'), '1 day until Dec');
  assert.equal(partnerExpiryWindow(next, '2026-09-30'), '62 days until Dec');
  assert.equal(
    partnerExpiryWindow({ ...next, isManual: true }, DEMO_REFERENCE_TODAY),
    null,
  );

  for (const item of demoUpcoming) {
    assert.ok(item.amount > 0 && item.amount <= item.totalAccountBalance);
  }

  assert.ok(FEED_ITEMS.length >= 4);

  const sanitized = sanitizeUserWalletState(
    {
      ownerUserId: 'user-1',
      hasCompletedOnboarding: true,
      personalAccounts: [{ invalid: true }, ...DEMO_ACCOUNTS],
      settings: { theme: 'dark', hideBalances: true },
    },
    'user-1',
  );
  assert.equal(sanitized.ownerMismatch, false);
  assert.equal(sanitized.state.ownerUserId, 'user-1');
  assert.equal(sanitized.state.personalAccounts.length, 0);
  assert.equal(sanitized.state.settings.theme, 'dark');
  assert.equal('hideBalances' in sanitized.state.settings, false);

  const mismatched = sanitizeUserWalletState(
    {
      ownerUserId: 'user-other',
      personalAccounts: [],
    },
    'user-1',
  );
  assert.equal(mismatched.ownerMismatch, true);
  assert.equal(mismatched.state.ownerUserId, 'user-1');
});

test('partner INR valuations cover catalog providers and summarize mixed units accurately', () => {
  for (const provider of POPULAR_PROVIDERS) {
    assert.ok(PARTNER_INR_VALUATIONS[provider.id].inrPerUnit > 0);
  }
  assert.equal(getPartnerInrRate('custom'), null);
  assert.equal(formatInrValue(28519), '₹28,519');
  assert.equal(formatSignedInrDelta(1200), '+₹1,200');
  assert.equal(formatSignedInrDelta(-500), '-₹500');
  assert.equal(formatSignedInrDelta(0), '₹0');

  const demoSummary = summarizePortfolioInr(DEMO_ACCOUNTS);
  assert.equal(demoSummary.valuedAccountCount, 6);
  assert.equal(demoSummary.unvaluedAccountCount, 0);
  assert.equal(demoSummary.totalInr, 312100);
  assert.ok(demoSummary.historyPoints.length >= 2);
  assert.ok(demoSummary.deltaPercent !== null && demoSummary.deltaPercent > 0);

  const mixedWithCustom = upsertPersonalAccount(
    [DEMO_ACCOUNTS[0]!, DEMO_ACCOUNTS[2]!], // Air India (Points) + KrisFlyer (miles)
    {
      programName: 'Local Cafe Stamp',
      providerId: 'custom',
      category: 'other',
      balance: 500,
      unit: 'stamps',
      expiryDate: null,
    },
  ).accounts;
  const mixedSummary = summarizePortfolioInr(mixedWithCustom);
  assert.equal(mixedSummary.valuedAccountCount, 2);
  assert.equal(mixedSummary.unvaluedAccountCount, 1);
  assert.equal(
    mixedSummary.totalInr,
    Math.round(42850 * 1.0) + Math.round(31500 * 1.5),
  );
});

const directorySaved = [
  {
    id: 'member1',
    providerId: 'air-india',
    programName: 'Air India Maharaja Club',
    category: 'airline',
    unit: 'points',
    source: 'synced',
    balance: 1200,
    membershipTier: 'Silver',
    syncStatus: 'synced',
    statusText: 'Synced',
    updatedAt: '2026-12-20T00:00:00.000Z',
    lastSyncedAt: '2026-12-20T00:00:00.000Z',
  },
  {
    id: 'member2',
    providerId: 'marriott',
    programName: 'My Bonvoy',
    category: 'hotel',
    unit: 'points',
    source: 'manual',
    balance: 800,
    membershipTier: 'Gold',
    syncStatus: 'manual',
    statusText: 'Manual',
    updatedAt: '2026-12-18T00:00:00.000Z',
  },
  {
    id: 'member3',
    providerId: 'custom',
    programName: 'Neighbourhood Rewards',
    category: 'other',
    unit: 'stars',
    source: 'manual',
    balance: 15,
    syncStatus: 'manual',
    statusText: 'Manual',
    updatedAt: '2026-12-18T00:00:00.000Z',
  },
  {
    id: 'demo',
    providerId: 'emirates',
    programName: 'Emirates Skywards',
    category: 'airline',
    unit: 'miles',
    source: 'demo',
    balance: 999,
    syncStatus: 'demo',
    statusText: 'Demo',
    updatedAt: '2026-12-18T00:00:00.000Z',
  },
] as const;
const pilotInTest = (id: string) =>
  ['air-india', 'marriott', 'emirates'].includes(id);

test('Add directory lists only setup-ready programs as available, and coming soon stays disabled without demo accounts', () => {
  const available = addAccountDirectory(
    POPULAR_PROVIDERS,
    directorySaved,
    'available',
    'all',
    '',
    pilotInTest,
  );
  assert.equal(available.hasPlanned, true);
  assert.ok(
    available.rows.every(
      (row) => row.kind === 'available' && pilotInTest(row.providerId),
    ),
  );
  assert.ok(available.rows.some((row) => row.providerId === 'emirates'));
  assert.ok(
    !available.rows.some(
      (row) =>
        row.providerId === 'hilton' ||
        row.providerId === 'marriott' ||
        row.providerId === 'air-india',
    ),
  );
  const comingSoon = addAccountDirectory(
    POPULAR_PROVIDERS,
    directorySaved,
    'planned',
    'all',
    '',
    pilotInTest,
  );
  assert.ok(
    comingSoon.rows.some(
      (row) => row.providerId === 'hilton' && row.kind === 'planned',
    ),
  );
  assert.ok(
    comingSoon.rows.every(
      (row) => row.kind === 'planned' && !pilotInTest(row.providerId),
    ),
  );
  assert.ok(
    !comingSoon.rows.some(
      (row) =>
        row.providerId === 'marriott' ||
        row.providerId === 'air-india' ||
        row.providerId === 'emirates',
    ),
  );
  const connected = addAccountDirectory(
    POPULAR_PROVIDERS,
    directorySaved,
    'connected',
    'all',
    '',
    pilotInTest,
  );
  assert.deepEqual(
    connected.rows.map((row) => row.key),
    ['member1', 'member2', 'member3'],
  );
  assert.deepEqual(
    connected.rows.map(
      (row) =>
        row.kind === 'connected' && [
          row.balance,
          row.unit,
          row.membershipTier ?? null,
        ],
    ),
    [
      [1200, 'points', 'Silver'],
      [800, 'points', 'Gold'],
      [15, 'stars', null],
    ],
  );
  assert.equal(
    connected.rows[1]?.kind === 'connected' && connected.rows[1].canAddAnother,
    false,
  );
});

test('Add directory distinguishes owned-only, mixed and truly unknown searches and honors the category filter', () => {
  const search = (term: string, category: 'all' | 'hotel' = 'all') =>
    addAccountDirectory(
      POPULAR_PROVIDERS,
      directorySaved,
      'available',
      category,
      term,
      pilotInTest,
    );
  const only = search('  AIR INDIA  ');
  assert.equal(only.searchFallback, true);
  assert.deepEqual(
    only.rows.map((row) => row.key),
    ['member1'],
  );
  assert.equal(only.offerCustom, false);
  assert.deepEqual(
    search('neighbourhood').rows.map((row) => row.key),
    ['member3'],
  );
  assert.deepEqual(
    search('Marriott Bonvoy').rows.map((row) => row.key),
    ['member2'],
  );
  const mixed = search('airline');
  assert.ok(mixed.rows.every((row) => row.kind === 'available'));
  assert.equal(mixed.otherConnectedMatches, 1);
  assert.deepEqual(
    addAccountDirectory(
      POPULAR_PROVIDERS,
      directorySaved,
      'connected',
      'all',
      'airline',
      pilotInTest,
    ).rows.map((row) => row.key),
    ['member1'],
  );
  assert.equal(search('air india', 'hotel').rows.length, 0);
  assert.equal(search('air india', 'hotel').offerCustom, false);
  assert.equal(search('brand new club').offerCustom, false);
  assert.equal(search('Hilton').rows.length, 0);
});

test('coming soon programs stay disabled, and connected accounts cannot add another manual balance', () => {
  const plannedCatalog = POPULAR_PROVIDERS.map((p) =>
    p.id === 'hilton' ? { ...p, setupAvailability: 'planned' as const } : p,
  );
  const more = [...directorySaved, { ...directorySaved[1], id: 'member4' }];
  const find = (filter: 'planned' | 'available' | 'connected', term: string) =>
    addAccountDirectory(plannedCatalog, more, filter, 'all', term, pilotInTest);
  assert.deepEqual(
    find('planned', 'Hilton').rows.map((row) => [row.kind, row.providerId]),
    [['planned', 'hilton']],
  );
  assert.ok(
    find('planned', '').rows.some(
      (row) => row.kind === 'planned' && row.providerId === 'hilton',
    ),
  );
  assert.ok(
    find('planned', '').rows.some(
      (row) => row.kind === 'planned' && row.providerId === 'flying-blue',
    ),
  );
  assert.equal(find('available', 'Hilton').offerCustom, false);
  assert.equal(find('available', 'Hilton').rows.length, 0);
  const both = find('connected', 'Bonvoy').rows;
  assert.deepEqual(
    both.map(
      (row) =>
        row.kind === 'connected' && [
          row.accountId,
          row.position,
          row.count,
          row.canAddAnother,
        ],
    ),
    [
      ['member2', 1, 2, false],
      ['member4', 2, 2, false],
    ],
  );
  assert.ok(both[0]?.kind === 'connected' && both[0].canOpenSetup);
  assert.equal(
    find('connected', 'Air India').rows[0]?.kind === 'connected' &&
      find('connected', 'Air India').rows.some(
        (row) => row.kind === 'connected' && row.canAddAnother,
      ),
    false,
  );
});

test('formats balance history changes with first record, signed delta, and percent', () => {
  assert.deepEqual(formatHistoryChange(12000, null), {
    primary: 'First',
    secondary: 'record',
    tone: 'first',
  });
  assert.deepEqual(formatHistoryChange(12600, 12000), {
    primary: '+600',
    secondary: '+5.0%',
    tone: 'up',
  });
  assert.deepEqual(formatHistoryChange(11400, 12000), {
    primary: '-600',
    secondary: '-5.0%',
    tone: 'down',
  });
  assert.deepEqual(formatHistoryChange(12000, 12000), {
    primary: 'No',
    secondary: 'change',
    tone: 'flat',
  });
  assert.deepEqual(formatHistoryChange(500, 0), {
    primary: '+500',
    secondary: null,
    tone: 'up',
  });
});

test('Wallet freshness uses the successful observation and changes at 30 and 90 days', () => {
  const now = Date.parse('2027-01-02T10:00:00Z');
  const account = {
    source: 'synced',
    syncStatus: 'synced',
    statusText: 'Synced',
    updatedAt: new Date(now).toISOString(),
  } as const;
  function atAge(days: number) {
    return {
      ...account,
      lastSyncedAt: new Date(now - days * 86_400_000).toISOString(),
    };
  }

  assert.deepEqual(getWalletSyncStatus(atAge(29), now), {
    label: 'Synced 29 days ago',
    kind: 'fresh',
  });
  assert.deepEqual(getWalletSyncStatus(atAge(30), now), {
    label: 'Last synced 1 month ago',
    kind: 'aging',
  });
  assert.deepEqual(getWalletSyncStatus(atAge(89), now), {
    label: 'Last synced 2 months ago',
    kind: 'aging',
  });
  assert.deepEqual(getWalletSyncStatus(atAge(90), now), {
    label: 'Last synced 3 months ago',
    kind: 'old',
  });
  assert.deepEqual(getWalletSyncStatus(atAge(365), now), {
    label: 'Last synced 1 year ago',
    kind: 'old',
  });
  assert.deepEqual(getWalletSyncStatus(atAge(-1), now), {
    label: 'Saved balance',
    kind: 'neutral',
  });
  assert.deepEqual(
    getWalletSyncStatus(
      { ...atAge(90), syncStatus: 'stale', statusText: 'Sign in to sync' },
      now,
    ),
    {
      label: 'Sign in to sync',
      kind: 'attention',
    },
  );
  const cloudCopy = {
    ...atAge(90),
    syncStatus: 'stale',
    statusText: 'Cloud copy · View only here',
  } as const;
  assert.deepEqual(getWalletSyncStatus(cloudCopy, now), {
    label: 'Last synced 3 months ago',
    kind: 'old',
  });
  assert.deepEqual(
    getWalletSyncStatus({ ...cloudCopy, lastSyncedAt: undefined }, now),
    {
      label: 'Saved balance',
      kind: 'neutral',
    },
  );
});

test('delayed Air India metadata cannot overwrite a newer observation or add history', () => {
  const key = 'e'.repeat(64);
  const before = '2026-12-18T14:00:00.123Z';
  const initial = applyAirIndiaSync(
    createDefaultUserWalletState('test-owner'),
    key,
    { balance: 1000 },
    undefined,
    before,
  )!;
  const next = applyAirIndiaSync(
    initial.state,
    key,
    { balance: 1200 },
    initial.account.id,
    '2026-12-18T14:05:00Z',
  )!;
  const late = { balance: 1000, tier: 'Gold' as const };
  assert.equal(
    applyAirIndiaSync(next.state, key, late, next.account.id, undefined, {
      preserveSyncTimestamp: true,
      expectedLastSyncedAt: before,
    }),
    null,
  );
  const same = applyAirIndiaSync(
    initial.state,
    key,
    late,
    initial.account.id,
    undefined,
    {
      preserveSyncTimestamp: true,
      expectedLastSyncedAt: '2026-12-18T14:00:00.123+00:00',
    },
  );
  assert.ok(same);
  assert.equal(same.account.history, initial.account.history);
  assert.equal(same.account.historyEntries, initial.account.historyEntries);
  assert.equal(same.account.membershipTier, 'Gold');
});
