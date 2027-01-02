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
  isKrisFlyerDomainUrl,
  isKrisFlyerLoginUrl,
  isKrisFlyerSummaryPath,
  KRISFLYER_ACCOUNT_URL,
  KRISFLYER_OFFICIAL_HOST,
  KRISFLYER_OFFICIAL_ORIGIN,
  KRISFLYER_ROOT_DOMAIN,
  KRISFLYER_SUMMARY_PATH_RE,
  krisflyerDestination,
  krisflyerEntries,
  krisflyerIntegration,
  krisflyerRetryDelay,
  shouldAllowKrisFlyerNavigation,
} from '../loyalty-accounts/singapore-airlines';
import {
  buildKrisFlyerPilotScript,
  KRISFLYER_SUMMARY_SCRIPT,
} from '../loyalty-accounts/singapore-airlines/summaryScript';
import {
  buildKrisFlyerRememberMeScript,
  KRISFLYER_REMEMBER_ME_SCRIPT,
} from '../loyalty-accounts/singapore-airlines/rememberMeScript';
import {
  applyKrisFlyerSync,
  normalizeKrisFlyerTier,
  readKrisFlyerSummary,
  type KrisFlyerTier,
} from '../loyalty-accounts/singapore-airlines/sync';
import { KRISFLYER_TIER_BADGES } from '../loyalty-accounts/singapore-airlines/tiers';
import {
  getPartnerIntegration,
  getProviderAutoSyncStatus,
  resolvePartnerTierBadge,
} from '../loyalty-accounts/registry';
import type { PartnerTierIconKind } from '../loyalty-accounts/types';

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

function runKrisFlyerScript(options: {
  origin: string;
  pathname: string;
  innerText: string;
  frames?: string[];
  hasAuthInput?: boolean;
  isTopFrame?: boolean;
  handoff?: string;
  elapsedMs?: number;
  settleSteps?: number;
}): { messages: string[]; handoff: unknown } {
  const messages: string[] = [];
  const authInput = options.hasAuthInput
    ? {
        closest: () => null,
        getClientRects: () => [{}],
      }
    : null;
  const startedAt = 1_700_000_000_000;
  const elapsedMs = options.elapsedMs ?? 0;
  const frames = options.frames ?? [options.innerText];
  const body = { innerText: frames[0] ?? options.innerText };

  const mockWindow: Record<string, unknown> = {
    ReactNativeWebView: {
      postMessage: (msg: string) => messages.push(msg),
    },
    addEventListener: () => undefined,
    libreMilesPartnerHandoff: options.handoff,
  };
  mockWindow.top = options.isTopFrame === false ? {} : mockWindow;

  let now = startedAt;
  let tick: (() => void) | null = null;
  let firstRead = true;
  let frame = 0;

  const context = vm.createContext({
    URL,
    Date: {
      now() {
        if (firstRead) {
          firstRead = false;
          return startedAt;
        }
        return now;
      },
    },
    location: {
      origin: options.origin,
      pathname: options.pathname,
      href: `${options.origin}${options.pathname}`,
    },
    window: mockWindow,
    document: {
      body,
      querySelectorAll: () => (authInput ? [authInput] : []),
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    setInterval: (fn: () => void) => {
      tick = () => {
        frame += 1;
        body.innerText =
          frames[Math.min(frame, frames.length - 1)] ?? frames[0] ?? '';
        fn();
      };
      return 1;
    },
    clearInterval: () => {
      tick = null;
    },
  });

  now = startedAt + elapsedMs;
  vm.runInContext(KRISFLYER_SUMMARY_SCRIPT, context);
  const settleSteps = options.settleSteps ?? 6;
  const shouldSettle =
    options.settleSteps != null || elapsedMs === 0 || elapsedMs > 6000;
  if ((tick && shouldSettle) || (tick && elapsedMs > 6000)) {
    for (let step = 1; step <= settleSteps && tick; step += 1) {
      now = startedAt + elapsedMs + step * 250;
      (tick as () => void)();
    }
  }
  return { messages, handoff: mockWindow.libreMilesPartnerHandoff };
}

const FULL_ACCOUNT = [
  'Account Summary',
  'KrisFlyer number',
  '8987 0012 34',
  'Elite Gold',
  'KrisFlyer miles',
  '45,200',
  'Elite miles',
  '12,000',
  'PPS Value',
  '500',
  'Reserve Value',
  '90',
  'Miles expiring',
  '1,200',
  'in December 2027',
  'Earn 5,000 bonus miles',
  '12,000 miles to reach Solitaire PPS Club',
].join('\n');

const STATUS_ONLY = [
  'Account Summary',
  'KrisFlyer number',
  '8987001234',
  'Elite Gold',
  'Elite miles',
  '12,000',
  'Elite miles 8,000',
  'PPS Value',
  '500',
  'Reserve Value',
  '90',
  'Milestone',
  '4',
  'Earn',
  '3,000',
  'Bonus',
  '1,000',
  'Upgrade',
  '2,000',
  'Qualify',
  '6',
  'Needed',
  '7',
  'Required',
  '8',
  'Away from',
  '9',
  'To reach',
  '10',
].join('\n');

const TIER_ICONS = new Set<PartnerTierIconKind>([
  'badge-check',
  'feather-wing',
  'crest-star',
  'crown-crest',
  'diamond-crest',
]);

test('KrisFlyer adapter registry, origin gate, and summary route gate fail closed', () => {
  const adapter = getPartnerIntegration('singapore-airlines');
  assert.deepEqual(adapter, krisflyerIntegration);
  assert.equal(adapter?.providerId, 'singapore-airlines');
  assert.equal(adapter?.loginEntry.officialUrl, KRISFLYER_ACCOUNT_URL);
  assert.equal(adapter?.loginEntry.officialHost, KRISFLYER_OFFICIAL_HOST);
  assert.equal(adapter?.automaticSyncAvailable, true);
  assert.equal(adapter?.tierBadges, KRISFLYER_TIER_BADGES);
  assert.doesNotMatch(
    adapter?.loginEntry.accountInstructions ?? '',
    /DOM|markup/i,
  );
  assert.deepEqual(krisflyerEntries, [
    KRISFLYER_ACCOUNT_URL,
    `${KRISFLYER_OFFICIAL_ORIGIN}/`,
  ]);
  assert.deepEqual(getProviderAutoSyncStatus('singapore-airlines'), {
    supported: true,
    label: 'Sync supported',
  });
  assert.equal(krisflyerRetryDelay(-1005, 0, true), 1000);
  assert.equal(krisflyerRetryDelay(-1005, 1, true), null);
  assert.equal(krisflyerRetryDelay(-1005, 0, false), null);
  assert.equal(krisflyerRetryDelay(-1001, 0, true), null);

  assert.equal(
    KRISFLYER_ACCOUNT_URL,
    'https://www.singaporeair.com/krisflyer/account-summary/elite',
  );
  assert.equal(krisflyerDestination(KRISFLYER_ACCOUNT_URL), 'krisflyer');
  assert.equal(
    krisflyerDestination(`${KRISFLYER_OFFICIAL_ORIGIN}/login`),
    'krisflyer',
  );
  assert.equal(
    krisflyerDestination(
      `http://${KRISFLYER_OFFICIAL_HOST}/krisflyer/account-summary/elite`,
    ),
    'blocked',
  );
  assert.equal(
    krisflyerDestination(
      `https://${KRISFLYER_ROOT_DOMAIN}/krisflyer/account-summary/elite`,
    ),
    'blocked',
  );
  assert.equal(
    krisflyerDestination(`https://api.${KRISFLYER_ROOT_DOMAIN}/`),
    'blocked',
  );
  assert.equal(
    krisflyerDestination(`https://${KRISFLYER_OFFICIAL_HOST}.evil.example/`),
    'blocked',
  );
  assert.equal(
    krisflyerDestination(`https://user:pass@${KRISFLYER_OFFICIAL_HOST}/`),
    'blocked',
  );
  assert.equal(
    krisflyerDestination(`https://${KRISFLYER_OFFICIAL_HOST}:8443/`),
    'blocked',
  );
  assert.equal(
    krisflyerDestination('https://evil-singaporeair.com/'),
    'blocked',
  );
  assert.equal(krisflyerDestination('about:blank'), 'blocked');

  assert.equal(isKrisFlyerDomainUrl(`${KRISFLYER_OFFICIAL_ORIGIN}/`), true);
  assert.equal(isKrisFlyerDomainUrl(`https://${KRISFLYER_ROOT_DOMAIN}/`), true);
  assert.equal(
    isKrisFlyerDomainUrl(`https://api.${KRISFLYER_ROOT_DOMAIN}/v1`),
    true,
  );
  assert.equal(
    isKrisFlyerDomainUrl(
      'https://WWW.SINGAPOREAIR.COM/krisflyer/account-summary/elite',
    ),
    true,
  );
  assert.equal(
    isKrisFlyerDomainUrl(`http://${KRISFLYER_OFFICIAL_HOST}/`),
    false,
  );
  assert.equal(
    isKrisFlyerDomainUrl(`https://user:pass@${KRISFLYER_OFFICIAL_HOST}/`),
    false,
  );
  assert.equal(
    isKrisFlyerDomainUrl(`https://${KRISFLYER_OFFICIAL_HOST}:8443/`),
    false,
  );
  assert.equal(isKrisFlyerDomainUrl('https://evil-singaporeair.com/'), false);
  assert.equal(
    isKrisFlyerDomainUrl('https://singaporeair.com.evil.com/'),
    false,
  );
  assert.equal(
    isKrisFlyerDomainUrl('https://www.singaporeair.com.evil.com/'),
    false,
  );
  assert.equal(isKrisFlyerDomainUrl('https://notsingaporeair.com/'), false);
  assert.equal(isKrisFlyerDomainUrl('about:blank'), false);

  assert.equal(
    KRISFLYER_SUMMARY_PATH_RE.test('/krisflyer/account-summary/elite'),
    true,
  );
  assert.equal(isKrisFlyerSummaryPath(KRISFLYER_ACCOUNT_URL), true);
  assert.equal(
    isKrisFlyerSummaryPath(
      `${KRISFLYER_OFFICIAL_ORIGIN}/krisflyer/account-summary/elite?foo=1`,
    ),
    true,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      `${KRISFLYER_OFFICIAL_ORIGIN}/en_SG/krisflyer/account-summary/elite`,
    ),
    true,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      `${KRISFLYER_OFFICIAL_ORIGIN}/en-us/krisflyer/my-account`,
    ),
    true,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      `${KRISFLYER_OFFICIAL_ORIGIN}/en/krisflyer/account/`,
    ),
    true,
  );
  assert.equal(
    isKrisFlyerSummaryPath(`${KRISFLYER_OFFICIAL_ORIGIN}/krisflyer/dashboard`),
    true,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      `${KRISFLYER_OFFICIAL_ORIGIN}/ppsclub-krisflyer/account`,
    ),
    true,
  );
  assert.equal(
    isKrisFlyerSummaryPath(`${KRISFLYER_OFFICIAL_ORIGIN}/my-account`),
    true,
  );
  assert.equal(
    isKrisFlyerSummaryPath(`${KRISFLYER_OFFICIAL_ORIGIN}/account`),
    true,
  );
  assert.equal(
    isKrisFlyerSummaryPath(`${KRISFLYER_OFFICIAL_ORIGIN}/profile.html`),
    true,
  );
  assert.equal(isKrisFlyerSummaryPath(`${KRISFLYER_OFFICIAL_ORIGIN}/`), false);
  assert.equal(
    isKrisFlyerSummaryPath(`${KRISFLYER_OFFICIAL_ORIGIN}/krisflyer`),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(`${KRISFLYER_OFFICIAL_ORIGIN}/krisflyer/benefits`),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(`${KRISFLYER_OFFICIAL_ORIGIN}/login`),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(`${KRISFLYER_OFFICIAL_ORIGIN}/sign-in`),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(`${KRISFLYER_OFFICIAL_ORIGIN}/signin`),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      `${KRISFLYER_OFFICIAL_ORIGIN}/krisflyer/account/login`,
    ),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      `${KRISFLYER_OFFICIAL_ORIGIN}/en-usa/krisflyer/account-summary/elite`,
    ),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      `https://api.${KRISFLYER_ROOT_DOMAIN}/krisflyer/account-summary/elite`,
    ),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      `https://${KRISFLYER_ROOT_DOMAIN}/krisflyer/account-summary/elite`,
    ),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      `https://user:pass@${KRISFLYER_OFFICIAL_HOST}/krisflyer/account-summary/elite`,
    ),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      `https://${KRISFLYER_OFFICIAL_HOST}:8443/krisflyer/account-summary/elite`,
    ),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      `http://${KRISFLYER_OFFICIAL_HOST}/krisflyer/account-summary/elite`,
    ),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      'https://evil-singaporeair.com/krisflyer/account-summary/elite',
    ),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      'https://singaporeair.com.evil.com/krisflyer/account-summary/elite',
    ),
    false,
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      'https://www.singaporeair.com.evil.com/krisflyer/account-summary/elite',
    ),
    false,
  );

  assert.equal(isKrisFlyerLoginUrl(`${KRISFLYER_OFFICIAL_ORIGIN}/login`), true);
  assert.equal(
    isKrisFlyerLoginUrl(
      `${KRISFLYER_OFFICIAL_ORIGIN}/login?returnTo=%2Fkrisflyer`,
    ),
    true,
  );
  assert.equal(
    isKrisFlyerLoginUrl(`${KRISFLYER_OFFICIAL_ORIGIN}/sign-in`),
    true,
  );
  assert.equal(
    isKrisFlyerLoginUrl(`${KRISFLYER_OFFICIAL_ORIGIN}/signin/`),
    true,
  );
  assert.equal(
    isKrisFlyerLoginUrl(`${KRISFLYER_OFFICIAL_ORIGIN}/login.html`),
    true,
  );
  assert.equal(
    isKrisFlyerLoginUrl(`${KRISFLYER_OFFICIAL_ORIGIN}/krisflyer/sign-in/`),
    true,
  );
  assert.equal(
    isKrisFlyerLoginUrl(`https://${KRISFLYER_ROOT_DOMAIN}/login`),
    true,
  );
  assert.equal(
    isKrisFlyerLoginUrl(`https://api.${KRISFLYER_ROOT_DOMAIN}/account/login`),
    true,
  );
  assert.equal(isKrisFlyerLoginUrl(KRISFLYER_ACCOUNT_URL), false);
  assert.equal(
    isKrisFlyerLoginUrl(`${KRISFLYER_OFFICIAL_ORIGIN}/krisflyer/benefits`),
    false,
  );
  assert.equal(
    isKrisFlyerLoginUrl(`http://${KRISFLYER_OFFICIAL_HOST}/login`),
    false,
  );
  assert.equal(
    isKrisFlyerLoginUrl(`https://user:pass@${KRISFLYER_OFFICIAL_HOST}/login`),
    false,
  );
  assert.equal(
    isKrisFlyerLoginUrl(`https://${KRISFLYER_OFFICIAL_HOST}:8443/login`),
    false,
  );
  assert.equal(
    isKrisFlyerLoginUrl('https://evil-singaporeair.com/login'),
    false,
  );
  assert.equal(
    isKrisFlyerLoginUrl('https://singaporeair.com.evil.com/login'),
    false,
  );
  assert.equal(
    isKrisFlyerLoginUrl('https://www.singaporeair.com.evil.com/sign-in'),
    false,
  );
});

test('shouldAllowKrisFlyerNavigation allows Singapore Airlines domains and rejects lookalikes', () => {
  assert.deepEqual(
    shouldAllowKrisFlyerNavigation(KRISFLYER_ACCOUNT_URL, true),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(
    shouldAllowKrisFlyerNavigation(`${KRISFLYER_OFFICIAL_ORIGIN}/`, false),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(
    shouldAllowKrisFlyerNavigation(`${KRISFLYER_OFFICIAL_ORIGIN}/login`, true),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.equal(
    shouldAllowKrisFlyerNavigation(`https://${KRISFLYER_ROOT_DOMAIN}/`, true)
      .allow,
    true,
  );
  assert.equal(
    shouldAllowKrisFlyerNavigation(
      `https://api.${KRISFLYER_ROOT_DOMAIN}/customer/v1`,
      false,
    ).allow,
    true,
  );
  assert.equal(
    shouldAllowKrisFlyerNavigation(
      `https://api.${KRISFLYER_ROOT_DOMAIN}/customer/v1`,
      true,
    ).blockedTopFrame,
    false,
  );
  assert.equal(
    krisflyerDestination(`https://api.${KRISFLYER_ROOT_DOMAIN}/customer/v1`),
    'blocked',
  );
  assert.equal(
    isKrisFlyerSummaryPath(
      `https://api.${KRISFLYER_ROOT_DOMAIN}/krisflyer/account-summary/elite`,
    ),
    false,
  );

  assert.equal(
    shouldAllowKrisFlyerNavigation(
      'https://user:pass@www.singaporeair.com/',
      true,
    ).allow,
    false,
  );
  assert.equal(
    shouldAllowKrisFlyerNavigation('https://www.singaporeair.com:8443/', true)
      .allow,
    false,
  );
  assert.equal(
    shouldAllowKrisFlyerNavigation('https://evil-singaporeair.com/', true)
      .blockedTopFrame,
    true,
  );
  assert.equal(
    shouldAllowKrisFlyerNavigation('https://singaporeair.com.evil.com/', true)
      .blockedTopFrame,
    true,
  );
  assert.equal(
    shouldAllowKrisFlyerNavigation(
      'https://www.singaporeair.com.evil.com/',
      false,
    ).allow,
    false,
  );
  assert.equal(
    shouldAllowKrisFlyerNavigation('https://notsingaporeair.com/', true).allow,
    false,
  );

  assert.deepEqual(shouldAllowKrisFlyerNavigation('about:blank', false), {
    allow: true,
    blockedTopFrame: false,
  });
  assert.equal(krisflyerDestination('about:blank'), 'blocked');
  assert.equal(isKrisFlyerSummaryPath('about:blank'), false);
  assert.deepEqual(shouldAllowKrisFlyerNavigation('about:blank', true), {
    allow: false,
    blockedTopFrame: false,
  });

  assert.deepEqual(
    shouldAllowKrisFlyerNavigation('https://accounts.google.com/signin', true),
    {
      allow: false,
      blockedTopFrame: true,
    },
  );
  assert.deepEqual(
    shouldAllowKrisFlyerNavigation('https://accounts.google.com/signin', false),
    {
      allow: false,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(shouldAllowKrisFlyerNavigation('about:srcdoc', true), {
    allow: false,
    blockedTopFrame: true,
  });
});

test('KrisFlyer tier badges resolve every KrisFlyer tier in both themes with fallback', () => {
  assert.deepEqual(Object.keys(KRISFLYER_TIER_BADGES).sort(), [
    'elite gold',
    'elite silver',
    'krisflyer',
    'pps club',
    'solitaire pps club',
  ]);

  for (const [raw, expected, icon] of [
    ['KrisFlyer', 'KrisFlyer', 'badge-check'],
    ['krisflyer', 'KrisFlyer', 'badge-check'],
    ['KrisFlyer Member', 'KrisFlyer', 'badge-check'],
    ['Elite Silver', 'Elite Silver', 'crest-star'],
    ['KrisFlyer Elite Silver', 'Elite Silver', 'crest-star'],
    ['Elite Silver Status', 'Elite Silver', 'crest-star'],
    ['elite gold tier', 'Elite Gold', 'crown-crest'],
    ['KrisFlyer Elite Gold Member', 'Elite Gold', 'crown-crest'],
    ['PPS Club', 'PPS Club', 'feather-wing'],
    ['KrisFlyer PPS Club Member', 'PPS Club', 'feather-wing'],
    ['PPS Club Tier', 'PPS Club', 'feather-wing'],
    ['Solitaire PPS Club', 'Solitaire PPS Club', 'diamond-crest'],
    [
      'KrisFlyer Solitaire PPS Club Status',
      'Solitaire PPS Club',
      'diamond-crest',
    ],
  ] as const) {
    assert.equal(normalizeKrisFlyerTier(raw), expected);
    const light = resolvePartnerTierBadge(
      'singapore-airlines',
      expected,
      'light',
    );
    const dark = resolvePartnerTierBadge(
      'singapore-airlines',
      expected,
      'dark',
    );
    assert.equal(light?.label, expected);
    assert.equal(light?.known, true);
    assert.equal(light?.icon, icon);
    assert.ok(light?.colors);
    assert.equal(dark?.label, expected);
    assert.equal(dark?.known, true);
    assert.ok(dark?.colors);
    assert.notEqual(light?.colors?.bg, dark?.colors?.bg);
    assert.ok(TIER_ICONS.has(light?.icon ?? 'badge-check'));
  }

  assert.equal(normalizeKrisFlyerTier('Gold'), undefined);
  assert.equal(normalizeKrisFlyerTier('PPS'), undefined);
  assert.equal(normalizeKrisFlyerTier('Blu 1'), undefined);
  assert.equal(normalizeKrisFlyerTier('Classic'), undefined);
  assert.equal(normalizeKrisFlyerTier(12), undefined);
  assert.equal(normalizeKrisFlyerTier(''), undefined);
  const unknown = resolvePartnerTierBadge(
    'singapore-airlines',
    'Infinite',
    'light',
  );
  assert.equal(unknown?.label, 'Infinite');
  assert.equal(unknown?.known, false);
  assert.equal(unknown?.colors, null);
  assert.equal(unknown?.icon, 'badge-check');
  assert.equal(
    resolvePartnerTierBadge('singapore-airlines', '   ', 'dark'),
    null,
  );
  assert.equal(
    resolvePartnerTierBadge('singapore-airlines', null, 'light'),
    null,
  );
});

test('readKrisFlyerSummary validates strict schema bounds and normalizes tier and expiry', () => {
  const valid = readKrisFlyerSummary(
    JSON.stringify({
      type: 'krisflyer-summary',
      memberId: '8987001234',
      balance: 45200,
      tier: 'KrisFlyer Elite Gold Member',
      pointsExpiry: { amount: 1200, month: 12, year: 2027 },
    }),
  );
  assert.deepEqual(valid, {
    memberId: '8987001234',
    balance: 45200,
    tier: 'Elite Gold',
    pointsExpiry: { amount: 1200, month: 12, year: 2027 },
  });

  assert.deepEqual(
    readKrisFlyerSummary(
      JSON.stringify({
        type: 'krisflyer-summary',
        memberId: '8123456789',
        balance: 0,
        tier: 'KrisFlyer',
      }),
    ),
    { memberId: '8123456789', balance: 0, tier: 'KrisFlyer' },
  );
  assert.deepEqual(
    readKrisFlyerSummary(
      JSON.stringify({
        type: 'krisflyer-summary',
        memberId: '8123456789',
        balance: 10,
        tier: 'Solitaire PPS Club',
      }),
    ),
    { memberId: '8123456789', balance: 10, tier: 'Solitaire PPS Club' },
  );

  const droppedExpiry = readKrisFlyerSummary(
    JSON.stringify({
      type: 'krisflyer-summary',
      memberId: '8987001234',
      balance: 10,
      tier: 'nope',
      pointsExpiry: { amount: -1, month: 13, year: 1999 },
    }),
  );
  assert.deepEqual(droppedExpiry, { memberId: '8987001234', balance: 10 });

  assert.equal(
    readKrisFlyerSummary(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '8987001234',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readKrisFlyerSummary(
      JSON.stringify({
        type: 'krisflyer-summary',
        memberId: '8987 0012 34',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readKrisFlyerSummary(
      JSON.stringify({
        type: 'krisflyer-summary',
        memberId: '8987-0012-34',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readKrisFlyerSummary(
      JSON.stringify({
        type: 'krisflyer-summary',
        memberId: '898700123',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readKrisFlyerSummary(
      JSON.stringify({
        type: 'krisflyer-summary',
        memberId: '89870012345',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readKrisFlyerSummary(
      JSON.stringify({
        type: 'krisflyer-summary',
        memberId: '8987001234',
        balance: -1,
      }),
    ),
    null,
  );
  assert.equal(
    readKrisFlyerSummary(
      JSON.stringify({
        type: 'krisflyer-summary',
        memberId: '8987001234',
        balance: 50_000_001,
      }),
    ),
    null,
  );
  assert.equal(
    readKrisFlyerSummary(
      JSON.stringify({
        type: 'krisflyer-summary',
        memberId: '8987001234',
        balance: 12.5,
      }),
    ),
    null,
  );
  assert.equal(
    readKrisFlyerSummary(
      JSON.stringify({
        type: 'krisflyer-summary',
        memberId: '8987001234',
        balance: '12',
      }),
    ),
    null,
  );
  assert.equal(readKrisFlyerSummary('x'.repeat(513)), null);
  assert.equal(readKrisFlyerSummary('not-json'), null);
});

test('readPartnerPilotSignal recognizes KrisFlyer handoff stages and summaries', () => {
  assert.equal(
    readPartnerPilotSignal('krisflyer-verification'),
    'verification',
  );
  assert.equal(readPartnerPilotSignal('krisflyer-signed-in'), 'signed-in');
  assert.equal(readPartnerPilotSignal('krisflyer-checking'), 'checking');
  assert.equal(
    readPartnerPilotSignal('krisflyer-summary-unavailable'),
    'unavailable',
  );
  assert.equal(
    readPartnerPilotSignal(
      JSON.stringify({
        type: 'krisflyer-summary',
        memberId: '8987001234',
        balance: 10,
      }),
    ),
    'summary',
  );
  assert.equal(readPartnerPilotSignal('marriott-verification'), 'verification');
  assert.equal(readPartnerPilotSignal('not-a-signal'), null);
});

test('KRISFLYER_SUMMARY_SCRIPT reads redeemable KrisFlyer miles only and fails closed everywhere else', () => {
  assert.equal(KRISFLYER_SUMMARY_SCRIPT, buildKrisFlyerPilotScript());
  assert.match(
    buildKrisFlyerPilotScript('https://example.test'),
    /location\.origin !== "https:\/\/example\.test"/,
  );
  assert.equal(KRISFLYER_SUMMARY_SCRIPT.includes('.click('), false);
  assert.equal(KRISFLYER_SUMMARY_SCRIPT.includes('.submit('), false);
  assert.equal(KRISFLYER_SUMMARY_SCRIPT.includes('document.cookie'), false);
  assert.equal(KRISFLYER_SUMMARY_SCRIPT.includes('localStorage'), false);
  assert.equal(KRISFLYER_SUMMARY_SCRIPT.includes('sessionStorage'), false);
  assert.equal(KRISFLYER_SUMMARY_SCRIPT.includes('fetch('), false);
  assert.equal(KRISFLYER_SUMMARY_SCRIPT.includes('XMLHttpRequest'), false);
  assert.equal(KRISFLYER_SUMMARY_SCRIPT.includes('contentDocument'), false);
  assert.equal(KRISFLYER_SUMMARY_SCRIPT.includes('contentWindow'), false);
  assert.match(
    KRISFLYER_SUMMARY_SCRIPT,
    /location\.origin !== "https:\/\/www\.singaporeair\.com"/,
  );
  assert.match(KRISFLYER_SUMMARY_SCRIPT, /window\.top !== window/);
  assert.match(KRISFLYER_SUMMARY_SCRIPT, /libreMilesKrisFlyerPilot/);
  assert.match(
    KRISFLYER_SUMMARY_SCRIPT,
    /libreMilesPartnerHandoff === 'paused'/,
  );
  assert.match(KRISFLYER_SUMMARY_SCRIPT, /login\|sign-in\|signin/);
  assert.match(
    KRISFLYER_SUMMARY_SCRIPT,
    /krisflyer\\\/\(\?:account-summary\|my-account\|account\|dashboard\)/,
  );
  assert.match(KRISFLYER_SUMMARY_SCRIPT, /MEMBER_ID_RE = \/\^\\d\{10\}\$\//);
  assert.match(KRISFLYER_SUMMARY_SCRIPT, /startedAt/);
  assert.match(KRISFLYER_SUMMARY_SCRIPT, /> 6000/);
  assert.match(KRISFLYER_SUMMARY_SCRIPT, /1250/);
  assert.match(KRISFLYER_SUMMARY_SCRIPT, /3000/);
  assert.match(KRISFLYER_SUMMARY_SCRIPT, /elite\\s\+miles/);
  assert.match(KRISFLYER_SUMMARY_SCRIPT, /pps\\s\+value/);

  assert.deepEqual(
    runKrisFlyerScript({
      origin: 'https://evil-singaporeair.com',
      pathname: '/krisflyer/account-summary/elite',
      innerText: FULL_ACCOUNT,
    }).messages,
    [],
  );
  assert.deepEqual(
    runKrisFlyerScript({
      origin: 'https://www.singaporeair.com.evil.com',
      pathname: '/krisflyer/account-summary/elite',
      innerText: FULL_ACCOUNT,
    }).messages,
    [],
  );
  assert.deepEqual(
    runKrisFlyerScript({
      origin: KRISFLYER_OFFICIAL_ORIGIN,
      pathname: '/krisflyer/account-summary/elite',
      innerText: FULL_ACCOUNT,
      isTopFrame: false,
    }).messages,
    [],
  );
  assert.deepEqual(
    runKrisFlyerScript({
      origin: KRISFLYER_OFFICIAL_ORIGIN,
      pathname: '/krisflyer/account-summary/elite',
      innerText: FULL_ACCOUNT,
      handoff: 'paused',
    }).messages,
    [],
  );

  const auth = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: FULL_ACCOUNT,
    hasAuthInput: true,
  });
  assert.deepEqual(auth.messages, ['krisflyer-verification']);
  assert.equal(auth.handoff, 'paused');

  const signIn = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/login',
    innerText: FULL_ACCOUNT,
  });
  assert.deepEqual(signIn.messages, ['krisflyer-verification']);
  assert.equal(signIn.handoff, 'paused');

  const signInPath = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/sign-in',
    innerText: FULL_ACCOUNT,
  });
  assert.deepEqual(signInPath.messages, ['krisflyer-verification']);
  assert.equal(signInPath.handoff, 'paused');

  const loading = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: 'Loading your account',
    elapsedMs: 0,
  });
  assert.deepEqual(loading.messages, ['krisflyer-checking']);
  assert.notEqual(loading.handoff, 'paused');

  const graceBoundary = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/en_SG/krisflyer/account-summary/elite',
    innerText: 'Loading your account',
    elapsedMs: 6000,
  });
  assert.deepEqual(graceBoundary.messages, ['krisflyer-checking']);
  assert.notEqual(graceBoundary.handoff, 'paused');

  const timedOut = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: 'Loading your account',
    elapsedMs: 6001,
  });
  assert.deepEqual(timedOut.messages, ['krisflyer-verification']);
  assert.equal(timedOut.handoff, 'paused');

  assert.deepEqual(
    runKrisFlyerScript({
      origin: KRISFLYER_OFFICIAL_ORIGIN,
      pathname: '/krisflyer/benefits',
      innerText: FULL_ACCOUNT,
    }).messages,
    ['krisflyer-verification'],
  );
  assert.deepEqual(
    runKrisFlyerScript({
      origin: KRISFLYER_OFFICIAL_ORIGIN,
      pathname: '/en-usa/krisflyer/account-summary/elite',
      innerText: FULL_ACCOUNT,
    }).messages,
    ['krisflyer-verification'],
  );
  assert.deepEqual(
    runKrisFlyerScript({
      origin: KRISFLYER_OFFICIAL_ORIGIN,
      pathname: '/',
      innerText: 'KrisFlyer number\n8987001234\nLog out',
    }).messages,
    ['krisflyer-signed-in'],
  );
  assert.deepEqual(
    runKrisFlyerScript({
      origin: KRISFLYER_OFFICIAL_ORIGIN,
      pathname: '/',
      innerText: 'Welcome to Singapore Airlines',
    }).messages,
    ['krisflyer-verification'],
  );
  assert.deepEqual(
    runKrisFlyerScript({
      origin: KRISFLYER_OFFICIAL_ORIGIN,
      pathname: '/krisflyer/account-summary/elite',
      innerText: 'Sign in\nCreate an account',
    }).messages,
    ['krisflyer-verification'],
  );

  const statusOnly = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: STATUS_ONLY,
    elapsedMs: 9000,
  });
  assert.deepEqual(statusOnly.messages, ['krisflyer-checking']);

  const early = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: FULL_ACCOUNT,
    elapsedMs: 9000,
    settleSteps: 4,
  });
  assert.deepEqual(early.messages, ['krisflyer-checking']);

  const captured = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: FULL_ACCOUNT,
    elapsedMs: 9000,
    settleSteps: 5,
  });
  assert.equal(captured.messages[0], 'krisflyer-checking');
  assert.deepEqual(readKrisFlyerSummary(captured.messages[1]!), {
    memberId: '8987001234',
    balance: 45200,
    tier: 'Elite Gold',
    pointsExpiry: { amount: 1200, month: 12, year: 2027 },
  });

  const zeroEarly = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: FULL_ACCOUNT.replace('45,200', '0'),
    elapsedMs: 9000,
    settleSteps: 11,
  });
  assert.deepEqual(zeroEarly.messages, ['krisflyer-checking']);

  const zeroReady = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: FULL_ACCOUNT.replace('45,200', '0'),
    elapsedMs: 9000,
    settleSteps: 12,
  });
  assert.equal(readKrisFlyerSummary(zeroReady.messages[1]!)?.balance, 0);
  assert.equal(
    readKrisFlyerSummary(zeroReady.messages[1]!)?.tier,
    'Elite Gold',
  );

  const flashText = FULL_ACCOUNT.replace('45,200', '1,000');
  const animating = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: flashText,
    frames: [flashText, flashText, flashText, FULL_ACCOUNT],
    elapsedMs: 9000,
    settleSteps: 6,
  });
  assert.deepEqual(animating.messages, ['krisflyer-checking']);

  const settled = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: flashText,
    frames: [flashText, flashText, flashText, FULL_ACCOUNT],
    elapsedMs: 9000,
    settleSteps: 8,
  });
  assert.equal(readKrisFlyerSummary(settled.messages[1]!)?.balance, 45200);
  assert.equal(
    settled.messages.some((message) => message.includes('"balance":1000')),
    false,
  );

  const availableMiles = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/en-us/krisflyer/my-account',
    innerText: [
      'My Account',
      'KrisFlyer number',
      '8123456789',
      'Available miles: 500',
      'Solitaire PPS Club',
      '1,200 miles will expire on 31 December 2026',
      'Elite miles',
      '40',
    ].join('\n'),
    elapsedMs: 9000,
  });
  assert.deepEqual(readKrisFlyerSummary(availableMiles.messages[1]!), {
    memberId: '8123456789',
    balance: 500,
    tier: 'Solitaire PPS Club',
    pointsExpiry: { amount: 1200, month: 12, year: 2026 },
  });

  const valueThenLabel = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/ppsclub-krisflyer/account',
    innerText: [
      'Account Summary',
      'Member Number: 8987-0012-34',
      '45 200',
      'Miles balance',
      '80',
      'PPS Value',
    ].join('\n'),
    elapsedMs: 9000,
  });
  assert.deepEqual(readKrisFlyerSummary(valueThenLabel.messages[1]!), {
    memberId: '8987001234',
    balance: 45200,
  });

  const suffixAndCardTier = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/dashboard',
    innerText: [
      'Dashboard',
      'Elite Silver',
      '8987001234',
      '45,200 KrisFlyer miles',
      'Total miles',
      '45,200',
      'Current KrisFlyer tier',
      'PPS Club',
    ].join('\n'),
    elapsedMs: 9000,
  });
  assert.deepEqual(readKrisFlyerSummary(suffixAndCardTier.messages[1]!), {
    memberId: '8987001234',
    balance: 45200,
    tier: 'Elite Silver',
  });

  const ambiguousExpiry = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: [
      'Account Summary',
      'KrisFlyer number',
      '8123456789',
      'Total miles',
      '9,999',
      'Miles expiring',
      '1,000',
      'in March 2028',
      'Miles expire',
      '2,000',
      'in June 2029',
    ].join('\n'),
    elapsedMs: 9000,
  });
  assert.deepEqual(readKrisFlyerSummary(ambiguousExpiry.messages[1]!), {
    memberId: '8123456789',
    balance: 9999,
  });

  const ambiguousBalance = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: [
      'Account Summary',
      'KrisFlyer number',
      '8987001234',
      'KrisFlyer miles',
      '45,200',
      'Available miles',
      '40,000',
    ].join('\n'),
    elapsedMs: 9000,
  });
  assert.deepEqual(ambiguousBalance.messages, ['krisflyer-checking']);
});

test('applyKrisFlyerSync creates, updates, caps history, persists membershipId, and rejects mismatches', async () => {
  const ownerId = 'owner-1';
  const memberId = '8987001234';
  const otherMemberId = '8123456789';
  const krisflyerKey = hashKey(ownerId, 'singapore-airlines', memberId);
  const otherKey = hashKey(ownerId, 'singapore-airlines', otherMemberId);
  assert.notEqual(krisflyerKey, hashKey(ownerId, 'marriott', memberId));
  assert.notEqual(krisflyerKey, hashKey(ownerId, 'indigo', memberId));
  assert.notEqual(krisflyerKey, hashKey(ownerId, memberId));
  assert.match(krisflyerKey, /^[a-f0-9]{64}$/);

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

  const firstSync = applyKrisFlyerSync(
    state,
    krisflyerKey,
    {
      memberId,
      balance: 10000,
      tier: 'Elite Gold' as KrisFlyerTier,
      pointsExpiry: { amount: 500, month: 6, year: 2027 },
    },
    undefined,
    '2026-12-10T08:00:00.000Z',
  );
  assert.ok(firstSync);
  assert.equal(firstSync.account.id, `singapore-airlines-${krisflyerKey}`);
  assert.equal(firstSync.account.programName, 'Singapore KrisFlyer');
  assert.equal(firstSync.account.providerId, 'singapore-airlines');
  assert.equal(firstSync.account.category, 'airline');
  assert.equal(firstSync.account.unit, 'miles');
  assert.equal(firstSync.account.statusText, 'Synced from Singapore KrisFlyer');
  assert.equal(firstSync.account.membershipId, memberId);
  assert.equal(firstSync.account.membershipTier, 'Elite Gold');
  assert.equal(firstSync.account.source, 'synced');
  assert.equal(firstSync.account.lastSyncedAt, '2026-12-10T08:00:00.000Z');
  assert.equal(firstSync.account.updatedAt, '2026-12-10T08:00:00.000Z');
  assert.deepEqual(firstSync.account.history, [10000]);
  assert.deepEqual(firstSync.account.pointsExpiry, {
    amount: 500,
    month: 6,
    year: 2027,
  });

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
  const partialSync = applyKrisFlyerSync(
    seeded,
    krisflyerKey,
    {
      balance: 10500,
      tier: 'nope' as KrisFlyerTier,
      pointsExpiry: { amount: -5, month: 13, year: 1800 },
    },
    firstSync.account.id,
    '2026-12-11T09:00:00.000Z',
    { preserveSyncTimestamp: true },
  );
  assert.ok(partialSync);
  assert.equal(partialSync.account.balance, 10500);
  assert.equal(partialSync.account.membershipId, memberId);
  assert.equal(partialSync.account.membershipTier, 'Elite Gold');
  assert.deepEqual(partialSync.account.pointsExpiry, {
    amount: 500,
    month: 6,
    year: 2027,
  });
  assert.equal(partialSync.account.lastSyncedAt, '2026-12-09T08:00:00.000Z');
  assert.equal(partialSync.account.updatedAt, '2026-12-10T08:00:00.000Z');
  assert.deepEqual(partialSync.account.history, [10000, 10500]);

  const spacedId = applyKrisFlyerSync(
    partialSync.state,
    krisflyerKey,
    { balance: 10500, memberId: '8987 0012 34' },
    firstSync.account.id,
    '2026-12-11T10:00:00.000Z',
    { preserveSyncTimestamp: true },
  );
  assert.ok(spacedId);
  assert.equal(spacedId.account.membershipId, memberId);
  assert.equal(spacedId.account.lastSyncedAt, '2026-12-09T08:00:00.000Z');

  const trimmedId = applyKrisFlyerSync(
    spacedId.state,
    krisflyerKey,
    { balance: 10600, memberId: ' 8987001234 ' },
    firstSync.account.id,
    '2026-12-11T11:00:00.000Z',
  );
  assert.ok(trimmedId);
  assert.equal(trimmedId.account.membershipId, memberId);

  const refreshed = applyKrisFlyerSync(
    trimmedId.state,
    krisflyerKey,
    {
      balance: 11000,
      tier: 'KrisFlyer Solitaire PPS Club Status' as KrisFlyerTier,
    },
    firstSync.account.id,
    '2026-12-12T09:00:00.000Z',
  );
  assert.ok(refreshed);
  assert.equal(refreshed.account.membershipTier, 'Solitaire PPS Club');
  assert.equal(refreshed.account.membershipId, memberId);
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
    const step = applyKrisFlyerSync(
      historyState,
      krisflyerKey,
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
    [10000, 10500, 10600, 11000, 100, 200, 300, 400, 500, 600, 700, 800],
  );
  assert.equal(latest.membershipId, memberId);
  assert.deepEqual(
    latest.historyEntries?.map((entry) => entry.balance),
    [10000, 10500, 10600, 11000, 100, 200, 300, 400, 500, 600, 700, 800],
  );
  const duplicate = applyKrisFlyerSync(
    historyState,
    krisflyerKey,
    { balance: 800 },
    latest.id,
    '2026-12-14T00:00:00.000Z',
  );
  assert.ok(duplicate);
  assert.deepEqual(
    duplicate.account.history,
    [10000, 10500, 10600, 11000, 100, 200, 300, 400, 500, 600, 700, 800, 800],
  );
  assert.deepEqual(
    duplicate.account.historyEntries?.map((entry) => entry.balance),
    [10000, 10500, 10600, 11000, 100, 200, 300, 400, 500, 600, 700, 800, 800],
  );
  assert.equal(duplicate.account.historyEntries?.at(-1)?.date, '2026-12-14');
  assert.equal(
    duplicate.account.historyEntries?.at(-1)?.syncedAt,
    '2026-12-14T00:00:00.000Z',
  );
  assert.equal(duplicate.account.membershipId, memberId);

  assert.equal(
    applyKrisFlyerSync(duplicate.state, otherKey, {
      balance: 100,
      memberId: otherMemberId,
    }),
    null,
  );
  assert.equal(
    applyKrisFlyerSync(
      duplicate.state,
      krisflyerKey,
      { balance: 100 },
      'wrong-account-id',
    ),
    null,
  );
  assert.equal(
    applyKrisFlyerSync(state, 'not-a-sha256-hash', { balance: 100 }),
    null,
  );
  assert.equal(
    applyKrisFlyerSync(duplicate.state, krisflyerKey, { balance: -1 }),
    null,
  );
  assert.equal(
    applyKrisFlyerSync(duplicate.state, krisflyerKey, { balance: 50_000_001 }),
    null,
  );
  assert.equal(
    applyKrisFlyerSync(duplicate.state, krisflyerKey, { balance: 12.5 }),
    null,
  );

  const manualLinked = {
    ...duplicate.state,
    personalAccounts: duplicate.state.personalAccounts.map((account) =>
      account.providerId === 'singapore-airlines'
        ? { ...account, source: 'manual' as const }
        : account,
    ),
  };
  assert.equal(
    applyKrisFlyerSync(manualLinked, krisflyerKey, { balance: 10 }),
    null,
  );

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
        account.providerId === 'singapore-airlines' &&
        account.source === 'synced' &&
        account.balance === 800 &&
        account.membershipId === memberId,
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
      account.providerId === 'singapore-airlines'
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
      (account) => account.providerId === 'singapore-airlines',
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

test('KrisFlyer script parses compact KRISFLYER member header and ignores Qualify for target tier', () => {
  const compactPage = [
    'Singapore Airlines HomeAP',
    'Toggle Menu',
    'KRISFLYER 8987001234',
    '0 KrisFlyer Miles',
    '>',
    'Account Summary',
    'Elite Qualification',
    'PPS Club Qualification',
    'Qualify for',
    'Elite Silver',
    '0',
    'Elite miles',
    'View tier benefits',
    'Elite miles earned:',
    'Flight',
    '0',
    'Non-flight',
    '0 / 5,000',
  ].join('\n');

  const run = runKrisFlyerScript({
    origin: KRISFLYER_OFFICIAL_ORIGIN,
    pathname: '/krisflyer/account-summary/elite',
    innerText: compactPage,
    settleSteps: 14,
  });

  const payload = run.messages[run.messages.length - 1] ?? '';
  const parsed = readKrisFlyerSummary(payload);
  assert.ok(
    parsed,
    `expected summary message, got: ${JSON.stringify(run.messages)}`,
  );
  assert.deepEqual(parsed, {
    memberId: '8987001234',
    balance: 0,
    tier: 'KrisFlyer',
  });
});

function runKrisFlyerRememberMeScript(options: {
  origin?: string;
  pathname?: string;
  isTopFrame?: boolean;
  handoff?: string;
  checked?: boolean;
  includePassword?: boolean;
  includeRememberMe?: boolean;
  rememberId?: string;
  rememberLabel?: string;
  settleSteps?: number;
  resetAfterFirstClick?: boolean;
  memberClearsDuringSettle?: boolean;
}): {
  checked: boolean;
  clicks: number;
  submits: number;
  passwordReads: number;
} {
  let checked = options.checked ?? false;
  let clicks = 0;
  let submits = 0;
  let passwordReads = 0;
  let now = 1_700_000_000_000;
  const rememberId = options.rememberId ?? 'rememberme';
  const rememberLabel = options.rememberLabel ?? 'Remember Me';
  const includeRememberMe = options.includeRememberMe ?? true;
  const includePassword = options.includePassword ?? true;

  const password = {
    type: 'password',
    closest: () => null,
    getClientRects: () => [{}],
    get value() {
      passwordReads += 1;
      return 'secret';
    },
  };
  const checkbox = {
    id: rememberId,
    type: 'checkbox',
    name: 'rememberme',
    closest: () => null,
    getClientRects: () => [{}],
    matches: (selector: string) => selector === 'input[type="checkbox"]',
    get checked() {
      return checked;
    },
    set checked(next: boolean) {
      checked = next;
    },
    click() {
      clicks += 1;
      checked = !checked;
      if (options.resetAfterFirstClick && clicks === 1) checked = false;
    },
  };
  const label = {
    textContent: rememberLabel,
    getAttribute: (name: string) => (name === 'for' ? rememberId : null),
    querySelector: () => null,
    closest: () => null,
    getClientRects: () => [{}],
  };
  const form = {
    submit() {
      submits += 1;
    },
  };

  const mockWindow: Record<string, unknown> = {
    addEventListener: () => undefined,
    libreMilesPartnerHandoff: options.handoff ?? 'paused',
  };
  mockWindow.top = options.isTopFrame === false ? {} : mockWindow;

  let tick: (() => void) | null = null;
  let onChange:
    | ((event: { isTrusted: boolean; target: typeof checkbox }) => void)
    | undefined;
  const context = vm.createContext({
    Date: { now: () => now },
    location: {
      origin: options.origin ?? KRISFLYER_OFFICIAL_ORIGIN,
      pathname: options.pathname ?? '/customer-login',
    },
    window: mockWindow,
    document: {
      body: {},
      addEventListener: (_name: string, listener: typeof onChange) => {
        onChange = listener;
      },
      removeEventListener: () => {
        onChange = undefined;
      },
      getElementById: (id: string) =>
        includeRememberMe && id === rememberId ? checkbox : null,
      querySelector: (selector: string) => {
        if (selector === 'input[type="password"]')
          return includePassword ? password : null;
        if (selector === 'form') return form;
        return null;
      },
      querySelectorAll: (selector: string) => {
        if (selector === 'label') return includeRememberMe ? [label] : [];
        if (selector === 'input[type="checkbox"]')
          return includeRememberMe ? [checkbox] : [];
        return [];
      },
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    setInterval: (fn: () => void) => {
      tick = fn;
      return 1;
    },
    clearInterval: () => {
      tick = null;
    },
  });

  vm.runInContext(KRISFLYER_REMEMBER_ME_SCRIPT, context);
  if (options.memberClearsDuringSettle) {
    checkbox.checked = false;
    onChange?.({ isTrusted: true, target: checkbox });
  }
  const settleSteps = options.settleSteps ?? 10;
  for (let step = 0; step < settleSteps && tick; step += 1) {
    now += 250;
    (tick as () => void)();
  }
  return { checked, clicks, submits, passwordReads };
}

test('Remember Me stops retrying when the member clears it during settling', () => {
  const result = runKrisFlyerRememberMeScript({
    memberClearsDuringSettle: true,
  });
  assert.equal(result.clicks, 1);
  assert.equal(result.checked, false);
});

test('KRISFLYER_REMEMBER_ME_SCRIPT selects Remember Me once on the official login form', () => {
  assert.equal(KRISFLYER_REMEMBER_ME_SCRIPT, buildKrisFlyerRememberMeScript());
  assert.match(
    buildKrisFlyerRememberMeScript('https://example.test'),
    /location\.origin !== "https:\/\/example\.test"/,
  );
  assert.equal(KRISFLYER_REMEMBER_ME_SCRIPT.includes('.submit('), false);
  assert.equal(KRISFLYER_REMEMBER_ME_SCRIPT.includes('document.cookie'), false);
  assert.equal(KRISFLYER_REMEMBER_ME_SCRIPT.includes('localStorage'), false);
  assert.equal(KRISFLYER_REMEMBER_ME_SCRIPT.includes('sessionStorage'), false);
  assert.equal(KRISFLYER_REMEMBER_ME_SCRIPT.includes('fetch('), false);
  assert.equal(KRISFLYER_REMEMBER_ME_SCRIPT.includes('XMLHttpRequest'), false);
  assert.match(KRISFLYER_REMEMBER_ME_SCRIPT, /input\[type="password"]/);
  assert.match(KRISFLYER_REMEMBER_ME_SCRIPT, /rememberme/);

  const selected = runKrisFlyerRememberMeScript({});
  assert.equal(selected.checked, true);
  assert.equal(selected.clicks, 1);
  assert.equal(selected.submits, 0);
  assert.equal(selected.passwordReads, 0);

  const alreadyChecked = runKrisFlyerRememberMeScript({ checked: true });
  assert.equal(alreadyChecked.checked, true);
  assert.equal(alreadyChecked.clicks, 0);

  const labeled = runKrisFlyerRememberMeScript({ rememberId: 'kf-remember' });
  assert.equal(labeled.checked, true);
  assert.equal(labeled.clicks, 1);

  const hydrated = runKrisFlyerRememberMeScript({ resetAfterFirstClick: true });
  assert.equal(hydrated.checked, true);
  assert.equal(hydrated.clicks, 2);

  assert.equal(
    runKrisFlyerRememberMeScript({ origin: 'https://evil-singaporeair.com' })
      .clicks,
    0,
  );
  assert.equal(runKrisFlyerRememberMeScript({ isTopFrame: false }).clicks, 0);
  assert.equal(
    runKrisFlyerRememberMeScript({ includePassword: false }).clicks,
    0,
  );
  assert.equal(
    runKrisFlyerRememberMeScript({ includeRememberMe: false }).clicks,
    0,
  );
});

test('KRISFLYER_REMEMBER_ME_SCRIPT does not re-check Remember Me after the member clears it', () => {
  let checked = false;
  let clicks = 0;
  const checkbox = {
    id: 'rememberme',
    type: 'checkbox',
    closest: () => null,
    getClientRects: () => [{}],
    matches: (selector: string) => selector === 'input[type="checkbox"]',
    get checked() {
      return checked;
    },
    set checked(next: boolean) {
      checked = next;
    },
    click() {
      clicks += 1;
      checked = !checked;
    },
  };
  const mockWindow: Record<string, unknown> = {
    addEventListener: () => undefined,
    libreMilesPartnerHandoff: 'paused',
  };
  mockWindow.top = mockWindow;
  let tick: (() => void) | null = null;
  let now = 1_700_000_000_000;
  const context = vm.createContext({
    Date: { now: () => now },
    location: {
      origin: KRISFLYER_OFFICIAL_ORIGIN,
      pathname: '/customer-login',
    },
    window: mockWindow,
    document: {
      body: {},
      getElementById: (id: string) => (id === 'rememberme' ? checkbox : null),
      querySelector: (selector: string) =>
        selector === 'input[type="password"]'
          ? {
              type: 'password',
              closest: () => null,
              getClientRects: () => [{}],
            }
          : null,
      querySelectorAll: (selector: string) =>
        selector === 'label'
          ? []
          : selector === 'input[type="checkbox"]'
            ? [checkbox]
            : [],
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    setInterval: (fn: () => void) => {
      tick = fn;
      return 1;
    },
    clearInterval: () => {
      tick = null;
    },
  });

  vm.runInContext(KRISFLYER_REMEMBER_ME_SCRIPT, context);
  assert.equal(checked, true);
  assert.equal(clicks, 1);
  for (let step = 0; step < 8 && tick; step += 1) {
    now += 250;
    (tick as () => void)();
  }
  assert.equal(tick, null);
  checked = false;
  assert.equal(checked, false);
  assert.equal(clicks, 1);
});

test('KrisFlyer number labels do not override an explicit membership tier', () => {
  const cases = [
    {
      member: 'KrisFlyer Number: 0000000201',
      tierLine: 'Current tier: Elite Silver',
      tier: 'Elite Silver',
    },
    {
      member: 'KrisFlyer Membership Number: 0000000201',
      tierLine: '',
      tier: undefined,
    },
    { member: 'KrisFlyer 0000000201', tierLine: '', tier: 'KrisFlyer' },
    {
      member: 'Elite Silver Membership Number: 0000000201',
      tierLine: '',
      tier: 'Elite Silver',
    },
  ];
  for (const { member, tierLine, tier } of cases) {
    const result = runKrisFlyerScript({
      origin: KRISFLYER_OFFICIAL_ORIGIN,
      pathname: '/krisflyer/account-summary',
      innerText: [
        'Account Summary',
        member,
        tierLine,
        'KrisFlyer miles: 31400',
        '1,000 KrisFlyer miles expire in November 2030',
      ].join('\n'),
      elapsedMs: 9000,
    });
    const summary = readKrisFlyerSummary(result.messages[1]!);
    assert.equal(summary?.memberId, '0000000201', member);
    assert.equal(summary?.balance, 31400, member);
    assert.equal(summary?.tier, tier, member);
    assert.deepEqual(
      summary?.pointsExpiry,
      { amount: 1000, month: 11, year: 2030 },
      member,
    );
  }
});
