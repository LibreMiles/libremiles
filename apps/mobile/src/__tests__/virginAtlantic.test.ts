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
  isVirginAtlanticDomainUrl,
  isVirginAtlanticLoginUrl,
  isVirginAtlanticSummaryPath,
  VIRGIN_ATLANTIC_ACCOUNT_URL,
  VIRGIN_ATLANTIC_LOGIN_ORIGIN,
  VIRGIN_ATLANTIC_OFFICIAL_HOST,
  VIRGIN_ATLANTIC_OFFICIAL_ORIGIN,
  VIRGIN_ATLANTIC_ROOT_DOMAIN,
  VIRGIN_ATLANTIC_SUMMARY_PATH_RE,
  virginAtlanticDestination,
  virginAtlanticEntries,
  virginAtlanticIntegration,
  virginAtlanticRetryDelay,
  shouldAllowVirginAtlanticNavigation,
} from '../loyalty-accounts/virgin-atlantic';
import {
  buildVirginAtlanticPilotScript,
  VIRGIN_ATLANTIC_SUMMARY_SCRIPT,
} from '../loyalty-accounts/virgin-atlantic/summaryScript';
import {
  applyVirginAtlanticSync,
  normalizeVirginAtlanticTier,
  readVirginAtlanticSummary,
  type VirginAtlanticTier,
} from '../loyalty-accounts/virgin-atlantic/sync';
import { VIRGIN_ATLANTIC_TIER_BADGES } from '../loyalty-accounts/virgin-atlantic/tiers';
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

function runVirginScript(options: {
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
  vm.runInContext(VIRGIN_ATLANTIC_SUMMARY_SCRIPT, context);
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

const PROFILE_PATH = '/flying-club/account/overview';

const FULL_ACCOUNT = [
  'Hi Ashish',
  'Membership number:',
  '1098465170',
  'Member since 16 February 2026',
  'Red',
  'Start your journey to the next tier',
  'Red',
  'Silver',
  'You have 0 Tier Points',
  'Earn 400 more Tier Points to level up to Silver Tier membership',
  'Virgin Points',
  'Your Virgin Points:',
  '45,200 points',
  'Recent activity',
  'Virgin Pts',
  'Tier Pts',
  '+45,200',
].join('\n');

const STATUS_ONLY = [
  'Hi Ashish',
  'Membership number:',
  '1098465170',
  'Red',
  'You have 120 Tier Points',
  'Earn 400 more Tier Points',
  'Virgin Points',
].join('\n');

const TIER_ICONS = new Set<PartnerTierIconKind>([
  'badge-check',
  'feather-wing',
  'crest-star',
  'crown-crest',
  'diamond-crest',
]);

test('Virgin Atlantic adapter registry, origin gate, and summary route gate fail closed', () => {
  const adapter = getPartnerIntegration('virgin-atlantic');
  assert.deepEqual(adapter, virginAtlanticIntegration);
  assert.equal(adapter?.providerId, 'virgin-atlantic');
  assert.equal(adapter?.loginEntry.officialUrl, VIRGIN_ATLANTIC_ACCOUNT_URL);
  assert.equal(adapter?.loginEntry.officialHost, VIRGIN_ATLANTIC_OFFICIAL_HOST);
  assert.equal(adapter?.automaticSyncAvailable, true);
  assert.equal(adapter?.tierBadges, VIRGIN_ATLANTIC_TIER_BADGES);
  assert.doesNotMatch(
    adapter?.loginEntry.accountInstructions ?? '',
    /DOM|markup/i,
  );
  assert.deepEqual(virginAtlanticEntries, [
    VIRGIN_ATLANTIC_ACCOUNT_URL,
    `${VIRGIN_ATLANTIC_OFFICIAL_ORIGIN}/`,
  ]);
  assert.deepEqual(getProviderAutoSyncStatus('virgin-atlantic'), {
    supported: true,
    label: 'Sync supported',
  });
  assert.equal(virginAtlanticRetryDelay(-1005, 0, true), 1000);
  assert.equal(virginAtlanticRetryDelay(-1005, 1, true), null);

  assert.equal(
    VIRGIN_ATLANTIC_ACCOUNT_URL,
    'https://www.virginatlantic.com/flying-club/account/overview',
  );
  assert.equal(
    VIRGIN_ATLANTIC_LOGIN_ORIGIN,
    'https://identity.virginatlantic.com',
  );
  assert.equal(
    virginAtlanticDestination(VIRGIN_ATLANTIC_ACCOUNT_URL),
    'virgin-atlantic',
  );
  assert.equal(
    virginAtlanticDestination(`${VIRGIN_ATLANTIC_LOGIN_ORIGIN}/`),
    'blocked',
  );
  assert.equal(
    virginAtlanticDestination(
      `http://${VIRGIN_ATLANTIC_OFFICIAL_HOST}${PROFILE_PATH}`,
    ),
    'blocked',
  );
  assert.equal(
    virginAtlanticDestination(
      `https://${VIRGIN_ATLANTIC_ROOT_DOMAIN}${PROFILE_PATH}`,
    ),
    'blocked',
  );
  assert.equal(
    virginAtlanticDestination('https://evil-virginatlantic.com/'),
    'blocked',
  );
  assert.equal(virginAtlanticDestination('about:blank'), 'blocked');

  assert.equal(
    isVirginAtlanticDomainUrl(`${VIRGIN_ATLANTIC_OFFICIAL_ORIGIN}/`),
    true,
  );
  assert.equal(
    isVirginAtlanticDomainUrl(
      `${VIRGIN_ATLANTIC_LOGIN_ORIGIN}/oauth2/v2.0/authorize`,
    ),
    true,
  );
  assert.equal(
    isVirginAtlanticDomainUrl(`https://${VIRGIN_ATLANTIC_ROOT_DOMAIN}/`),
    true,
  );
  assert.equal(
    isVirginAtlanticDomainUrl('https://evil-virginatlantic.com/'),
    false,
  );
  assert.equal(
    isVirginAtlanticDomainUrl('https://virginatlantic.com.evil.com/'),
    false,
  );
  assert.equal(
    isVirginAtlanticDomainUrl('https://www.virginatlantic.com.evil.com/'),
    false,
  );
  assert.equal(
    isVirginAtlanticDomainUrl('https://identity.virginatlantic.com.evil.com/'),
    false,
  );
  assert.equal(isVirginAtlanticDomainUrl('about:blank'), false);

  assert.equal(VIRGIN_ATLANTIC_SUMMARY_PATH_RE.test(PROFILE_PATH), true);
  assert.equal(isVirginAtlanticSummaryPath(VIRGIN_ATLANTIC_ACCOUNT_URL), true);
  assert.equal(
    isVirginAtlanticSummaryPath(
      `${VIRGIN_ATLANTIC_OFFICIAL_ORIGIN}/en-GB/flying-club/account/overview`,
    ),
    true,
  );
  assert.equal(
    isVirginAtlanticSummaryPath(`${VIRGIN_ATLANTIC_OFFICIAL_ORIGIN}/`),
    false,
  );
  assert.equal(
    isVirginAtlanticSummaryPath(
      `${VIRGIN_ATLANTIC_OFFICIAL_ORIGIN}/flying-club`,
    ),
    false,
  );
  assert.equal(
    isVirginAtlanticSummaryPath(
      `${VIRGIN_ATLANTIC_OFFICIAL_ORIGIN}/flying-club/account/flights`,
    ),
    false,
  );
  assert.equal(
    isVirginAtlanticSummaryPath(
      `${VIRGIN_ATLANTIC_OFFICIAL_ORIGIN}/profile/index.action`,
    ),
    false,
  );
  assert.equal(
    isVirginAtlanticSummaryPath(`${VIRGIN_ATLANTIC_OFFICIAL_ORIGIN}/login`),
    false,
  );
  assert.equal(
    isVirginAtlanticSummaryPath(
      `${VIRGIN_ATLANTIC_LOGIN_ORIGIN}/flying-club/account/overview`,
    ),
    false,
  );
  assert.equal(
    isVirginAtlanticSummaryPath(
      `https://${VIRGIN_ATLANTIC_ROOT_DOMAIN}${PROFILE_PATH}`,
    ),
    false,
  );
  assert.equal(
    isVirginAtlanticSummaryPath(
      'https://evil-virginatlantic.com/flying-club/account/overview',
    ),
    false,
  );

  assert.equal(
    isVirginAtlanticLoginUrl(
      `${VIRGIN_ATLANTIC_LOGIN_ORIGIN}/Identity.Virginatlantic.com/oauth2/v2.0/authorize`,
    ),
    true,
  );
  assert.equal(
    isVirginAtlanticLoginUrl(`${VIRGIN_ATLANTIC_OFFICIAL_ORIGIN}/login`),
    true,
  );
  assert.equal(isVirginAtlanticLoginUrl(VIRGIN_ATLANTIC_ACCOUNT_URL), false);
  assert.equal(
    isVirginAtlanticLoginUrl('https://evil-virginatlantic.com/login'),
    false,
  );
  assert.equal(isVirginAtlanticLoginUrl('https://b2clogin.com/login'), false);
});

test('shouldAllowVirginAtlanticNavigation allows Virgin Atlantic domains and rejects lookalikes', () => {
  assert.deepEqual(
    shouldAllowVirginAtlanticNavigation(VIRGIN_ATLANTIC_ACCOUNT_URL, true),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.equal(
    shouldAllowVirginAtlanticNavigation(
      `${VIRGIN_ATLANTIC_LOGIN_ORIGIN}/oauth2/v2.0/authorize`,
      true,
    ).allow,
    true,
  );
  assert.equal(
    shouldAllowVirginAtlanticNavigation(
      'https://evil-virginatlantic.com/',
      true,
    ).blockedTopFrame,
    true,
  );
  assert.equal(
    shouldAllowVirginAtlanticNavigation(
      'https://virginatlantic.com.evil.com/',
      true,
    ).blockedTopFrame,
    true,
  );
  assert.equal(
    shouldAllowVirginAtlanticNavigation(
      'https://login.microsoftonline.com/',
      true,
    ).blockedTopFrame,
    true,
  );
  assert.deepEqual(shouldAllowVirginAtlanticNavigation('about:blank', false), {
    allow: true,
    blockedTopFrame: false,
  });
});

test('Virgin Atlantic tier badges resolve every Flying Club tier in both themes with fallback', () => {
  assert.deepEqual(Object.keys(VIRGIN_ATLANTIC_TIER_BADGES).sort(), [
    'gold',
    'red',
    'silver',
  ]);

  for (const [raw, expected, icon] of [
    ['Red', 'Red', 'badge-check'],
    ['Flying Club Red', 'Red', 'badge-check'],
    ['Virgin Red Member', 'Red', 'badge-check'],
    ['Silver', 'Silver', 'crest-star'],
    ['Flying Club Silver Status', 'Silver', 'crest-star'],
    ['Gold', 'Gold', 'crown-crest'],
    ['Flying Club Gold Tier', 'Gold', 'crown-crest'],
  ] as const) {
    assert.equal(normalizeVirginAtlanticTier(raw), expected);
    const light = resolvePartnerTierBadge('virgin-atlantic', expected, 'light');
    const dark = resolvePartnerTierBadge('virgin-atlantic', expected, 'dark');
    assert.equal(light?.label, expected);
    assert.equal(light?.known, true);
    assert.equal(light?.icon, icon);
    assert.ok(light?.colors);
    assert.equal(dark?.known, true);
    assert.notEqual(light?.colors?.bg, dark?.colors?.bg);
    assert.ok(TIER_ICONS.has(light?.icon ?? 'badge-check'));
  }

  assert.equal(normalizeVirginAtlanticTier('Burgundy'), undefined);
  assert.equal(normalizeVirginAtlanticTier('Elite Gold'), undefined);
  const unknown = resolvePartnerTierBadge(
    'virgin-atlantic',
    'Infinite',
    'light',
  );
  assert.equal(unknown?.known, false);
  assert.equal(unknown?.colors, null);
});

test('readVirginAtlanticSummary validates strict schema bounds and normalizes tier', () => {
  assert.deepEqual(
    readVirginAtlanticSummary(
      JSON.stringify({
        type: 'virgin-atlantic-summary',
        memberId: '1098465170',
        balance: 45200,
        tier: 'Flying Club Gold Member',
      }),
    ),
    { memberId: '1098465170', balance: 45200, tier: 'Gold' },
  );
  assert.equal(
    readVirginAtlanticSummary(
      JSON.stringify({
        type: 'qatar-summary',
        memberId: '1098465170',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readVirginAtlanticSummary(
      JSON.stringify({
        type: 'virgin-atlantic-summary',
        memberId: '109846517',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readVirginAtlanticSummary(
      JSON.stringify({
        type: 'virgin-atlantic-summary',
        memberId: '10984651701',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(readVirginAtlanticSummary('x'.repeat(513)), null);
});

test('readPartnerPilotSignal recognizes Virgin Atlantic handoff stages and summaries', () => {
  assert.equal(
    readPartnerPilotSignal('virgin-atlantic-verification'),
    'verification',
  );
  assert.equal(
    readPartnerPilotSignal('virgin-atlantic-signed-in'),
    'signed-in',
  );
  assert.equal(readPartnerPilotSignal('virgin-atlantic-checking'), 'checking');
  assert.equal(
    readPartnerPilotSignal('virgin-atlantic-summary-unavailable'),
    'unavailable',
  );
  assert.equal(
    readPartnerPilotSignal(
      JSON.stringify({
        type: 'virgin-atlantic-summary',
        memberId: '1098465170',
        balance: 10,
      }),
    ),
    'summary',
  );
});

test('VIRGIN_ATLANTIC_SUMMARY_SCRIPT reads redeemable Virgin Points only and fails closed everywhere else', () => {
  assert.equal(
    VIRGIN_ATLANTIC_SUMMARY_SCRIPT,
    buildVirginAtlanticPilotScript(),
  );
  assert.equal(VIRGIN_ATLANTIC_SUMMARY_SCRIPT.includes('.click('), false);
  assert.equal(
    VIRGIN_ATLANTIC_SUMMARY_SCRIPT.includes('document.cookie'),
    false,
  );
  assert.equal(VIRGIN_ATLANTIC_SUMMARY_SCRIPT.includes('localStorage'), false);
  assert.equal(VIRGIN_ATLANTIC_SUMMARY_SCRIPT.includes('fetch('), false);
  assert.match(
    VIRGIN_ATLANTIC_SUMMARY_SCRIPT,
    /location\.origin !== "https:\/\/www\.virginatlantic\.com"/,
  );
  assert.match(VIRGIN_ATLANTIC_SUMMARY_SCRIPT, /libreMilesVirginAtlanticPilot/);
  assert.match(
    VIRGIN_ATLANTIC_SUMMARY_SCRIPT,
    /MEMBER_ID_RE = \/\^\\d\{10\}\$\//,
  );
  assert.match(VIRGIN_ATLANTIC_SUMMARY_SCRIPT, /> 6000/);
  assert.match(VIRGIN_ATLANTIC_SUMMARY_SCRIPT, /1250/);
  assert.match(VIRGIN_ATLANTIC_SUMMARY_SCRIPT, /3000/);
  assert.match(VIRGIN_ATLANTIC_SUMMARY_SCRIPT, /tier\\s\+points/);

  assert.deepEqual(
    runVirginScript({
      origin: 'https://evil-virginatlantic.com',
      pathname: PROFILE_PATH,
      innerText: FULL_ACCOUNT,
    }).messages,
    [],
  );
  assert.deepEqual(
    runVirginScript({
      origin: VIRGIN_ATLANTIC_OFFICIAL_ORIGIN,
      pathname: PROFILE_PATH,
      innerText: FULL_ACCOUNT,
      hasAuthInput: true,
    }).messages,
    ['virgin-atlantic-verification'],
  );
  assert.deepEqual(
    runVirginScript({
      origin: VIRGIN_ATLANTIC_OFFICIAL_ORIGIN,
      pathname: '/login',
      innerText: 'Sign in',
    }).messages,
    ['virgin-atlantic-verification'],
  );

  const loading = runVirginScript({
    origin: VIRGIN_ATLANTIC_OFFICIAL_ORIGIN,
    pathname: PROFILE_PATH,
    innerText: 'Loading your account',
    elapsedMs: 0,
  });
  assert.deepEqual(loading.messages, ['virgin-atlantic-checking']);

  const timedOut = runVirginScript({
    origin: VIRGIN_ATLANTIC_OFFICIAL_ORIGIN,
    pathname: PROFILE_PATH,
    innerText: 'Loading your account',
    elapsedMs: 6001,
  });
  assert.deepEqual(timedOut.messages, ['virgin-atlantic-verification']);

  const statusOnly = runVirginScript({
    origin: VIRGIN_ATLANTIC_OFFICIAL_ORIGIN,
    pathname: PROFILE_PATH,
    innerText: STATUS_ONLY,
    elapsedMs: 9000,
  });
  assert.deepEqual(statusOnly.messages, ['virgin-atlantic-checking']);

  const captured = runVirginScript({
    origin: VIRGIN_ATLANTIC_OFFICIAL_ORIGIN,
    pathname: PROFILE_PATH,
    innerText: FULL_ACCOUNT,
    elapsedMs: 9000,
    settleSteps: 5,
  });
  assert.equal(captured.messages[0], 'virgin-atlantic-checking');
  assert.deepEqual(readVirginAtlanticSummary(captured.messages[1]!), {
    memberId: '1098465170',
    balance: 45200,
    tier: 'Red',
  });

  const availablePoints = runVirginScript({
    origin: VIRGIN_ATLANTIC_OFFICIAL_ORIGIN,
    pathname: '/flying-club/account/overview',
    innerText: [
      'Hi Ashish',
      'Membership number: 1098465170',
      'Silver',
      'Virgin Points',
      'Your Virgin Points: 500 points',
      'You have 40 Tier Points',
    ].join('\n'),
    elapsedMs: 9000,
  });
  assert.deepEqual(readVirginAtlanticSummary(availablePoints.messages[1]!), {
    memberId: '1098465170',
    balance: 500,
    tier: 'Silver',
  });

  const staleProfile = runVirginScript({
    origin: VIRGIN_ATLANTIC_OFFICIAL_ORIGIN,
    pathname: '/profile/index.action',
    innerText: FULL_ACCOUNT,
    elapsedMs: 9000,
  });
  assert.deepEqual(staleProfile.messages, ['virgin-atlantic-verification']);
  assert.equal(staleProfile.handoff, 'paused');
});

test('applyVirginAtlanticSync creates, updates, persists membershipId, and rejects mismatches', async () => {
  const ownerId = 'owner-1';
  const memberId = '1098465170';
  const otherMemberId = '1098465171';
  const virginKey = hashKey(ownerId, 'virgin-atlantic', memberId);
  const otherKey = hashKey(ownerId, 'virgin-atlantic', otherMemberId);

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

  const firstSync = applyVirginAtlanticSync(
    state,
    virginKey,
    { memberId, balance: 10000, tier: 'Gold' as VirginAtlanticTier },
    undefined,
    '2026-12-10T08:00:00.000Z',
  );
  assert.ok(firstSync);
  assert.equal(firstSync.account.programName, 'Virgin Atlantic Flying Club');
  assert.equal(firstSync.account.providerId, 'virgin-atlantic');
  assert.equal(firstSync.account.unit, 'points');
  assert.equal(firstSync.account.statusText, 'Synced from Virgin Atlantic');
  assert.equal(firstSync.account.membershipId, memberId);
  assert.equal(firstSync.account.membershipTier, 'Gold');

  assert.equal(
    applyVirginAtlanticSync(firstSync.state, otherKey, {
      balance: 100,
      memberId: otherMemberId,
    }),
    null,
  );

  const store = createMemoryStore();
  const saved = await saveUserWalletStateWithStore(
    ownerId,
    firstSync.state,
    store,
  );
  assert.equal(saved.ok, true);
  const loaded = await loadUserWalletStateWithStore(ownerId, store);
  assert.ok(
    loaded.state.personalAccounts.some(
      (account) =>
        account.providerId === 'virgin-atlantic' &&
        account.source === 'synced' &&
        account.membershipId === memberId,
    ),
  );
});
