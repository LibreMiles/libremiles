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
  isQatarDomainUrl,
  isQatarLoginUrl,
  isQatarSummaryPath,
  QATAR_ACCOUNT_URL,
  QATAR_LOGIN_URL,
  QATAR_OFFICIAL_HOST,
  QATAR_OFFICIAL_ORIGIN,
  QATAR_ROOT_DOMAIN,
  QATAR_SUMMARY_PATH_RE,
  qatarBalanceUrl,
  qatarDestination,
  qatarEntries,
  qatarIntegration,
  qatarRetryDelay,
  shouldAllowQatarNavigation,
} from '../loyalty-accounts/qatar-airways';
import {
  buildQatarPilotScript,
  QATAR_SUMMARY_SCRIPT,
} from '../loyalty-accounts/qatar-airways/summaryScript';
import {
  applyQatarSync,
  normalizeQatarTier,
  readQatarBalanceIdentity,
  readQatarSummary,
  type QatarTier,
} from '../loyalty-accounts/qatar-airways/sync';
import { QATAR_TIER_BADGES } from '../loyalty-accounts/qatar-airways/tiers';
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

function runQatarScript(options: {
  origin: string;
  pathname: string;
  innerText: string;
  frames?: string[];
  hasAuthInput?: boolean;
  hasContactInput?: boolean;
  balancePage?: Parameters<typeof buildQatarPilotScript>[1];
  qatarBalanceText?: string;
  qatarValidUntil?: string;
  isTopFrame?: boolean;
  handoff?: string;
  elapsedMs?: number;
  settleSteps?: number;
}): { messages: string[]; handoff: unknown } {
  const messages: string[] = [];
  const visibleInput =
    options.hasAuthInput || options.hasContactInput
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
      querySelector: (selector: string) =>
        selector === '.privilege_details .privilege-valid-date-field' &&
        options.qatarValidUntil !== undefined
          ? { innerText: options.qatarValidUntil, getClientRects: () => [{}] }
          : null,
      querySelectorAll: (selector: string) => {
        if (selector === '.privilege_details > .balance') {
          return options.qatarBalanceText === undefined
            ? []
            : [
                {
                  innerText: options.qatarBalanceText,
                  getClientRects: () => [{}],
                },
              ];
        }
        const present = selector.includes('type="password"')
          ? options.hasAuthInput
          : options.hasContactInput;
        return present && visibleInput ? [visibleInput] : [];
      },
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
  vm.runInContext(
    buildQatarPilotScript(undefined, options.balancePage),
    context,
  );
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

const DASHBOARD_PATH = '/en/Privilege-Club/postLogin/dashboardqrpcuser.html';
const LOGIN_PATH = '/en/Privilege-Club/login.mobile.html';

test('reads the Qatar-only balance on the official balance page for the same dashboard identity', () => {
  const dashboard =
    QATAR_OFFICIAL_ORIGIN + DASHBOARD_PATH.replace('/en/', '/en-in/');
  const url = qatarBalanceUrl(dashboard);
  const pathname =
    '/en-in/Privilege-Club/postLogin/dashboardqrpcuser/avios-balance.html';
  assert.equal(url, QATAR_OFFICIAL_ORIGIN + pathname);
  assert.equal(qatarBalanceUrl(QATAR_ACCOUNT_URL), url);
  assert.equal(qatarBalanceUrl(QATAR_OFFICIAL_ORIGIN + LOGIN_PATH), null);

  const fixture = {
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname,
    innerText: 'British Airways\n600 Avios\nCombined\n1,800 Avios',
    balancePage: {
      path: pathname,
      memberId: '100004953',
      tier: 'Burgundy' as const,
    },
    qatarBalanceText: '1,200',
    qatarValidUntil: '12 November 2029',
    settleSteps: 12,
  };
  const result = runQatarScript(fixture);
  const summary = readQatarSummary(result.messages.at(-1)!);
  assert.deepEqual(summary, {
    memberId: '100004953',
    balance: 1200,
    tier: 'Burgundy',
    expiryDate: '2029-11-12',
  });
  const wallet = createDefaultUserWalletState('qatar-expiry-test');
  const saved = applyQatarSync(wallet, 'a'.repeat(64), summary!);
  assert.equal(saved?.account.expiryDate, '2029-11-12');
  assert.equal(saved?.account.expiryConfirmed, true);
  assert.equal(
    saved?.state.personalAccounts.length,
    wallet.personalAccounts.length + 1,
  );
  const invalid = runQatarScript({
    ...fixture,
    qatarValidUntil: '31 February 2029',
  });
  assert.deepEqual(readQatarSummary(invalid.messages.at(-1)!), {
    memberId: '100004953',
    balance: 1200,
    tier: 'Burgundy',
  });
  const missing = runQatarScript({
    ...fixture,
    qatarBalanceText: '',
    elapsedMs: 10001,
  });
  assert.deepEqual(missing.messages, ['qatar-summary-unavailable']);
});

const FULL_ACCOUNT = [
  'My dashboard',
  'Total Avios balance',
  '45,200',
  'Your digital card',
  'Anna Johnson',
  'Burgundy',
  '#100004953',
  '100 Qpoints',
  'Qcredits',
  '20',
  'Boost your Avios',
  'Earn 5,000 bonus Avios',
].join('\n');

const STATUS_ONLY = [
  'My dashboard',
  'Privilege Club number',
  '100004953',
  'Burgundy',
  'Qpoints',
  '100',
  'Qcredits',
  '20',
  'oneworld',
  'Earn',
  '3,000',
  'Bonus',
  '1,000',
  'Upgrade',
  '2,000',
].join('\n');

const TIER_ICONS = new Set<PartnerTierIconKind>([
  'badge-check',
  'feather-wing',
  'crest-star',
  'crown-crest',
  'diamond-crest',
]);

test('Qatar adapter registry, origin gate, and summary route gate fail closed', () => {
  const adapter = getPartnerIntegration('qatar-airways');
  assert.deepEqual(adapter, qatarIntegration);
  assert.equal(adapter?.providerId, 'qatar-airways');
  assert.equal(adapter?.loginEntry.officialUrl, QATAR_ACCOUNT_URL);
  assert.equal(adapter?.loginEntry.officialHost, QATAR_OFFICIAL_HOST);
  assert.equal(adapter?.automaticSyncAvailable, true);
  assert.equal(adapter?.tierBadges, QATAR_TIER_BADGES);
  assert.doesNotMatch(
    adapter?.loginEntry.accountInstructions ?? '',
    /DOM|markup/i,
  );
  assert.deepEqual(qatarEntries, [
    QATAR_ACCOUNT_URL,
    `${QATAR_OFFICIAL_ORIGIN}/`,
  ]);
  assert.deepEqual(getProviderAutoSyncStatus('qatar-airways'), {
    supported: true,
    label: 'Sync supported',
  });
  assert.equal(qatarRetryDelay(-1005, 0, true), 1000);
  assert.equal(qatarRetryDelay(-1005, 1, true), null);
  assert.equal(qatarRetryDelay(-1005, 0, false), null);
  assert.equal(qatarRetryDelay(-1001, 0, true), null);

  assert.equal(
    QATAR_ACCOUNT_URL,
    'https://www.qatarairways.com/en/Privilege-Club/postLogin/dashboardqrpcuser.html',
  );
  assert.equal(
    QATAR_LOGIN_URL,
    'https://www.qatarairways.com/en/Privilege-Club/login.mobile.html',
  );
  assert.equal(qatarDestination(QATAR_ACCOUNT_URL), 'qatar');
  assert.equal(qatarDestination(QATAR_LOGIN_URL), 'qatar');
  assert.equal(
    qatarDestination(`http://${QATAR_OFFICIAL_HOST}${DASHBOARD_PATH}`),
    'blocked',
  );
  assert.equal(
    qatarDestination(`https://${QATAR_ROOT_DOMAIN}${DASHBOARD_PATH}`),
    'blocked',
  );
  assert.equal(
    qatarDestination(`https://api.${QATAR_ROOT_DOMAIN}/`),
    'blocked',
  );
  assert.equal(
    qatarDestination(`https://${QATAR_OFFICIAL_HOST}.evil.example/`),
    'blocked',
  );
  assert.equal(
    qatarDestination(`https://user:pass@${QATAR_OFFICIAL_HOST}/`),
    'blocked',
  );
  assert.equal(
    qatarDestination(`https://${QATAR_OFFICIAL_HOST}:8443/`),
    'blocked',
  );
  assert.equal(qatarDestination('https://evil-qatarairways.com/'), 'blocked');
  assert.equal(qatarDestination('about:blank'), 'blocked');

  assert.equal(isQatarDomainUrl(`${QATAR_OFFICIAL_ORIGIN}/`), true);
  assert.equal(isQatarDomainUrl(`https://${QATAR_ROOT_DOMAIN}/`), true);
  assert.equal(
    isQatarDomainUrl(`https://www.${QATAR_ROOT_DOMAIN}${LOGIN_PATH}`),
    true,
  );
  assert.equal(
    isQatarDomainUrl(
      'https://WWW.QATARAIRWAYS.COM/en/Privilege-Club/login.mobile.html',
    ),
    true,
  );
  assert.equal(isQatarDomainUrl(`http://${QATAR_OFFICIAL_HOST}/`), false);
  assert.equal(
    isQatarDomainUrl(`https://user:pass@${QATAR_OFFICIAL_HOST}/`),
    false,
  );
  assert.equal(isQatarDomainUrl(`https://${QATAR_OFFICIAL_HOST}:8443/`), false);
  assert.equal(isQatarDomainUrl('https://evil-qatarairways.com/'), false);
  assert.equal(isQatarDomainUrl('https://qatarairways.com.evil.com/'), false);
  assert.equal(
    isQatarDomainUrl('https://www.qatarairways.com.evil.com/'),
    false,
  );
  assert.equal(isQatarDomainUrl('https://notqatarairways.com/'), false);
  assert.equal(isQatarDomainUrl('about:blank'), false);

  assert.equal(QATAR_SUMMARY_PATH_RE.test(DASHBOARD_PATH), true);
  assert.equal(isQatarSummaryPath(QATAR_ACCOUNT_URL), true);
  assert.equal(
    isQatarSummaryPath(`${QATAR_OFFICIAL_ORIGIN}${DASHBOARD_PATH}?foo=1`),
    true,
  );
  assert.equal(
    isQatarSummaryPath(
      `${QATAR_OFFICIAL_ORIGIN}/en-us/Privilege-Club/postLogin/dashboardqrpcuser.html`,
    ),
    true,
  );
  assert.equal(
    isQatarSummaryPath(
      `${QATAR_OFFICIAL_ORIGIN}/en/privilege-club/postLogin/dashboardqrpcuser.html`,
    ),
    true,
  );
  assert.equal(isQatarSummaryPath(`${QATAR_OFFICIAL_ORIGIN}/`), false);
  assert.equal(
    isQatarSummaryPath(`${QATAR_OFFICIAL_ORIGIN}/en/Privilege-Club.html`),
    false,
  );
  assert.equal(isQatarSummaryPath(QATAR_LOGIN_URL), false);
  assert.equal(
    isQatarSummaryPath(`${QATAR_OFFICIAL_ORIGIN}/en/Privilege-Club/login.html`),
    false,
  );
  assert.equal(
    isQatarSummaryPath(
      `${QATAR_OFFICIAL_ORIGIN}/en/Privilege-Club/loginpage.html`,
    ),
    false,
  );
  assert.equal(
    isQatarSummaryPath(`https://api.${QATAR_ROOT_DOMAIN}${DASHBOARD_PATH}`),
    false,
  );
  assert.equal(
    isQatarSummaryPath(`https://${QATAR_ROOT_DOMAIN}${DASHBOARD_PATH}`),
    false,
  );
  assert.equal(
    isQatarSummaryPath(
      `https://user:pass@${QATAR_OFFICIAL_HOST}${DASHBOARD_PATH}`,
    ),
    false,
  );
  assert.equal(
    isQatarSummaryPath(`https://${QATAR_OFFICIAL_HOST}:8443${DASHBOARD_PATH}`),
    false,
  );
  assert.equal(
    isQatarSummaryPath(`http://${QATAR_OFFICIAL_HOST}${DASHBOARD_PATH}`),
    false,
  );
  assert.equal(
    isQatarSummaryPath(`https://evil-qatarairways.com${DASHBOARD_PATH}`),
    false,
  );
  assert.equal(
    isQatarSummaryPath(`https://qatarairways.com.evil.com${DASHBOARD_PATH}`),
    false,
  );

  assert.equal(isQatarLoginUrl(QATAR_LOGIN_URL), true);
  assert.equal(
    isQatarLoginUrl(`${QATAR_OFFICIAL_ORIGIN}/en/Privilege-Club/login.html`),
    true,
  );
  assert.equal(
    isQatarLoginUrl(
      `${QATAR_OFFICIAL_ORIGIN}/en/Privilege-Club/loginpage.html`,
    ),
    true,
  );
  assert.equal(
    isQatarLoginUrl(
      `${QATAR_OFFICIAL_ORIGIN}/en-us/Privilege-Club/login.mobile.html`,
    ),
    true,
  );
  assert.equal(isQatarLoginUrl(QATAR_ACCOUNT_URL), false);
  assert.equal(
    isQatarLoginUrl(`http://${QATAR_OFFICIAL_HOST}${LOGIN_PATH}`),
    false,
  );
  assert.equal(
    isQatarLoginUrl(
      'https://evil-qatarairways.com/en/Privilege-Club/login.mobile.html',
    ),
    false,
  );
  assert.equal(
    isQatarLoginUrl(
      'https://qatarairways.com.evil.com/en/Privilege-Club/login.mobile.html',
    ),
    false,
  );
});

test('shouldAllowQatarNavigation allows Qatar Airways domains and rejects lookalikes', () => {
  assert.deepEqual(shouldAllowQatarNavigation(QATAR_ACCOUNT_URL, true), {
    allow: true,
    blockedTopFrame: false,
  });
  assert.deepEqual(shouldAllowQatarNavigation(QATAR_LOGIN_URL, true), {
    allow: true,
    blockedTopFrame: false,
  });
  assert.equal(
    shouldAllowQatarNavigation(`https://${QATAR_ROOT_DOMAIN}/`, true).allow,
    true,
  );
  assert.equal(
    shouldAllowQatarNavigation('https://user:pass@www.qatarairways.com/', true)
      .allow,
    false,
  );
  assert.equal(
    shouldAllowQatarNavigation('https://www.qatarairways.com:8443/', true)
      .allow,
    false,
  );
  assert.equal(
    shouldAllowQatarNavigation('https://evil-qatarairways.com/', true)
      .blockedTopFrame,
    true,
  );
  assert.equal(
    shouldAllowQatarNavigation('https://qatarairways.com.evil.com/', true)
      .blockedTopFrame,
    true,
  );
  assert.equal(
    shouldAllowQatarNavigation('https://www.avios.com/', true).blockedTopFrame,
    true,
  );
  const recaptcha = 'https://www.recaptcha.net/recaptcha/api2/anchor';
  assert.equal(shouldAllowQatarNavigation(recaptcha, false).allow, true);
  assert.equal(
    shouldAllowQatarNavigation(recaptcha, true).blockedTopFrame,
    true,
  );
  assert.equal(
    shouldAllowQatarNavigation('https://www.recaptcha.net:8443/', false).allow,
    false,
  );
  assert.equal(
    shouldAllowQatarNavigation('https://user:pass@www.recaptcha.net/', false)
      .allow,
    false,
  );
  assert.equal(
    shouldAllowQatarNavigation('https://www.recaptcha.net.example.com/', false)
      .allow,
    false,
  );
  assert.equal(
    shouldAllowQatarNavigation('https://5035110.fls.doubleclick.net/', false)
      .allow,
    false,
  );
  assert.deepEqual(shouldAllowQatarNavigation('about:blank', false), {
    allow: true,
    blockedTopFrame: false,
  });
  assert.deepEqual(shouldAllowQatarNavigation('about:blank', true), {
    allow: false,
    blockedTopFrame: false,
  });
});

test('Qatar tier badges resolve every Privilege Club tier in both themes with fallback', () => {
  assert.deepEqual(Object.keys(QATAR_TIER_BADGES).sort(), [
    'burgundy',
    'gold',
    'platinum',
    'silver',
  ]);

  for (const [raw, expected, icon] of [
    ['Burgundy', 'Burgundy', 'badge-check'],
    ['Privilege Club Burgundy', 'Burgundy', 'badge-check'],
    ['Qatar Burgundy Member', 'Burgundy', 'badge-check'],
    ['Silver', 'Silver', 'crest-star'],
    ['Privilege Club Silver Status', 'Silver', 'crest-star'],
    ['Gold', 'Gold', 'crown-crest'],
    ['Privilege Club Gold Tier', 'Gold', 'crown-crest'],
    ['Platinum', 'Platinum', 'diamond-crest'],
    ['Qatar Platinum Member', 'Platinum', 'diamond-crest'],
  ] as const) {
    assert.equal(normalizeQatarTier(raw), expected);
    const light = resolvePartnerTierBadge('qatar-airways', expected, 'light');
    const dark = resolvePartnerTierBadge('qatar-airways', expected, 'dark');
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

  assert.equal(normalizeQatarTier('Elite Gold'), undefined);
  assert.equal(normalizeQatarTier('Classic'), undefined);
  assert.equal(normalizeQatarTier(12), undefined);
  assert.equal(normalizeQatarTier(''), undefined);
  const unknown = resolvePartnerTierBadge('qatar-airways', 'Infinite', 'light');
  assert.equal(unknown?.label, 'Infinite');
  assert.equal(unknown?.known, false);
  assert.equal(unknown?.colors, null);
  assert.equal(resolvePartnerTierBadge('qatar-airways', '   ', 'dark'), null);
});

test('readQatarSummary validates strict schema bounds and normalizes tier and expiry', () => {
  const valid = readQatarSummary(
    JSON.stringify({
      type: 'qatar-summary',
      memberId: '100004953',
      balance: 45200,
      tier: 'Privilege Club Burgundy Member',
      pointsExpiry: { amount: 1200, month: 12, year: 2027 },
    }),
  );
  assert.deepEqual(valid, {
    memberId: '100004953',
    balance: 45200,
    tier: 'Burgundy',
    pointsExpiry: { amount: 1200, month: 12, year: 2027 },
  });

  assert.deepEqual(
    readQatarSummary(
      JSON.stringify({
        type: 'qatar-summary',
        memberId: '1000049531',
        balance: 0,
        tier: 'Silver',
      }),
    ),
    { memberId: '1000049531', balance: 0, tier: 'Silver' },
  );

  const droppedExpiry = readQatarSummary(
    JSON.stringify({
      type: 'qatar-summary',
      memberId: '100004953',
      balance: 10,
      tier: 'nope',
      pointsExpiry: { amount: -1, month: 13, year: 1999 },
    }),
  );
  assert.deepEqual(droppedExpiry, { memberId: '100004953', balance: 10 });

  assert.equal(
    readQatarSummary(
      JSON.stringify({
        type: 'krisflyer-summary',
        memberId: '100004953',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readQatarSummary(
      JSON.stringify({
        type: 'qatar-summary',
        memberId: '10000 4953',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readQatarSummary(
      JSON.stringify({
        type: 'qatar-summary',
        memberId: '10000495',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readQatarSummary(
      JSON.stringify({
        type: 'qatar-summary',
        memberId: '100004953012',
        balance: 10,
      }),
    ),
    null,
  );
  assert.equal(
    readQatarSummary(
      JSON.stringify({
        type: 'qatar-summary',
        memberId: '100004953',
        balance: -1,
      }),
    ),
    null,
  );
  assert.equal(
    readQatarSummary(
      JSON.stringify({
        type: 'qatar-summary',
        memberId: '100004953',
        balance: 50_000_001,
      }),
    ),
    null,
  );
  assert.equal(
    readQatarSummary(
      JSON.stringify({
        type: 'qatar-summary',
        memberId: '100004953',
        balance: 12.5,
      }),
    ),
    null,
  );
  assert.equal(readQatarSummary('x'.repeat(513)), null);
  assert.equal(readQatarSummary('not-json'), null);
});

test('readPartnerPilotSignal recognizes Qatar handoff stages and summaries', () => {
  assert.equal(readPartnerPilotSignal('qatar-verification'), 'verification');
  assert.equal(readPartnerPilotSignal('qatar-signed-in'), 'signed-in');
  assert.equal(readPartnerPilotSignal('qatar-checking'), 'checking');
  assert.equal(
    readPartnerPilotSignal('qatar-summary-unavailable'),
    'unavailable',
  );
  assert.equal(
    readPartnerPilotSignal(
      JSON.stringify({
        type: 'qatar-summary',
        memberId: '100004953',
        balance: 10,
      }),
    ),
    'summary',
  );
  assert.equal(
    readPartnerPilotSignal('krisflyer-verification'),
    'verification',
  );
  assert.equal(readPartnerPilotSignal('not-a-signal'), null);
});

test('QATAR_SUMMARY_SCRIPT reads redeemable Avios only and fails closed everywhere else', () => {
  assert.equal(QATAR_SUMMARY_SCRIPT, buildQatarPilotScript());
  assert.match(
    buildQatarPilotScript('https://example.test'),
    /location\.origin !== "https:\/\/example\.test"/,
  );
  assert.equal(QATAR_SUMMARY_SCRIPT.includes('.click('), false);
  assert.equal(QATAR_SUMMARY_SCRIPT.includes('.submit('), false);
  assert.equal(QATAR_SUMMARY_SCRIPT.includes('document.cookie'), false);
  assert.equal(QATAR_SUMMARY_SCRIPT.includes('localStorage'), false);
  assert.equal(QATAR_SUMMARY_SCRIPT.includes('sessionStorage'), false);
  assert.equal(QATAR_SUMMARY_SCRIPT.includes('fetch('), false);
  assert.equal(QATAR_SUMMARY_SCRIPT.includes('XMLHttpRequest'), false);
  assert.match(
    QATAR_SUMMARY_SCRIPT,
    /location\.origin !== "https:\/\/www\.qatarairways\.com"/,
  );
  assert.match(QATAR_SUMMARY_SCRIPT, /window\.top !== window/);
  assert.match(QATAR_SUMMARY_SCRIPT, /libreMilesQatarPilot/);
  assert.match(QATAR_SUMMARY_SCRIPT, /libreMilesPartnerHandoff === 'paused'/);
  assert.match(QATAR_SUMMARY_SCRIPT, /login\(\?:page\)\?\(\?:\\\.mobile\)\?/);
  assert.match(QATAR_SUMMARY_SCRIPT, /MEMBER_ID_RE = \/\^\\d\{9,11\}\$\//);
  assert.match(QATAR_SUMMARY_SCRIPT, /1250/);
  assert.match(QATAR_SUMMARY_SCRIPT, /3000/);
  assert.match(QATAR_SUMMARY_SCRIPT, /qpoints/);
  assert.match(QATAR_SUMMARY_SCRIPT, /qcredits/);

  assert.deepEqual(
    runQatarScript({
      origin: 'https://evil-qatarairways.com',
      pathname: DASHBOARD_PATH,
      innerText: FULL_ACCOUNT,
    }).messages,
    [],
  );
  assert.deepEqual(
    runQatarScript({
      origin: QATAR_OFFICIAL_ORIGIN,
      pathname: DASHBOARD_PATH,
      innerText: FULL_ACCOUNT,
      isTopFrame: false,
    }).messages,
    [],
  );
  assert.deepEqual(
    runQatarScript({
      origin: QATAR_OFFICIAL_ORIGIN,
      pathname: DASHBOARD_PATH,
      innerText: FULL_ACCOUNT,
      handoff: 'paused',
    }).messages,
    [],
  );

  const auth = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: DASHBOARD_PATH,
    innerText: FULL_ACCOUNT,
    hasAuthInput: true,
  });
  assert.deepEqual(auth.messages, ['qatar-verification']);
  assert.equal(auth.handoff, 'paused');

  const signedInWithContactInput = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: DASHBOARD_PATH,
    innerText: FULL_ACCOUNT,
    hasContactInput: true,
    settleSteps: 6,
  });
  assert.equal(
    signedInWithContactInput.messages.includes('qatar-verification'),
    false,
  );
  assert.deepEqual(
    readQatarBalanceIdentity(signedInWithContactInput.messages[0]!),
    {
      memberId: '100004953',
      tier: 'Burgundy',
    },
  );

  const signIn = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: LOGIN_PATH,
    innerText: 'Enter an email address or a membership number.',
  });
  assert.deepEqual(signIn.messages, ['qatar-verification']);
  assert.equal(signIn.handoff, 'paused');

  const loading = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: DASHBOARD_PATH,
    innerText: 'Loading your account',
    elapsedMs: 0,
  });
  assert.deepEqual(loading.messages, ['qatar-checking']);

  const graceBoundary = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: DASHBOARD_PATH,
    innerText: 'Loading your account',
    elapsedMs: 10000,
    settleSteps: 0,
  });
  assert.deepEqual(graceBoundary.messages, ['qatar-checking']);

  const timedOut = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: DASHBOARD_PATH,
    innerText: 'Loading your account',
    elapsedMs: 10001,
  });
  assert.deepEqual(timedOut.messages, ['qatar-summary-unavailable']);
  assert.notEqual(timedOut.handoff, 'paused');

  const noAmount = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: DASHBOARD_PATH,
    innerText: FULL_ACCOUNT.replace(
      'Total Avios balance\n45,200',
      'Last updated 24/11/2021 10:00AM',
    ),
    elapsedMs: 10001,
  });
  assert.deepEqual(readQatarBalanceIdentity(noAmount.messages[0]!), {
    memberId: '100004953',
    tier: 'Burgundy',
  });

  assert.deepEqual(
    runQatarScript({
      origin: QATAR_OFFICIAL_ORIGIN,
      pathname: '/en/Privilege-Club.html',
      innerText: FULL_ACCOUNT,
    }).messages,
    ['qatar-verification'],
  );
  assert.deepEqual(
    runQatarScript({
      origin: QATAR_OFFICIAL_ORIGIN,
      pathname: '/',
      innerText: 'Privilege Club number\n100004953\nLog out',
    }).messages,
    ['qatar-signed-in'],
  );

  const statusOnly = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: DASHBOARD_PATH,
    innerText: STATUS_ONLY,
    elapsedMs: 9000,
  });
  assert.deepEqual(readQatarBalanceIdentity(statusOnly.messages[0]!), {
    memberId: '100004953',
    tier: 'Burgundy',
  });

  const early = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: '/en/Privilege-Club/postLogin/account-summary.html',
    innerText: FULL_ACCOUNT,
    elapsedMs: 9000,
    settleSteps: 4,
  });
  assert.deepEqual(early.messages, ['qatar-checking']);

  const captured = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: '/en/Privilege-Club/postLogin/account-summary.html',
    innerText: FULL_ACCOUNT,
    elapsedMs: 9000,
    settleSteps: 5,
  });
  assert.equal(captured.messages[0], 'qatar-checking');
  assert.deepEqual(readQatarSummary(captured.messages[1]!), {
    memberId: '100004953',
    balance: 45200,
    tier: 'Burgundy',
  });

  const zeroEarly = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: '/en/Privilege-Club/postLogin/account-summary.html',
    innerText: FULL_ACCOUNT.replace('45,200', '0'),
    elapsedMs: 9000,
    settleSteps: 11,
  });
  assert.deepEqual(zeroEarly.messages, ['qatar-checking']);

  const zeroReady = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: '/en/Privilege-Club/postLogin/account-summary.html',
    innerText: FULL_ACCOUNT.replace('45,200', '0'),
    elapsedMs: 9000,
    settleSteps: 12,
  });
  assert.equal(readQatarSummary(zeroReady.messages[1]!)?.balance, 0);

  const availableAvios = runQatarScript({
    origin: QATAR_OFFICIAL_ORIGIN,
    pathname: '/en-us/Privilege-Club/postLogin/account-summary.html',
    innerText: [
      'My dashboard',
      'Privilege Club number',
      '100004953',
      'Available Avios: 500',
      'Gold',
      'Qpoints',
      '40',
    ].join('\n'),
    elapsedMs: 9000,
  });
  assert.deepEqual(readQatarSummary(availableAvios.messages[1]!), {
    memberId: '100004953',
    balance: 500,
    tier: 'Gold',
  });
});

test('applyQatarSync creates, updates, caps history, persists membershipId, and rejects mismatches', async () => {
  const ownerId = 'owner-1';
  const memberId = '100004953';
  const otherMemberId = '100004954';
  const qatarKey = hashKey(ownerId, 'qatar-airways', memberId);
  const otherKey = hashKey(ownerId, 'qatar-airways', otherMemberId);
  assert.notEqual(qatarKey, hashKey(ownerId, 'singapore-airlines', memberId));
  assert.match(qatarKey, /^[a-f0-9]{64}$/);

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

  const firstSync = applyQatarSync(
    state,
    qatarKey,
    {
      memberId,
      balance: 10000,
      tier: 'Gold' as QatarTier,
      pointsExpiry: { amount: 500, month: 6, year: 2027 },
    },
    undefined,
    '2026-12-10T08:00:00.000Z',
  );
  assert.ok(firstSync);
  assert.equal(firstSync.account.id, `qatar-airways-${qatarKey}`);
  assert.equal(firstSync.account.programName, 'Qatar Privilege Club');
  assert.equal(firstSync.account.providerId, 'qatar-airways');
  assert.equal(firstSync.account.category, 'airline');
  assert.equal(firstSync.account.unit, 'Avios');
  assert.equal(firstSync.account.statusText, 'Synced from Qatar Airways');
  assert.equal(firstSync.account.membershipId, memberId);
  assert.equal(firstSync.account.membershipTier, 'Gold');
  assert.equal(firstSync.account.source, 'synced');
  assert.deepEqual(firstSync.account.history, [10000]);

  const partialSync = applyQatarSync(
    firstSync.state,
    qatarKey,
    {
      balance: 10500,
      tier: 'nope' as QatarTier,
      pointsExpiry: { amount: -5, month: 13, year: 1800 },
    },
    firstSync.account.id,
    '2026-12-11T09:00:00.000Z',
    { preserveSyncTimestamp: true },
  );
  assert.ok(partialSync);
  assert.equal(partialSync.account.balance, 10500);
  assert.equal(partialSync.account.membershipId, memberId);
  assert.equal(partialSync.account.membershipTier, 'Gold');
  assert.deepEqual(partialSync.account.pointsExpiry, {
    amount: 500,
    month: 6,
    year: 2027,
  });

  assert.equal(
    applyQatarSync(partialSync.state, otherKey, {
      balance: 100,
      memberId: otherMemberId,
    }),
    null,
  );
  assert.equal(
    applyQatarSync(
      partialSync.state,
      qatarKey,
      { balance: 100 },
      'wrong-account-id',
    ),
    null,
  );
  assert.equal(
    applyQatarSync(state, 'not-a-sha256-hash', { balance: 100 }),
    null,
  );
  assert.equal(
    applyQatarSync(partialSync.state, qatarKey, { balance: -1 }),
    null,
  );

  const store = createMemoryStore();
  const saved = await saveUserWalletStateWithStore(
    ownerId,
    partialSync.state,
    store,
  );
  assert.equal(saved.ok, true);
  const loaded = await loadUserWalletStateWithStore(ownerId, store);
  assert.equal(loaded.ok, true);
  assert.ok(
    loaded.state.personalAccounts.some(
      (account) =>
        account.providerId === 'qatar-airways' &&
        account.source === 'synced' &&
        account.balance === 10500 &&
        account.membershipId === memberId,
    ),
  );
});
