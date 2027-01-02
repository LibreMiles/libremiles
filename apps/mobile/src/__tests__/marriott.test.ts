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
  isMarriottDomainUrl,
  isMarriottLoginUrl,
  isMarriottSummaryPath,
  MARRIOTT_ACCOUNT_URL,
  MARRIOTT_OFFICIAL_HOST,
  MARRIOTT_OFFICIAL_ORIGIN,
  MARRIOTT_ROOT_DOMAIN,
  MARRIOTT_SIGN_IN_URL,
  marriottDestination,
  marriottEntries,
  marriottIntegration,
  marriottRetryDelay,
  shouldAllowMarriottNavigation,
} from '../loyalty-accounts/marriott';
import {
  buildMarriottPilotScript,
  MARRIOTT_SUMMARY_SCRIPT,
} from '../loyalty-accounts/marriott/summaryScript';
import {
  applyMarriottSync,
  normalizeMarriottTier,
  readMarriottSummary,
  type MarriottTier,
} from '../loyalty-accounts/marriott/sync';
import { MARRIOTT_TIER_BADGES } from '../loyalty-accounts/marriott/tiers';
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

function runMarriottScript(options: {
  origin: string;
  pathname: string;
  innerText: string;
  hasAuthInput?: boolean;
  isTopFrame?: boolean;
  handoff?: string;
  elapsedMs?: number;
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
      body: { innerText: options.innerText },
      querySelectorAll: () => (authInput ? [authInput] : []),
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

  now = startedAt + elapsedMs;
  vm.runInContext(MARRIOTT_SUMMARY_SCRIPT, context);
  // Advance past the 1.25s stability debounce when the script is still polling a summary candidate.
  if ((tick && elapsedMs === 0) || (tick && elapsedMs > 6000)) {
    for (let step = 1; step <= 6 && tick; step += 1) {
      now = startedAt + elapsedMs + step * 250;
      (tick as () => void)();
    }
  }
  return { messages, handoff: mockWindow.libreMilesPartnerHandoff };
}

const FULL_ACCOUNT = [
  'My Account',
  'Member Number',
  '123 456 789',
  'Points',
  '45,200',
  'Elite Night Credits',
  '35',
  'Nights This Year',
  '18',
  'Annual Qualifying Spend',
  '4,200',
  'Lifetime Nights',
  '120',
  'Lifetime Platinum Elite',
  'Points expiring',
  '1,200',
  'in December 2027',
  'Earn up to 10 points per dollar',
  'Stay 10 nights to reach Titanium Elite',
  'Bonus Points',
  '500',
].join('\n');

const TIER_ICONS = new Set<PartnerTierIconKind>([
  'badge-check',
  'feather-wing',
  'crest-star',
  'crown-crest',
  'diamond-crest',
]);

test('Marriott adapter registry, origin gate, and summary route gate fail closed', () => {
  const adapter = getPartnerIntegration('marriott');
  assert.deepEqual(adapter, marriottIntegration);
  assert.equal(adapter?.providerId, 'marriott');
  assert.equal(adapter?.loginEntry.officialUrl, MARRIOTT_ACCOUNT_URL);
  assert.equal(adapter?.loginEntry.officialHost, MARRIOTT_OFFICIAL_HOST);
  assert.equal(adapter?.automaticSyncAvailable, true);
  assert.equal(adapter?.tierBadges, MARRIOTT_TIER_BADGES);
  assert.doesNotMatch(
    adapter?.loginEntry.accountInstructions ?? '',
    /DOM|markup/i,
  );
  assert.deepEqual(marriottEntries, [
    MARRIOTT_ACCOUNT_URL,
    `${MARRIOTT_OFFICIAL_ORIGIN}/`,
  ]);
  assert.deepEqual(getProviderAutoSyncStatus('marriott'), {
    supported: true,
    label: 'Sync supported',
  });
  assert.equal(marriottRetryDelay(-1005, 0, true), 1000);
  assert.equal(marriottRetryDelay(-1005, 1, true), null);
  assert.equal(marriottRetryDelay(-1005, 0, false), null);
  assert.equal(marriottRetryDelay(-1001, 0, true), null);

  assert.equal(marriottDestination(MARRIOTT_ACCOUNT_URL), 'marriott');
  assert.equal(marriottDestination(MARRIOTT_SIGN_IN_URL), 'marriott');
  assert.equal(
    marriottDestination(
      `http://${MARRIOTT_OFFICIAL_HOST}/loyalty/myAccount/default.mi`,
    ),
    'blocked',
  );
  assert.equal(
    marriottDestination(
      `https://${MARRIOTT_ROOT_DOMAIN}/loyalty/myAccount/default.mi`,
    ),
    'blocked',
  );
  assert.equal(
    marriottDestination(`https://api.${MARRIOTT_ROOT_DOMAIN}/`),
    'blocked',
  );
  assert.equal(
    marriottDestination(`https://${MARRIOTT_OFFICIAL_HOST}.evil.example/`),
    'blocked',
  );
  assert.equal(
    marriottDestination(`https://user:pass@${MARRIOTT_OFFICIAL_HOST}/`),
    'blocked',
  );
  assert.equal(
    marriottDestination(`https://${MARRIOTT_OFFICIAL_HOST}:8443/`),
    'blocked',
  );
  assert.equal(marriottDestination('https://evil-marriott.com/'), 'blocked');
  assert.equal(marriottDestination('about:blank'), 'blocked');

  assert.equal(isMarriottDomainUrl(`${MARRIOTT_OFFICIAL_ORIGIN}/`), true);
  assert.equal(isMarriottDomainUrl(`https://${MARRIOTT_ROOT_DOMAIN}/`), true);
  assert.equal(
    isMarriottDomainUrl(`https://api.${MARRIOTT_ROOT_DOMAIN}/v1`),
    true,
  );
  assert.equal(
    isMarriottDomainUrl(
      `https://WWW.MARRIOTT.COM/loyalty/myAccount/default.mi`,
    ),
    true,
  );
  assert.equal(isMarriottDomainUrl(`http://${MARRIOTT_OFFICIAL_HOST}/`), false);
  assert.equal(
    isMarriottDomainUrl(`https://user:pass@${MARRIOTT_OFFICIAL_HOST}/`),
    false,
  );
  assert.equal(
    isMarriottDomainUrl(`https://${MARRIOTT_OFFICIAL_HOST}:8443/`),
    false,
  );
  assert.equal(isMarriottDomainUrl('https://evil-marriott.com/'), false);
  assert.equal(isMarriottDomainUrl('https://marriott.com.evil.com/'), false);
  assert.equal(
    isMarriottDomainUrl('https://www.marriott.com.evil.com/'),
    false,
  );
  assert.equal(isMarriottDomainUrl('https://notmarriott.com/'), false);
  assert.equal(isMarriottDomainUrl('about:blank'), false);

  assert.equal(
    MARRIOTT_ACCOUNT_URL,
    `${MARRIOTT_OFFICIAL_ORIGIN}/loyalty/myAccount/default.mi`,
  );
  assert.equal(MARRIOTT_SIGN_IN_URL, `${MARRIOTT_OFFICIAL_ORIGIN}/sign-in.mi`);
  assert.equal(isMarriottSummaryPath(MARRIOTT_ACCOUNT_URL), true);
  assert.equal(
    isMarriottSummaryPath(
      `${MARRIOTT_OFFICIAL_ORIGIN}/loyalty/myAccount/default.mi?foo=1`,
    ),
    true,
  );
  assert.equal(
    isMarriottSummaryPath(
      `${MARRIOTT_OFFICIAL_ORIGIN}/en-us/loyalty/myAccount/activity.mi`,
    ),
    true,
  );
  assert.equal(
    isMarriottSummaryPath(`${MARRIOTT_OFFICIAL_ORIGIN}/fr/loyalty/myAccount/`),
    true,
  );
  assert.equal(
    isMarriottSummaryPath(`${MARRIOTT_OFFICIAL_ORIGIN}/loyalty/myAccount`),
    true,
  );
  assert.equal(
    isMarriottSummaryPath(`${MARRIOTT_OFFICIAL_ORIGIN}/loyalty/myAccount.mi`),
    true,
  );
  assert.equal(isMarriottSummaryPath(MARRIOTT_SIGN_IN_URL), false);
  assert.equal(isMarriottSummaryPath(`${MARRIOTT_OFFICIAL_ORIGIN}/`), false);
  assert.equal(
    isMarriottSummaryPath(
      `${MARRIOTT_OFFICIAL_ORIGIN}/en-usa/loyalty/myAccount/default.mi`,
    ),
    false,
  );
  assert.equal(
    isMarriottSummaryPath(`${MARRIOTT_OFFICIAL_ORIGIN}/loyalty/earn`),
    false,
  );
  assert.equal(
    isMarriottSummaryPath(
      `https://api.${MARRIOTT_ROOT_DOMAIN}/loyalty/myAccount/default.mi`,
    ),
    false,
  );
  assert.equal(
    isMarriottSummaryPath(
      `https://${MARRIOTT_ROOT_DOMAIN}/loyalty/myAccount/default.mi`,
    ),
    false,
  );
  assert.equal(
    isMarriottSummaryPath(
      `https://user:pass@${MARRIOTT_OFFICIAL_HOST}/loyalty/myAccount/default.mi`,
    ),
    false,
  );
  assert.equal(
    isMarriottSummaryPath(
      `https://${MARRIOTT_OFFICIAL_HOST}:8443/loyalty/myAccount/default.mi`,
    ),
    false,
  );
  assert.equal(
    isMarriottSummaryPath(
      `http://${MARRIOTT_OFFICIAL_HOST}/loyalty/myAccount/default.mi`,
    ),
    false,
  );
  assert.equal(
    isMarriottSummaryPath(
      'https://evil-marriott.com/loyalty/myAccount/default.mi',
    ),
    false,
  );
  assert.equal(
    isMarriottSummaryPath(
      'https://marriott.com.evil.com/loyalty/myAccount/default.mi',
    ),
    false,
  );

  assert.equal(isMarriottLoginUrl(MARRIOTT_SIGN_IN_URL), true);
  assert.equal(
    isMarriottLoginUrl(
      `${MARRIOTT_SIGN_IN_URL}?returnTo=%2Floyalty%2FmyAccount`,
    ),
    true,
  );
  assert.equal(
    isMarriottLoginUrl(`${MARRIOTT_OFFICIAL_ORIGIN}/sign-in.mi/`),
    true,
  );
  assert.equal(isMarriottLoginUrl(MARRIOTT_ACCOUNT_URL), false);
  assert.equal(
    isMarriottLoginUrl(`${MARRIOTT_OFFICIAL_ORIGIN}/en-us/sign-in.mi`),
    false,
  );
  assert.equal(
    isMarriottLoginUrl(`https://${MARRIOTT_ROOT_DOMAIN}/sign-in.mi`),
    false,
  );
  assert.equal(
    isMarriottLoginUrl(`https://api.${MARRIOTT_ROOT_DOMAIN}/sign-in.mi`),
    false,
  );
  assert.equal(
    isMarriottLoginUrl(
      `${MARRIOTT_SIGN_IN_URL.replace('https://', 'http://')}`,
    ),
    false,
  );
  assert.equal(
    isMarriottLoginUrl(
      `https://user:pass@${MARRIOTT_OFFICIAL_HOST}/sign-in.mi`,
    ),
    false,
  );
  assert.equal(
    isMarriottLoginUrl(`https://${MARRIOTT_OFFICIAL_HOST}:8443/sign-in.mi`),
    false,
  );
  assert.equal(
    isMarriottLoginUrl('https://evil-marriott.com/sign-in.mi'),
    false,
  );
  assert.equal(
    isMarriottLoginUrl('https://www.marriott.com.evil.com/sign-in.mi'),
    false,
  );
});

test('shouldAllowMarriottNavigation allows Marriott domains and rejects lookalikes', () => {
  assert.deepEqual(shouldAllowMarriottNavigation(MARRIOTT_ACCOUNT_URL, true), {
    allow: true,
    blockedTopFrame: false,
  });
  assert.deepEqual(
    shouldAllowMarriottNavigation(`${MARRIOTT_OFFICIAL_ORIGIN}/`, false),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(shouldAllowMarriottNavigation(MARRIOTT_SIGN_IN_URL, true), {
    allow: true,
    blockedTopFrame: false,
  });
  assert.equal(
    shouldAllowMarriottNavigation(`https://${MARRIOTT_ROOT_DOMAIN}/`, true)
      .allow,
    true,
  );
  assert.equal(
    shouldAllowMarriottNavigation(
      `https://api.${MARRIOTT_ROOT_DOMAIN}/customer/v1`,
      false,
    ).allow,
    true,
  );
  assert.equal(
    shouldAllowMarriottNavigation(
      `https://api.${MARRIOTT_ROOT_DOMAIN}/customer/v1`,
      true,
    ).blockedTopFrame,
    false,
  );
  assert.equal(
    marriottDestination(`https://api.${MARRIOTT_ROOT_DOMAIN}/customer/v1`),
    'blocked',
  );
  assert.equal(
    isMarriottSummaryPath(
      `https://api.${MARRIOTT_ROOT_DOMAIN}/loyalty/myAccount/default.mi`,
    ),
    false,
  );

  assert.equal(
    shouldAllowMarriottNavigation('https://user:pass@www.marriott.com/', true)
      .allow,
    false,
  );
  assert.equal(
    shouldAllowMarriottNavigation('https://www.marriott.com:8443/', true).allow,
    false,
  );
  assert.equal(
    shouldAllowMarriottNavigation('https://evil-marriott.com/', true)
      .blockedTopFrame,
    true,
  );
  assert.equal(
    shouldAllowMarriottNavigation('https://marriott.com.evil.com/', true)
      .blockedTopFrame,
    true,
  );
  assert.equal(
    shouldAllowMarriottNavigation('https://www.marriott.com.evil.com/', false)
      .allow,
    false,
  );
  assert.equal(
    shouldAllowMarriottNavigation('https://notmarriott.com/', true).allow,
    false,
  );

  assert.deepEqual(shouldAllowMarriottNavigation('about:blank', false), {
    allow: true,
    blockedTopFrame: false,
  });
  assert.equal(marriottDestination('about:blank'), 'blocked');
  assert.equal(isMarriottSummaryPath('about:blank'), false);
  assert.deepEqual(shouldAllowMarriottNavigation('about:blank', true), {
    allow: false,
    blockedTopFrame: false,
  });

  assert.deepEqual(
    shouldAllowMarriottNavigation('https://accounts.google.com/signin', true),
    {
      allow: false,
      blockedTopFrame: true,
    },
  );
  assert.deepEqual(
    shouldAllowMarriottNavigation('https://accounts.google.com/signin', false),
    {
      allow: false,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(shouldAllowMarriottNavigation('about:srcdoc', true), {
    allow: false,
    blockedTopFrame: true,
  });
});

test('Marriott tier badges resolve every Bonvoy tier in both themes with fallback', () => {
  assert.deepEqual(Object.keys(MARRIOTT_TIER_BADGES).sort(), [
    'ambassador elite',
    'gold elite',
    'member',
    'platinum elite',
    'silver elite',
    'titanium elite',
  ]);

  for (const [raw, expected, icon] of [
    ['Member', 'Member', 'badge-check'],
    ['silver elite', 'Silver Elite', 'crest-star'],
    ['Gold', 'Gold Elite', 'crown-crest'],
    ['Platinum', 'Platinum Elite', 'feather-wing'],
    ['Platinum Elite', 'Platinum Elite', 'feather-wing'],
    ['Lifetime Platinum Elite', 'Platinum Elite', 'feather-wing'],
    ['titanium elite', 'Titanium Elite', 'diamond-crest'],
    ['Ambassador', 'Ambassador Elite', 'crown-crest'],
    ['Marriott Bonvoy Lifetime Gold Elite Member', 'Gold Elite', 'crown-crest'],
    ['Titanium Elite Status', 'Titanium Elite', 'diamond-crest'],
  ] as const) {
    assert.equal(normalizeMarriottTier(raw), expected);
    const light = resolvePartnerTierBadge('marriott', expected, 'light');
    const dark = resolvePartnerTierBadge('marriott', expected, 'dark');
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

  assert.equal(normalizeMarriottTier('Blu 1'), undefined);
  assert.equal(normalizeMarriottTier('Classic'), undefined);
  assert.equal(normalizeMarriottTier(12), undefined);
  const unknown = resolvePartnerTierBadge('marriott', 'Infinite', 'light');
  assert.equal(unknown?.label, 'Infinite');
  assert.equal(unknown?.known, false);
  assert.equal(unknown?.colors, null);
  assert.equal(unknown?.icon, 'badge-check');
  assert.equal(resolvePartnerTierBadge('marriott', '   ', 'dark'), null);
  assert.equal(resolvePartnerTierBadge('marriott', null, 'light'), null);
});

test('readMarriottSummary validates strict schema bounds and normalizes tier and expiry', () => {
  const valid = readMarriottSummary(
    JSON.stringify({
      type: 'marriott-summary',
      memberId: '123456789',
      balance: 45200,
      tier: 'Lifetime Platinum Elite',
      pointsExpiry: { amount: 1200, month: 12, year: 2027 },
    }),
  );
  assert.deepEqual(valid, {
    memberId: '123456789',
    balance: 45200,
    tier: 'Platinum Elite',
    pointsExpiry: { amount: 1200, month: 12, year: 2027 },
  });

  assert.deepEqual(
    readMarriottSummary(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '987654321',
        balance: 0,
        tier: 'Gold',
      }),
    ),
    { memberId: '987654321', balance: 0, tier: 'Gold Elite' },
  );
  assert.deepEqual(
    readMarriottSummary(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '111222333',
        balance: 10,
        tier: 'Ambassador',
      }),
    ),
    { memberId: '111222333', balance: 10, tier: 'Ambassador Elite' },
  );
  assert.deepEqual(
    readMarriottSummary(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '111222333',
        balance: 10,
        tier: 'Platinum',
      }),
    ),
    { memberId: '111222333', balance: 10, tier: 'Platinum Elite' },
  );

  const droppedExpiry = readMarriottSummary(
    JSON.stringify({
      type: 'marriott-summary',
      memberId: '123456789',
      balance: 10,
      tier: 'nope',
      pointsExpiry: { amount: -1, month: 13, year: 1999 },
    }),
  );
  assert.deepEqual(droppedExpiry, { memberId: '123456789', balance: 10 });

  assert.equal(
    readMarriottSummary(
      JSON.stringify({
        type: 'accor-summary',
        memberId: '123456789',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readMarriottSummary(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '123 456 789',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readMarriottSummary(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '123-456-789',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readMarriottSummary(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '12345678',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readMarriottSummary(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '1234567890',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readMarriottSummary(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '123456789',
        balance: -1,
      }),
    ),
    null,
  );
  assert.equal(
    readMarriottSummary(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '123456789',
        balance: 50_000_001,
      }),
    ),
    null,
  );
  assert.equal(
    readMarriottSummary(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '123456789',
        balance: 12.5,
      }),
    ),
    null,
  );
  assert.equal(
    readMarriottSummary(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '123456789',
        balance: '12',
      }),
    ),
    null,
  );
  assert.equal(readMarriottSummary('x'.repeat(513)), null);
  assert.equal(readMarriottSummary('not-json'), null);
});

test('readPartnerPilotSignal recognizes Marriott handoff stages and summaries', () => {
  assert.equal(readPartnerPilotSignal('marriott-verification'), 'verification');
  assert.equal(readPartnerPilotSignal('marriott-signed-in'), 'signed-in');
  assert.equal(readPartnerPilotSignal('marriott-checking'), 'checking');
  assert.equal(
    readPartnerPilotSignal('marriott-summary-unavailable'),
    'unavailable',
  );
  assert.equal(
    readPartnerPilotSignal(
      JSON.stringify({
        type: 'marriott-summary',
        memberId: '123456789',
        balance: 10,
      }),
    ),
    'summary',
  );
  assert.equal(readPartnerPilotSignal('accor-verification'), 'verification');
  assert.equal(readPartnerPilotSignal('not-a-signal'), null);
});

test('MARRIOTT_SUMMARY_SCRIPT reads redeemable Points only and fails closed everywhere else', () => {
  assert.equal(MARRIOTT_SUMMARY_SCRIPT, buildMarriottPilotScript());
  assert.match(
    buildMarriottPilotScript('https://example.test'),
    /location\.origin !== "https:\/\/example\.test"/,
  );
  assert.equal(MARRIOTT_SUMMARY_SCRIPT.includes('.click('), false);
  assert.equal(MARRIOTT_SUMMARY_SCRIPT.includes('.submit('), false);
  assert.equal(MARRIOTT_SUMMARY_SCRIPT.includes('document.cookie'), false);
  assert.equal(MARRIOTT_SUMMARY_SCRIPT.includes('localStorage'), false);
  assert.equal(MARRIOTT_SUMMARY_SCRIPT.includes('sessionStorage'), false);
  assert.equal(MARRIOTT_SUMMARY_SCRIPT.includes('fetch('), false);
  assert.equal(MARRIOTT_SUMMARY_SCRIPT.includes('XMLHttpRequest'), false);
  assert.equal(MARRIOTT_SUMMARY_SCRIPT.includes('contentDocument'), false);
  assert.equal(MARRIOTT_SUMMARY_SCRIPT.includes('contentWindow'), false);
  assert.match(
    MARRIOTT_SUMMARY_SCRIPT,
    /location\.origin !== "https:\/\/www\.marriott\.com"/,
  );
  assert.match(MARRIOTT_SUMMARY_SCRIPT, /window\.top !== window/);
  assert.match(MARRIOTT_SUMMARY_SCRIPT, /libreMilesMarriottPilot/);
  assert.match(
    MARRIOTT_SUMMARY_SCRIPT,
    /libreMilesPartnerHandoff === 'paused'/,
  );
  assert.match(MARRIOTT_SUMMARY_SCRIPT, /sign-in\\\.mi/);
  assert.match(MARRIOTT_SUMMARY_SCRIPT, /loyalty\\\/myAccount/);
  assert.match(MARRIOTT_SUMMARY_SCRIPT, /MEMBER_ID_RE = \/\^\\d\{9\}\$\//);
  assert.match(MARRIOTT_SUMMARY_SCRIPT, /startedAt/);
  assert.match(MARRIOTT_SUMMARY_SCRIPT, /> 6000/);

  assert.deepEqual(
    runMarriottScript({
      origin: 'https://evil-marriott.com',
      pathname: '/loyalty/myAccount/default.mi',
      innerText: FULL_ACCOUNT,
    }).messages,
    [],
  );
  assert.deepEqual(
    runMarriottScript({
      origin: 'https://www.marriott.com.evil.com',
      pathname: '/loyalty/myAccount/default.mi',
      innerText: FULL_ACCOUNT,
    }).messages,
    [],
  );
  assert.deepEqual(
    runMarriottScript({
      origin: MARRIOTT_OFFICIAL_ORIGIN,
      pathname: '/loyalty/myAccount/default.mi',
      innerText: FULL_ACCOUNT,
      isTopFrame: false,
    }).messages,
    [],
  );
  assert.deepEqual(
    runMarriottScript({
      origin: MARRIOTT_OFFICIAL_ORIGIN,
      pathname: '/loyalty/myAccount/default.mi',
      innerText: FULL_ACCOUNT,
      handoff: 'paused',
    }).messages,
    [],
  );

  const auth = runMarriottScript({
    origin: MARRIOTT_OFFICIAL_ORIGIN,
    pathname: '/loyalty/myAccount/default.mi',
    innerText: FULL_ACCOUNT,
    hasAuthInput: true,
  });
  assert.deepEqual(auth.messages, ['marriott-verification']);
  assert.equal(auth.handoff, 'paused');

  const signIn = runMarriottScript({
    origin: MARRIOTT_OFFICIAL_ORIGIN,
    pathname: '/sign-in.mi',
    innerText: FULL_ACCOUNT,
  });
  assert.deepEqual(signIn.messages, ['marriott-verification']);
  assert.equal(signIn.handoff, 'paused');

  const loading = runMarriottScript({
    origin: MARRIOTT_OFFICIAL_ORIGIN,
    pathname: '/loyalty/myAccount/default.mi',
    innerText: 'Loading your account',
    elapsedMs: 0,
  });
  assert.deepEqual(loading.messages, ['marriott-checking']);
  assert.notEqual(loading.handoff, 'paused');

  const graceBoundary = runMarriottScript({
    origin: MARRIOTT_OFFICIAL_ORIGIN,
    pathname: '/en-us/loyalty/myAccount/default.mi',
    innerText: 'Loading your account',
    elapsedMs: 6000,
  });
  assert.deepEqual(graceBoundary.messages, ['marriott-checking']);
  assert.notEqual(graceBoundary.handoff, 'paused');

  const timedOut = runMarriottScript({
    origin: MARRIOTT_OFFICIAL_ORIGIN,
    pathname: '/loyalty/myAccount/default.mi',
    innerText: 'Loading your account',
    elapsedMs: 6001,
  });
  assert.deepEqual(timedOut.messages, ['marriott-verification']);
  assert.equal(timedOut.handoff, 'paused');

  assert.deepEqual(
    runMarriottScript({
      origin: MARRIOTT_OFFICIAL_ORIGIN,
      pathname: '/loyalty/earn',
      innerText: FULL_ACCOUNT,
    }).messages,
    ['marriott-verification'],
  );
  assert.deepEqual(
    runMarriottScript({
      origin: MARRIOTT_OFFICIAL_ORIGIN,
      pathname: '/en-usa/loyalty/myAccount/default.mi',
      innerText: FULL_ACCOUNT,
    }).messages,
    ['marriott-verification'],
  );
  assert.deepEqual(
    runMarriottScript({
      origin: MARRIOTT_OFFICIAL_ORIGIN,
      pathname: '/',
      innerText: 'Member Number\n123456789\nLog out',
    }).messages,
    ['marriott-signed-in'],
  );
  assert.deepEqual(
    runMarriottScript({
      origin: MARRIOTT_OFFICIAL_ORIGIN,
      pathname: '/',
      innerText: 'Welcome to Marriott Bonvoy',
    }).messages,
    ['marriott-verification'],
  );
  assert.deepEqual(
    runMarriottScript({
      origin: MARRIOTT_OFFICIAL_ORIGIN,
      pathname: '/loyalty/myAccount/default.mi',
      innerText: 'Sign in\nCreate an account',
    }).messages,
    ['marriott-verification'],
  );

  const nightsOnly = runMarriottScript({
    origin: MARRIOTT_OFFICIAL_ORIGIN,
    pathname: '/loyalty/myAccount/default.mi',
    innerText: [
      'My Account',
      'Member Number',
      '123456789',
      'Elite Night Credits',
      '35',
      'Nights This Year',
      '18',
      'Annual Qualifying Spend',
      '4,200',
      'Lifetime Nights',
      '120',
      'Earn up to 10 points per dollar',
    ].join('\n'),
  });
  assert.deepEqual(nightsOnly.messages, ['marriott-checking']);

  const captured = runMarriottScript({
    origin: MARRIOTT_OFFICIAL_ORIGIN,
    pathname: '/loyalty/myAccount/default.mi',
    innerText: FULL_ACCOUNT,
    elapsedMs: 9000,
  });
  assert.equal(captured.messages[0], 'marriott-checking');
  assert.deepEqual(readMarriottSummary(captured.messages[1]!), {
    memberId: '123456789',
    balance: 45200,
    tier: 'Platinum Elite',
    pointsExpiry: { amount: 1200, month: 12, year: 2027 },
  });

  const liveOverviewShape = runMarriottScript({
    origin: MARRIOTT_OFFICIAL_ORIGIN,
    pathname: '/loyalty/myAccount/default.mi',
    innerText: [
      'Marriott Bonvoy',
      'Overview',
      'Hi, Member Example',
      'Marriott Bonvoy® Cardmember',
      'Silver Elite',
      '123456789',
      '12',
      '25',
      'Nights This Year',
      'Priority Late Checkout',
      'Enjoy this exclusive benefit!',
      'View Account Activity',
      'Points Balance',
      'Expires Dec 20, 2027',
      '45,678',
      'Buy',
      'Earn',
    ].join('\n'),
  });
  assert.deepEqual(readMarriottSummary(liveOverviewShape.messages[1]!), {
    memberId: '123456789',
    balance: 45678,
    tier: 'Silver Elite',
    pointsExpiry: { amount: 45678, month: 12, year: 2027 },
  });

  const valueThenLabel = runMarriottScript({
    origin: MARRIOTT_OFFICIAL_ORIGIN,
    pathname: '/fr/loyalty/myAccount/',
    innerText: [
      'Account Summary',
      'Member Number: 123-456-789',
      '45 200',
      'Points Balance',
      '80',
      'Elite Night Credits',
    ].join('\n'),
  });
  assert.deepEqual(readMarriottSummary(valueThenLabel.messages[1]!), {
    memberId: '123456789',
    balance: 45200,
  });

  const ambassador = runMarriottScript({
    origin: MARRIOTT_OFFICIAL_ORIGIN,
    pathname: '/en-us/loyalty/myAccount/activity.mi',
    innerText: [
      'My Account',
      'Membership Number',
      '111222333',
      'Available Points',
      '500',
      'Ambassador',
      '1,200 Points will expire on 31 December 2026',
    ].join('\n'),
  });
  assert.deepEqual(readMarriottSummary(ambassador.messages[1]!), {
    memberId: '111222333',
    balance: 500,
    tier: 'Ambassador Elite',
    pointsExpiry: { amount: 1200, month: 12, year: 2026 },
  });

  const ambiguousExpiry = runMarriottScript({
    origin: MARRIOTT_OFFICIAL_ORIGIN,
    pathname: '/loyalty/myAccount/default.mi',
    innerText: [
      'My Account',
      'Member Number',
      '987654321',
      'Marriott Bonvoy Points',
      '9,999',
      'Points expiring',
      '1,000',
      'in March 2028',
      'Points expire',
      '2,000',
      'in June 2029',
    ].join('\n'),
  });
  assert.deepEqual(readMarriottSummary(ambiguousExpiry.messages[1]!), {
    memberId: '987654321',
    balance: 9999,
  });

  const ambiguousBalance = runMarriottScript({
    origin: MARRIOTT_OFFICIAL_ORIGIN,
    pathname: '/loyalty/myAccount/default.mi',
    innerText: [
      'My Account',
      'Member Number',
      '123456789',
      'Points',
      '45,200',
      'Available Points',
      '40,000',
    ].join('\n'),
  });
  assert.deepEqual(ambiguousBalance.messages, ['marriott-checking']);
});

test('applyMarriottSync creates, updates, caps history, and rejects mismatches', async () => {
  const ownerId = 'owner-1';
  const memberId = '123456789';
  const otherMemberId = '987654321';
  const marriottKey = hashKey(ownerId, 'marriott', memberId);
  const otherKey = hashKey(ownerId, 'marriott', otherMemberId);
  assert.notEqual(marriottKey, hashKey(ownerId, 'accor', memberId));
  assert.notEqual(marriottKey, hashKey(ownerId, 'indigo', memberId));
  assert.notEqual(marriottKey, hashKey(ownerId, memberId));
  assert.match(marriottKey, /^[a-f0-9]{64}$/);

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

  const firstSync = applyMarriottSync(
    state,
    marriottKey,
    {
      balance: 10000,
      tier: 'Gold' as MarriottTier,
      pointsExpiry: { amount: 500, month: 6, year: 2027 },
    },
    undefined,
    '2026-12-10T08:00:00.000Z',
  );
  assert.ok(firstSync);
  assert.equal(firstSync.account.id, `marriott-${marriottKey}`);
  assert.equal(firstSync.account.programName, 'Marriott Bonvoy');
  assert.equal(firstSync.account.providerId, 'marriott');
  assert.equal(firstSync.account.category, 'hotel');
  assert.equal(firstSync.account.unit, 'points');
  assert.equal(firstSync.account.statusText, 'Synced from Marriott Bonvoy');
  assert.equal(firstSync.account.membershipTier, 'Gold Elite');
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
  const partialSync = applyMarriottSync(
    seeded,
    marriottKey,
    {
      balance: 10500,
      tier: 'nope' as 'Gold Elite',
      pointsExpiry: { amount: -5, month: 13, year: 1800 },
    },
    firstSync.account.id,
    '2026-12-11T09:00:00.000Z',
    { preserveSyncTimestamp: true },
  );
  assert.ok(partialSync);
  assert.equal(partialSync.account.balance, 10500);
  assert.equal(partialSync.account.membershipTier, 'Gold Elite');
  assert.deepEqual(partialSync.account.pointsExpiry, {
    amount: 500,
    month: 6,
    year: 2027,
  });
  assert.equal(partialSync.account.lastSyncedAt, '2026-12-09T08:00:00.000Z');
  assert.equal(partialSync.account.updatedAt, '2026-12-10T08:00:00.000Z');
  assert.deepEqual(partialSync.account.history, [10000, 10500]);

  const refreshed = applyMarriottSync(
    partialSync.state,
    marriottKey,
    { balance: 11000, tier: 'Lifetime Platinum Elite' as MarriottTier },
    firstSync.account.id,
    '2026-12-12T09:00:00.000Z',
  );
  assert.ok(refreshed);
  assert.equal(refreshed.account.membershipTier, 'Platinum Elite');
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
    const step = applyMarriottSync(
      historyState,
      marriottKey,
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
    [10000, 10500, 11000, 100, 200, 300, 400, 500, 600, 700, 800],
  );
  assert.deepEqual(
    latest.historyEntries?.map((entry) => entry.balance),
    [10000, 10500, 11000, 100, 200, 300, 400, 500, 600, 700, 800],
  );
  const duplicate = applyMarriottSync(
    historyState,
    marriottKey,
    { balance: 800 },
    latest.id,
    '2026-12-14T00:00:00.000Z',
  );
  assert.ok(duplicate);
  assert.deepEqual(
    duplicate.account.history,
    [10000, 10500, 11000, 100, 200, 300, 400, 500, 600, 700, 800, 800],
  );
  assert.deepEqual(
    duplicate.account.historyEntries?.map((entry) => entry.balance),
    [10000, 10500, 11000, 100, 200, 300, 400, 500, 600, 700, 800, 800],
  );
  assert.equal(duplicate.account.historyEntries?.at(-1)?.date, '2026-12-14');
  assert.equal(
    duplicate.account.historyEntries?.at(-1)?.syncedAt,
    '2026-12-14T00:00:00.000Z',
  );

  assert.equal(
    applyMarriottSync(duplicate.state, otherKey, { balance: 100 }),
    null,
  );
  assert.equal(
    applyMarriottSync(
      duplicate.state,
      marriottKey,
      { balance: 100 },
      'wrong-account-id',
    ),
    null,
  );
  assert.equal(
    applyMarriottSync(state, 'not-a-sha256-hash', { balance: 100 }),
    null,
  );
  assert.equal(
    applyMarriottSync(duplicate.state, marriottKey, { balance: -1 }),
    null,
  );
  assert.equal(
    applyMarriottSync(duplicate.state, marriottKey, { balance: 50_000_001 }),
    null,
  );
  assert.equal(
    applyMarriottSync(duplicate.state, marriottKey, { balance: 12.5 }),
    null,
  );

  const manualLinked = {
    ...duplicate.state,
    personalAccounts: duplicate.state.personalAccounts.map((account) =>
      account.providerId === 'marriott'
        ? { ...account, source: 'manual' as const }
        : account,
    ),
  };
  assert.equal(
    applyMarriottSync(manualLinked, marriottKey, { balance: 10 }),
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
        account.providerId === 'marriott' &&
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
      account.providerId === 'marriott'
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
      (account) => account.providerId === 'marriott',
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
