import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import vm from 'node:vm';
import {
  createDefaultUserWalletState,
  type KeyValueStore,
  loadUserWalletStateWithStore,
  saveUserWalletStateWithStore,
  upsertPersonalAccount,
} from '../data/walletStore';
import { readPartnerPilotSignal } from '../loyalty-accounts/authHandoff';
import {
  ACCOR_ACCOUNT_URL,
  ACCOR_LOGIN_ORIGIN,
  ACCOR_LOYALTY_PROGRAM_URL,
  ACCOR_LOYALTY_URL,
  ACCOR_OFFICIAL_HOST,
  ACCOR_OFFICIAL_ORIGIN,
  accorDestination,
  accorEntries,
  accorHandoffResumeUrl,
  accorIntegration,
  accorRetryDelay,
  isAccorHandoffResumeUrl,
  isAccorLoginUrl,
  isAccorSummaryPath,
  shouldAllowAccorNavigation,
} from '../loyalty-accounts/accor';
import {
  ACCOR_SUMMARY_SCRIPT,
  buildAccorPilotScript,
} from '../loyalty-accounts/accor/summaryScript';
import {
  applyAccorSync,
  normalizeAccorTier,
  readAccorEnrichment,
  readAccorSummary,
} from '../loyalty-accounts/accor/sync';
import {
  getPartnerIntegration,
  getProviderAutoSyncStatus,
  resolvePartnerTierBadge,
} from '../loyalty-accounts/registry';

function hashKey(...parts: string[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function createMemoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    async getItem(key: string) {
      return map.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

interface FrameFixture {
  src: string;
  hidden?: boolean;
}

function runAccorScript(options: {
  origin: string;
  pathname: string;
  innerText: string;
  hasAuthInput?: boolean;
  isTopFrame?: boolean;
  handoff?: string;
  iframes?: FrameFixture[];
  phase?: 'primary' | 'loyalty';
}): { messages: string[]; handoff: unknown } {
  const messages: string[] = [];
  const authInput = options.hasAuthInput
    ? {
        closest: () => null,
        getClientRects: () => [{}],
      }
    : null;
  const iframes = (options.iframes ?? []).map((frame) => ({
    src: frame.src,
    closest: () => null,
    getClientRects: () => (frame.hidden ? [] : [{}]),
    getAttribute: (name: string) => (name === 'src' ? frame.src : null),
  }));

  const mockWindow: Record<string, unknown> = {
    ReactNativeWebView: {
      postMessage: (msg: string) => messages.push(msg),
    },
    addEventListener: () => undefined,
    libreMilesPartnerHandoff: options.handoff,
  };
  mockWindow.top = options.isTopFrame === false ? {} : mockWindow;

  const context = vm.createContext({
    URL,
    location: {
      origin: options.origin,
      pathname: options.pathname,
      href: `${options.origin}${options.pathname}`,
    },
    window: mockWindow,
    document: {
      body: { innerText: options.innerText },
      querySelectorAll: (selector: string) => {
        if (String(selector).includes('iframe')) return iframes;
        return authInput ? [authInput] : [];
      },
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    setInterval: () => 1,
    clearInterval: () => undefined,
  });

  vm.runInContext(buildAccorPilotScript(options.phase ?? 'primary'), context);
  return { messages, handoff: mockWindow.libreMilesPartnerHandoff };
}

const FULL_ACCOUNT = [
  'My Account',
  'Card number',
  '3081 0300 1234 5678',
  'Reward points',
  '12,450',
  'Status points',
  '80,000',
  'Status nights',
  '25',
  'Membership tier',
  'Gold',
  'Earn up to 5 Reward points per €',
  'Upgrade to Platinum to unlock benefits',
  'Reward points expiring',
  '1,200',
  'in December 2027',
].join('\n');

test('Accor adapter registry, origin gate, and summary route gate fail closed', () => {
  const adapter = getPartnerIntegration('accor');
  assert.deepEqual(adapter, accorIntegration);
  assert.equal(adapter?.providerId, 'accor');
  assert.equal(adapter?.loginEntry.officialUrl, ACCOR_ACCOUNT_URL);
  assert.equal(adapter?.loginEntry.officialHost, ACCOR_OFFICIAL_HOST);
  assert.equal(adapter?.automaticSyncAvailable, true);
  assert.doesNotMatch(
    adapter?.loginEntry.accountInstructions ?? '',
    /DOM|markup/i,
  );
  assert.deepEqual(accorEntries, [
    ACCOR_ACCOUNT_URL,
    `${ACCOR_OFFICIAL_ORIGIN}/`,
  ]);
  assert.deepEqual(getProviderAutoSyncStatus('accor'), {
    supported: true,
    label: 'Sync supported',
  });
  assert.equal(accorRetryDelay(-1005, 0, true), 1000);
  assert.equal(accorRetryDelay(-1005, 1, true), null);
  assert.equal(accorRetryDelay(-1005, 0, false), null);
  assert.equal(accorRetryDelay(-1001, 0, true), null);

  assert.equal(
    accorDestination(`${ACCOR_OFFICIAL_ORIGIN}/account/index.en.shtml`),
    'accor',
  );
  assert.equal(
    accorDestination(`http://${ACCOR_OFFICIAL_HOST}/account/`),
    'blocked',
  );
  assert.equal(
    accorDestination(`https://www.${ACCOR_OFFICIAL_HOST}/account/`),
    'blocked',
  );
  assert.equal(
    accorDestination(`https://${ACCOR_OFFICIAL_HOST}.evil.example/account/`),
    'blocked',
  );
  assert.equal(
    accorDestination(`https://user:pass@${ACCOR_OFFICIAL_HOST}/account/`),
    'blocked',
  );
  assert.equal(
    accorDestination(`https://${ACCOR_OFFICIAL_HOST}:8443/account/`),
    'blocked',
  );
  assert.equal(accorDestination(`${ACCOR_LOGIN_ORIGIN}/authorize`), 'blocked');
  assert.equal(accorDestination('https://api.accor.com/'), 'blocked');
  assert.equal(accorDestination('about:blank'), 'blocked');

  assert.equal(
    ACCOR_ACCOUNT_URL,
    `${ACCOR_OFFICIAL_ORIGIN}/account/en/my-information`,
  );
  assert.equal(
    ACCOR_LOYALTY_PROGRAM_URL,
    `${ACCOR_OFFICIAL_ORIGIN}/account/en/my-loyalty-program`,
  );
  assert.equal(isAccorSummaryPath(ACCOR_ACCOUNT_URL), true);
  assert.equal(isAccorSummaryPath(ACCOR_LOYALTY_PROGRAM_URL), true);
  assert.equal(accorHandoffResumeUrl('primary'), ACCOR_ACCOUNT_URL);
  assert.equal(accorHandoffResumeUrl('loyalty'), ACCOR_LOYALTY_PROGRAM_URL);
  assert.equal(isAccorHandoffResumeUrl(ACCOR_ACCOUNT_URL, 'primary'), true);
  assert.equal(
    isAccorHandoffResumeUrl(ACCOR_LOYALTY_PROGRAM_URL, 'loyalty'),
    true,
  );
  assert.equal(isAccorHandoffResumeUrl(ACCOR_ACCOUNT_URL, 'loyalty'), false);
  assert.equal(
    isAccorHandoffResumeUrl(ACCOR_LOYALTY_PROGRAM_URL, 'primary'),
    false,
  );
  assert.equal(
    isAccorSummaryPath(`${ACCOR_OFFICIAL_ORIGIN}/en/account/index.en.shtml`),
    true,
  );
  assert.equal(
    isAccorSummaryPath(`${ACCOR_OFFICIAL_ORIGIN}/fr-fr/my-account/`),
    true,
  );
  assert.equal(
    isAccorSummaryPath(`${ACCOR_OFFICIAL_ORIGIN}/profile.html`),
    true,
  );
  assert.equal(
    isAccorSummaryPath(`${ACCOR_OFFICIAL_ORIGIN}/loyalty/account`),
    true,
  );
  assert.equal(isAccorSummaryPath(ACCOR_LOYALTY_URL), false);
  assert.equal(
    isAccorSummaryPath(`${ACCOR_OFFICIAL_ORIGIN}/loyalty-program.html`),
    false,
  );
  assert.equal(
    isAccorSummaryPath(`${ACCOR_OFFICIAL_ORIGIN}/gb/loyalty-program.html`),
    false,
  );
  assert.equal(
    isAccorSummaryPath(`${ACCOR_OFFICIAL_ORIGIN}/en/loyalty-program.html`),
    false,
  );
  assert.equal(
    isAccorSummaryPath(`${ACCOR_LOGIN_ORIGIN}/account/index.en.shtml`),
    false,
  );
  assert.equal(
    isAccorSummaryPath(`https://user:pass@${ACCOR_OFFICIAL_HOST}/account/`),
    false,
  );
  assert.equal(
    isAccorSummaryPath(`https://${ACCOR_OFFICIAL_HOST}:8443/account/`),
    false,
  );
  assert.equal(
    isAccorSummaryPath(`http://${ACCOR_OFFICIAL_HOST}/account/`),
    false,
  );
  assert.equal(
    isAccorSummaryPath(`https://${ACCOR_OFFICIAL_HOST}.evil.example/account/`),
    false,
  );
  assert.equal(isAccorSummaryPath('https://evil-accor.com/account/'), false);
  assert.equal(isAccorSummaryPath(`${ACCOR_OFFICIAL_ORIGIN}/`), false);

  assert.equal(
    isAccorLoginUrl(`${ACCOR_LOGIN_ORIGIN}/oidc/authorize?client_id=all`),
    true,
  );
  assert.equal(
    isAccorLoginUrl('https://authentication.accor.com/authorize'),
    true,
  );
  assert.equal(
    isAccorLoginUrl('https://permalink.accor.com/account/login'),
    true,
  );
  assert.equal(
    isAccorSummaryPath(
      'https://authentication.accor.com/account/en/my-loyalty-program',
    ),
    false,
  );
  assert.equal(
    isAccorSummaryPath(
      'https://permalink.accor.com/account/en/my-loyalty-program',
    ),
    false,
  );
  assert.equal(isAccorLoginUrl(`${ACCOR_LOGIN_ORIGIN}:8443/authorize`), false);
  assert.equal(
    isAccorLoginUrl(`https://user:pass@login.accor.com/authorize`),
    false,
  );
  assert.equal(
    isAccorLoginUrl('https://login.accor.com.evil.example/authorize'),
    false,
  );
  assert.equal(isAccorLoginUrl('https://api.accor.com/'), false);
  assert.equal(isAccorLoginUrl(ACCOR_ACCOUNT_URL), false);
});

test('shouldAllowAccorNavigation allows ALL and login origins and rejects lookalikes', () => {
  assert.deepEqual(
    shouldAllowAccorNavigation(
      `${ACCOR_OFFICIAL_ORIGIN}/account/index.en.shtml`,
      true,
    ),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(
    shouldAllowAccorNavigation(`${ACCOR_OFFICIAL_ORIGIN}/`, false),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );

  assert.deepEqual(
    shouldAllowAccorNavigation(`${ACCOR_LOGIN_ORIGIN}/authorize`, true),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(
    shouldAllowAccorNavigation(`${ACCOR_LOGIN_ORIGIN}/`, false),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.equal(accorDestination(`${ACCOR_LOGIN_ORIGIN}/`), 'blocked');
  assert.equal(isAccorSummaryPath(`${ACCOR_LOGIN_ORIGIN}/account/`), false);
  assert.equal(
    shouldAllowAccorNavigation('https://user:pass@login.accor.com/', true)
      .allow,
    false,
  );
  assert.equal(
    shouldAllowAccorNavigation('https://login.accor.com:8443/', true).allow,
    false,
  );
  assert.equal(
    shouldAllowAccorNavigation('https://login.accor.com.evil.example/', false)
      .allow,
    false,
  );
  assert.equal(
    shouldAllowAccorNavigation('https://evil.login.accor.com/', true).allow,
    true,
  );
  assert.equal(
    shouldAllowAccorNavigation('https://accor.com/', true).allow,
    true,
  );
  assert.equal(
    shouldAllowAccorNavigation('https://api.accor.com/customer/v1', false)
      .allow,
    true,
  );
  assert.equal(
    shouldAllowAccorNavigation('https://api.accor.com/customer/v1', true)
      .blockedTopFrame,
    false,
  );
  assert.equal(
    accorDestination('https://api.accor.com/customer/v1'),
    'blocked',
  );
  assert.equal(isAccorSummaryPath('https://api.accor.com/account/'), false);
  assert.equal(
    shouldAllowAccorNavigation('https://evil-accor.com/', true).blockedTopFrame,
    true,
  );
  assert.equal(
    shouldAllowAccorNavigation('https://accor.com.evil.example/', true)
      .blockedTopFrame,
    true,
  );

  assert.deepEqual(shouldAllowAccorNavigation('about:blank', false), {
    allow: true,
    blockedTopFrame: false,
  });
  assert.equal(accorDestination('about:blank'), 'blocked');
  assert.equal(isAccorSummaryPath('about:blank'), false);
  assert.deepEqual(shouldAllowAccorNavigation('about:blank', true), {
    allow: false,
    blockedTopFrame: false,
  });

  assert.deepEqual(
    shouldAllowAccorNavigation('https://auth.third-party.example/login', true),
    {
      allow: false,
      blockedTopFrame: true,
    },
  );
  assert.deepEqual(
    shouldAllowAccorNavigation('https://auth.third-party.example/login', false),
    {
      allow: false,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(shouldAllowAccorNavigation('about:srcdoc', true), {
    allow: false,
    blockedTopFrame: true,
  });
  assert.equal(
    shouldAllowAccorNavigation('https://evil-accor.com/account/', true).allow,
    false,
  );
  assert.equal(
    shouldAllowAccorNavigation('https://accor.com.evil.com/account/', false)
      .allow,
    false,
  );
});

test('Accor tier badges resolve every ALL tier in both themes with fallback', () => {
  for (const [raw, expected] of [
    ['Classic', 'Classic'],
    ['silver', 'Silver'],
    ['GOLD', 'Gold'],
    ['Platinum', 'Platinum'],
    ['diamond', 'Diamond'],
    ['Limitless', 'Limitless'],
    ['ALL Limitless', 'Limitless'],
    ['  all gold member  ', 'Gold'],
  ] as const) {
    assert.equal(normalizeAccorTier(raw), expected);
    const light = resolvePartnerTierBadge('accor', expected, 'light');
    const dark = resolvePartnerTierBadge('accor', expected, 'dark');
    assert.equal(light?.label, expected);
    assert.equal(light?.known, true);
    assert.ok(light?.colors);
    assert.equal(dark?.label, expected);
    assert.equal(dark?.known, true);
    assert.ok(dark?.colors);
    assert.notEqual(light?.colors?.bg, dark?.colors?.bg);
  }

  assert.equal(normalizeAccorTier('Blu 1'), undefined);
  assert.equal(normalizeAccorTier(12), undefined);
  const alias = resolvePartnerTierBadge('accor', 'ALL Gold', 'light');
  assert.equal(alias?.label, 'Gold');
  assert.equal(alias?.known, true);
  const limitless = resolvePartnerTierBadge('accor', 'Limitless', 'dark');
  assert.equal(limitless?.label, 'Limitless');
  assert.equal(limitless?.icon, 'crown-crest');
  const unknown = resolvePartnerTierBadge('accor', 'Infinite', 'light');
  assert.equal(unknown?.label, 'Infinite');
  assert.equal(unknown?.known, false);
  assert.equal(unknown?.colors, null);
});

test('readAccorSummary validates strict schema bounds and normalizes tier and expiry', () => {
  const valid = readAccorSummary(
    JSON.stringify({
      type: 'accor-summary',
      memberId: '3081030012345678',
      balance: 12450,
      tier: 'Limitless',
      pointsExpiry: { amount: 1200, month: 12, year: 2027 },
    }),
  );
  assert.deepEqual(valid, {
    memberId: '3081030012345678',
    balance: 12450,
    tier: 'Limitless',
    pointsExpiry: { amount: 1200, month: 12, year: 2027 },
  });

  const shortId = readAccorSummary(
    JSON.stringify({
      type: 'accor-summary',
      memberId: '1234567890',
      balance: 0,
      tier: 'all silver',
    }),
  );
  assert.deepEqual(shortId, {
    memberId: '1234567890',
    balance: 0,
    tier: 'Silver',
  });

  const droppedExpiry = readAccorSummary(
    JSON.stringify({
      type: 'accor-summary',
      memberId: '3081030012345678',
      balance: 10,
      tier: 'nope',
      pointsExpiry: { amount: -1, month: 13, year: 1999 },
    }),
  );
  assert.deepEqual(droppedExpiry, {
    memberId: '3081030012345678',
    balance: 10,
  });

  assert.equal(
    readAccorSummary(
      JSON.stringify({
        type: 'indigo-summary',
        memberId: '3081030012345678',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readAccorSummary(
      JSON.stringify({
        type: 'accor-summary',
        memberId: '3081 0300 1234 5678',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readAccorSummary(
      JSON.stringify({
        type: 'accor-summary',
        memberId: '123456789',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readAccorSummary(
      JSON.stringify({
        type: 'accor-summary',
        memberId: '12345678901234567',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readAccorSummary(
      JSON.stringify({
        type: 'accor-summary',
        memberId: '3081030012345678',
        balance: -1,
      }),
    ),
    null,
  );
  assert.equal(
    readAccorSummary(
      JSON.stringify({
        type: 'accor-summary',
        memberId: '3081030012345678',
        balance: 50_000_001,
      }),
    ),
    null,
  );
  assert.equal(
    readAccorSummary(
      JSON.stringify({
        type: 'accor-summary',
        memberId: '3081030012345678',
        balance: 12.5,
      }),
    ),
    null,
  );
  assert.equal(
    readAccorSummary(
      JSON.stringify({
        type: 'accor-summary',
        memberId: '3081030012345678',
        balance: '12',
      }),
    ),
    null,
  );
  assert.equal(readAccorSummary('x'.repeat(513)), null);
});

test('readPartnerPilotSignal recognizes Accor handoff stages and summaries', () => {
  assert.equal(readPartnerPilotSignal('accor-verification'), 'verification');
  assert.equal(readPartnerPilotSignal('accor-signed-in'), 'signed-in');
  assert.equal(readPartnerPilotSignal('accor-checking'), 'checking');
  assert.equal(
    readPartnerPilotSignal('accor-summary-unavailable'),
    'unavailable',
  );
  assert.equal(
    readPartnerPilotSignal(
      JSON.stringify({
        type: 'accor-summary',
        memberId: '3081030012345678',
        balance: 10,
      }),
    ),
    'summary',
  );
  assert.equal(
    readPartnerPilotSignal(
      JSON.stringify({
        type: 'accor-enrichment',
        page: 'loyalty',
        pointsExpiry: { amount: 12450, month: 10, year: 2027 },
        done: true,
      }),
    ),
    'enrichment',
  );
  assert.equal(readPartnerPilotSignal('indigo-verification'), 'verification');
  assert.equal(readPartnerPilotSignal('not-a-signal'), null);
});

test('readAccorEnrichment accepts loyalty-page expiry without requiring a second membership id', () => {
  assert.deepEqual(
    readAccorEnrichment(
      JSON.stringify({
        type: 'accor-enrichment',
        page: 'loyalty',
        pointsExpiry: { amount: 12450, month: 10, year: 2027 },
        done: true,
      }),
    ),
    {
      page: 'loyalty',
      pointsExpiry: { amount: 12450, month: 10, year: 2027 },
      done: true,
    },
  );
  assert.equal(
    readAccorEnrichment(
      JSON.stringify({
        type: 'accor-enrichment',
        page: 'loyalty',
        memberId: 'not-a-member',
        pointsExpiry: { amount: 12450, month: 10, year: 2027 },
        done: true,
      }),
    ),
    null,
  );
});

test('ACCOR_SUMMARY_SCRIPT reads Reward points only and fails closed everywhere else', () => {
  assert.equal(ACCOR_SUMMARY_SCRIPT.includes('.click('), false);
  assert.equal(ACCOR_SUMMARY_SCRIPT.includes('.submit('), false);
  assert.equal(ACCOR_SUMMARY_SCRIPT.includes('document.cookie'), false);
  assert.equal(ACCOR_SUMMARY_SCRIPT.includes('localStorage'), false);
  assert.equal(ACCOR_SUMMARY_SCRIPT.includes('sessionStorage'), false);
  assert.equal(ACCOR_SUMMARY_SCRIPT.includes('fetch('), false);
  assert.equal(ACCOR_SUMMARY_SCRIPT.includes('XMLHttpRequest'), false);
  assert.equal(ACCOR_SUMMARY_SCRIPT.includes('contentDocument'), false);
  assert.equal(ACCOR_SUMMARY_SCRIPT.includes('contentWindow'), false);
  assert.match(
    ACCOR_SUMMARY_SCRIPT,
    /location\.origin !== "https:\/\/all\.accor\.com"/,
  );
  assert.match(ACCOR_SUMMARY_SCRIPT, /window\.top !== window/);
  assert.match(ACCOR_SUMMARY_SCRIPT, /libreMilesAccorPilot/);
  assert.match(ACCOR_SUMMARY_SCRIPT, /libreMilesPartnerHandoff === 'paused'/);
  assert.match(ACCOR_SUMMARY_SCRIPT, /https:\/\/login\.accor\.com/);
  assert.match(ACCOR_SUMMARY_SCRIPT, /https:\/\/api\.accor\.com/);

  assert.deepEqual(
    runAccorScript({
      origin: 'https://evil.example',
      pathname: '/account/index.en.shtml',
      innerText: FULL_ACCOUNT,
    }).messages,
    [],
  );
  assert.deepEqual(
    runAccorScript({
      origin: ACCOR_OFFICIAL_ORIGIN,
      pathname: '/account/index.en.shtml',
      innerText: FULL_ACCOUNT,
      isTopFrame: false,
    }).messages,
    [],
  );
  assert.deepEqual(
    runAccorScript({
      origin: ACCOR_OFFICIAL_ORIGIN,
      pathname: '/account/index.en.shtml',
      innerText: FULL_ACCOUNT,
      handoff: 'paused',
    }).messages,
    [],
  );

  const auth = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/account/index.en.shtml',
    innerText: FULL_ACCOUNT,
    hasAuthInput: true,
  });
  assert.deepEqual(auth.messages, ['accor-verification']);
  assert.equal(auth.handoff, 'paused');

  const loginFrame = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/account/index.en.shtml',
    innerText: FULL_ACCOUNT,
    iframes: [{ src: 'https://login.accor.com/authorize' }],
  });
  assert.deepEqual(loginFrame.messages, ['accor-verification']);
  assert.equal(loginFrame.handoff, 'paused');

  const apiFrame = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/account/index.en.shtml',
    innerText: FULL_ACCOUNT,
    iframes: [{ src: 'https://api.accor.com/customer/v1/me' }],
  });
  assert.deepEqual(apiFrame.messages, ['accor-verification']);

  const hiddenFrame = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/account/index.en.shtml',
    innerText: FULL_ACCOUNT,
    iframes: [{ src: 'https://login.accor.com/authorize', hidden: true }],
  });
  assert.equal(hiddenFrame.messages[0], 'accor-checking');
  assert.ok(hiddenFrame.messages[1]?.startsWith('{'));

  const lookalikeFrame = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/account/index.en.shtml',
    innerText: FULL_ACCOUNT,
    iframes: [{ src: 'https://login.accor.com.evil.example/authorize' }],
  });
  assert.equal(lookalikeFrame.messages[0], 'accor-checking');
  assert.ok(lookalikeFrame.messages[1]?.includes('"balance":12450'));

  assert.deepEqual(
    runAccorScript({
      origin: ACCOR_OFFICIAL_ORIGIN,
      pathname: '/loyalty-program.html',
      innerText: FULL_ACCOUNT,
    }).messages,
    ['accor-verification'],
  );
  assert.deepEqual(
    runAccorScript({
      origin: ACCOR_OFFICIAL_ORIGIN,
      pathname: '/gb/loyalty-program.html',
      innerText: `${FULL_ACCOUNT}\nLog out`,
    }).messages,
    ['accor-signed-in'],
  );
  assert.deepEqual(
    runAccorScript({
      origin: ACCOR_OFFICIAL_ORIGIN,
      pathname: '/',
      innerText: 'Card number\n3081 0300 1234 5678\nLog out',
    }).messages,
    ['accor-signed-in'],
  );
  assert.deepEqual(
    runAccorScript({
      origin: ACCOR_OFFICIAL_ORIGIN,
      pathname: '/',
      innerText: 'Welcome to ALL Accor',
    }).messages,
    ['accor-verification'],
  );

  assert.deepEqual(
    runAccorScript({
      origin: ACCOR_OFFICIAL_ORIGIN,
      pathname: '/account/index.en.shtml',
      innerText: 'Sign in\nCreate an account',
    }).messages,
    ['accor-verification'],
  );

  const statusOnly = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/account/index.en.shtml',
    innerText: [
      'My Account',
      'Card number',
      '3081030012345678',
      'Status points',
      '80,000',
      'Status nights',
      '25',
    ].join('\n'),
  });
  assert.deepEqual(statusOnly.messages, ['accor-checking']);

  const captured = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/account/index.en.shtml',
    innerText: FULL_ACCOUNT,
  });
  assert.equal(captured.messages[0], 'accor-checking');
  assert.deepEqual(readAccorSummary(captured.messages[1]!), {
    memberId: '3081030012345678',
    balance: 12450,
    tier: 'Gold',
    pointsExpiry: { amount: 1200, month: 12, year: 2027 },
  });

  const valueThenLabel = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/fr-fr/my-account/',
    innerText: [
      'My Account',
      'Card number: 3081030099999999',
      '12 450',
      'Reward points',
      '80 000',
      'Status points',
    ].join('\n'),
  });
  assert.deepEqual(readAccorSummary(valueThenLabel.messages[1]!), {
    memberId: '3081030099999999',
    balance: 12450,
  });

  const limitless = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/profile.html',
    innerText: [
      'My profile',
      'ALL card number',
      '3081-0300-2222-3333',
      'My Reward points',
      '500',
      'ALL Limitless',
      '1,200 Reward points will expire on 31 December 2026',
    ].join('\n'),
  });
  assert.deepEqual(readAccorSummary(limitless.messages[1]!), {
    memberId: '3081030022223333',
    balance: 500,
    tier: 'Limitless',
    pointsExpiry: { amount: 1200, month: 12, year: 2026 },
  });

  const ambiguousExpiry = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/en/account/index.en.shtml',
    innerText: [
      'Account summary',
      'Membership number',
      '3081030011111111',
      'Points balance',
      '9,999',
      'Reward points expiring',
      '1,000',
      'in March 2028',
      'Points expiring',
      '2,000',
      'in June 2029',
    ].join('\n'),
  });
  assert.deepEqual(readAccorSummary(ambiguousExpiry.messages[1]!), {
    memberId: '3081030011111111',
    balance: 9999,
  });

  const ambiguousBalance = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/account/index.en.shtml',
    innerText: [
      'My Account',
      'Card number',
      '3081030012345678',
      'Reward points',
      '12,450',
      'Available Reward points',
      '12,000',
    ].join('\n'),
  });
  assert.deepEqual(ambiguousBalance.messages, ['accor-checking']);

  const liveShape = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/account/en/my-loyalty-program',
    innerText: [
      'Your loyalty account',
      'Your rewards',
      'Reward points',
      '75,940',
      'Or 1,480€ discount on your next stay',
      'Valid until 27/10/2027',
      'Card number',
      '3081 0300 0000 0001',
    ].join('\n'),
  });
  assert.equal(liveShape.messages[0], 'accor-checking');
  assert.deepEqual(readAccorSummary(liveShape.messages[1]!), {
    memberId: '3081030000000001',
    balance: 75940,
    pointsExpiry: { amount: 75940, month: 10, year: 2027 },
  });
});

test('Accor primary page keeps membership id and loyalty phase reads Valid until without a card number', () => {
  const informationPage = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/account/en/my-information',
    innerText: [
      'My Account',
      'Card number',
      '3081030012345678',
      'Reward points',
      '12,450',
      'Status Gold',
    ].join('\n'),
  });
  assert.equal(informationPage.messages[0], 'accor-checking');
  assert.deepEqual(readAccorSummary(informationPage.messages[1]!), {
    memberId: '3081030012345678',
    balance: 12450,
  });

  const loyaltyWithoutId = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/account/en/my-loyalty-program',
    phase: 'loyalty',
    innerText: [
      'Your loyalty account',
      'Your rewards',
      'Reward points',
      '12,450',
      'Or 1,480€ discount on your next stay',
      'Valid until 27/10/2027',
    ].join('\n'),
  });
  assert.equal(loyaltyWithoutId.messages[0], 'accor-checking');
  assert.deepEqual(readAccorEnrichment(loyaltyWithoutId.messages[1]!), {
    page: 'loyalty',
    balance: 12450,
    pointsExpiry: { amount: 12450, month: 10, year: 2027 },
    done: true,
  });

  const loyaltyPaused = runAccorScript({
    origin: ACCOR_OFFICIAL_ORIGIN,
    pathname: '/account/en/my-loyalty-program',
    phase: 'loyalty',
    handoff: 'paused',
    innerText: [
      'Your loyalty account',
      'Reward points',
      '12,450',
      'Valid until 27/10/2027',
    ].join('\n'),
  });
  assert.deepEqual(loyaltyPaused.messages, []);
});

test('applyAccorSync creates, updates, caps history, and rejects mismatches', async () => {
  const ownerId = 'owner-1';
  const memberId = '3081030012345678';
  const otherMemberId = '3081030099999999';
  const accorKey = hashKey(ownerId, 'accor', memberId);
  const otherKey = hashKey(ownerId, 'accor', otherMemberId);
  assert.notEqual(accorKey, hashKey(ownerId, 'indigo', memberId));
  assert.notEqual(accorKey, hashKey(ownerId, memberId));
  assert.match(accorKey, /^[a-f0-9]{64}$/);

  let state = createDefaultUserWalletState(ownerId);
  const manual = upsertPersonalAccount(state.personalAccounts, {
    programName: 'Custom Hotel Club',
    providerId: 'custom',
    category: 'other',
    balance: 50000,
    unit: 'points',
    expiryDate: null,
  });
  state = { ...state, personalAccounts: manual.accounts };

  const firstSync = applyAccorSync(
    state,
    accorKey,
    {
      balance: 10000,
      tier: 'Gold',
      pointsExpiry: { amount: 500, month: 6, year: 2027 },
    },
    undefined,
    '2026-12-10T08:00:00.000Z',
  );
  assert.ok(firstSync);
  assert.equal(firstSync.account.id, `accor-${accorKey}`);
  assert.equal(firstSync.account.programName, 'ALL - Accor Live Limitless');
  assert.equal(firstSync.account.providerId, 'accor');
  assert.equal(firstSync.account.category, 'hotel');
  assert.equal(firstSync.account.unit, 'points');
  assert.equal(firstSync.account.statusText, 'Synced from ALL Accor');
  assert.equal(firstSync.account.membershipTier, 'Gold');
  assert.equal(firstSync.account.source, 'synced');
  assert.equal(firstSync.account.lastSyncedAt, '2026-12-10T08:00:00.000Z');
  assert.equal(firstSync.account.updatedAt, '2026-12-10T08:00:00.000Z');
  assert.deepEqual(firstSync.account.history, [10000]);

  const seeded = {
    ...firstSync.state,
    personalAccounts: firstSync.state.personalAccounts.map((account) =>
      account.id === firstSync.account.id
        ? {
            ...account,
            updatedAt: '2026-12-10T08:00:00.000Z',
            lastSyncedAt: '2026-12-09T08:00:00.000Z',
          }
        : account,
    ),
  };
  assert.equal(
    applyAccorSync(
      seeded,
      accorKey,
      { balance: 10500 },
      firstSync.account.id,
      '2026-12-11T09:00:00.000Z',
      { preserveSyncTimestamp: true },
    ),
    null,
  );
  assert.equal(
    applyAccorSync(
      seeded,
      accorKey,
      { balance: 10000 },
      firstSync.account.id,
      '2026-12-11T09:00:00.000Z',
      {
        preserveSyncTimestamp: true,
        expectedLastSyncedAt: '2026-12-08T08:00:00.000Z',
      },
    ),
    null,
  );
  const partialSync = applyAccorSync(
    seeded,
    accorKey,
    {
      balance: 10000,
      tier: 'nope' as 'Gold',
      pointsExpiry: { amount: -5, month: 13, year: 1800 },
    },
    firstSync.account.id,
    '2026-12-11T09:00:00.000Z',
    { preserveSyncTimestamp: true },
  );
  assert.ok(partialSync);
  assert.equal(partialSync.account.balance, 10000);
  assert.equal(partialSync.account.membershipTier, 'Gold');
  assert.deepEqual(partialSync.account.pointsExpiry, {
    amount: 500,
    month: 6,
    year: 2027,
  });
  assert.equal(partialSync.account.lastSyncedAt, '2026-12-09T08:00:00.000Z');
  assert.equal(partialSync.account.updatedAt, '2026-12-10T08:00:00.000Z');
  assert.deepEqual(partialSync.account.history, [10000]);

  const informationOnly = applyAccorSync(
    createDefaultUserWalletState(ownerId),
    accorKey,
    { memberId, balance: 12450, tier: 'Gold' },
    undefined,
    '2026-12-13T08:00:00.000Z',
  );
  assert.ok(informationOnly);
  assert.equal(informationOnly.account.pointsExpiry, undefined);
  const loyaltyExpiry = applyAccorSync(
    informationOnly.state,
    accorKey,
    {
      memberId,
      balance: 12450,
      tier: 'Gold',
      pointsExpiry: { amount: 12450, month: 10, year: 2027 },
    },
    informationOnly.account.id,
    '2026-12-13T08:00:05.000Z',
    { preserveSyncTimestamp: true },
  );
  assert.ok(loyaltyExpiry);
  assert.deepEqual(loyaltyExpiry.account.pointsExpiry, {
    amount: 12450,
    month: 10,
    year: 2027,
  });
  assert.equal(loyaltyExpiry.account.lastSyncedAt, '2026-12-13T08:00:00.000Z');
  assert.equal(loyaltyExpiry.account.membershipId, memberId);

  const refreshed = applyAccorSync(
    partialSync.state,
    accorKey,
    { balance: 11000, tier: 'Platinum' },
    firstSync.account.id,
    '2026-12-12T09:00:00.000Z',
  );
  assert.ok(refreshed);
  assert.equal(refreshed.account.membershipTier, 'Platinum');
  assert.equal(refreshed.account.lastSyncedAt, '2026-12-12T09:00:00.000Z');
  assert.equal(refreshed.account.updatedAt, '2026-12-12T09:00:00.000Z');
  assert.deepEqual(refreshed.account.pointsExpiry, {
    amount: 500,
    month: 6,
    year: 2027,
  });

  let historyState = refreshed.state;
  let latest = refreshed.account;
  for (const balance of [100, 200, 300, 400, 500, 600, 700, 800]) {
    const step = applyAccorSync(
      historyState,
      accorKey,
      { balance },
      latest.id,
      '2026-12-13T00:00:00.000Z',
    );
    assert.ok(step);
    historyState = step.state;
    latest = step.account;
  }
  assert.deepEqual(
    latest.history,
    [10000, 11000, 100, 200, 300, 400, 500, 600, 700, 800],
  );
  assert.deepEqual(
    latest.historyEntries?.map((entry) => entry.balance),
    [10000, 11000, 100, 200, 300, 400, 500, 600, 700, 800],
  );
  const duplicate = applyAccorSync(
    historyState,
    accorKey,
    { balance: 800 },
    latest.id,
    '2026-12-14T00:00:00.000Z',
  );
  assert.ok(duplicate);
  assert.deepEqual(
    duplicate.account.history,
    [10000, 11000, 100, 200, 300, 400, 500, 600, 700, 800, 800],
  );
  assert.deepEqual(
    duplicate.account.historyEntries?.map((entry) => entry.balance),
    [10000, 11000, 100, 200, 300, 400, 500, 600, 700, 800, 800],
  );
  assert.equal(duplicate.account.historyEntries?.at(-1)?.date, '2026-12-14');
  assert.equal(
    duplicate.account.historyEntries?.at(-1)?.syncedAt,
    '2026-12-14T00:00:00.000Z',
  );

  assert.equal(
    applyAccorSync(duplicate.state, otherKey, { balance: 100 }),
    null,
  );
  assert.equal(
    applyAccorSync(
      duplicate.state,
      accorKey,
      { balance: 100 },
      'wrong-account-id',
    ),
    null,
  );
  assert.equal(
    applyAccorSync(state, 'not-a-sha256-hash', { balance: 100 }),
    null,
  );
  assert.equal(
    applyAccorSync(duplicate.state, accorKey, { balance: -1 }),
    null,
  );
  assert.equal(
    applyAccorSync(duplicate.state, accorKey, { balance: 50_000_001 }),
    null,
  );
  assert.equal(
    applyAccorSync(duplicate.state, accorKey, { balance: 12.5 }),
    null,
  );

  const manualLinked = {
    ...duplicate.state,
    personalAccounts: duplicate.state.personalAccounts.map((account) =>
      account.providerId === 'accor'
        ? { ...account, source: 'manual' as const }
        : account,
    ),
  };
  assert.equal(applyAccorSync(manualLinked, accorKey, { balance: 10 }), null);

  const store = createMemoryStore();
  const saved = await saveUserWalletStateWithStore(
    ownerId,
    duplicate.state,
    store,
  );
  assert.equal(saved.ok, true);
  const loaded = await loadUserWalletStateWithStore(ownerId, store);
  assert.equal(loaded.ok, true);
  assert.ok(
    loaded.state.personalAccounts.some(
      (account) =>
        account.providerId === 'accor' &&
        account.source === 'synced' &&
        account.balance === 800,
    ),
  );
  assert.ok(
    loaded.state.personalAccounts.some(
      (account) =>
        account.providerId === 'custom' && account.source === 'manual',
    ),
  );

  const corrupted = {
    ...duplicate.state,
    personalAccounts: duplicate.state.personalAccounts.map((account) =>
      account.providerId === 'accor'
        ? { ...account, syncMemberKey: 'bad-key' }
        : account,
    ),
  };
  await store.setItem(
    `libremiles.wallet.user.v1:${ownerId}`,
    JSON.stringify(corrupted),
  );
  const reloaded = await loadUserWalletStateWithStore(ownerId, store);
  assert.equal(
    reloaded.state.personalAccounts.some(
      (account) => account.providerId === 'accor',
    ),
    false,
  );
  assert.equal(
    reloaded.state.personalAccounts.some(
      (account) => account.providerId === 'custom',
    ),
    true,
  );
});
