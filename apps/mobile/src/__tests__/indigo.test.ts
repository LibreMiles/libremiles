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
import { applyAirIndiaSync } from '../loyalty-accounts/air-india/sync';
import {
  INDIGO_DASHBOARD_URL,
  INDIGO_OFFICIAL_HOST,
  INDIGO_OFFICIAL_ORIGIN,
  indigoDestination,
  indigoEntries,
  indigoIntegration,
  isIndiGoSummaryPath,
  shouldAllowIndiGoNavigation,
} from '../loyalty-accounts/indigo';
import { INDIGO_SUMMARY_SCRIPT } from '../loyalty-accounts/indigo/summaryScript';
import {
  applyIndiGoSync,
  normalizeIndiGoTier,
  readIndiGoSummary,
} from '../loyalty-accounts/indigo/sync';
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

function runIndiGoScript(options: {
  origin: string;
  pathname: string;
  innerText: string;
  hasAuthInput?: boolean;
  isTopFrame?: boolean;
}): string[] {
  const messages: string[] = [];
  const authInput = options.hasAuthInput
    ? {
        closest: () => null,
        getClientRects: () => [{}],
      }
    : null;

  const mockWindow: Record<string, unknown> = {
    ReactNativeWebView: {
      postMessage: (msg: string) => messages.push(msg),
    },
    addEventListener: () => undefined,
  };
  mockWindow.top = options.isTopFrame === false ? {} : mockWindow;

  const context = vm.createContext({
    location: { origin: options.origin, pathname: options.pathname },
    window: mockWindow,
    document: {
      body: { innerText: options.innerText },
      querySelectorAll: () => (authInput ? [authInput] : []),
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    setInterval: () => 1,
    clearInterval: () => undefined,
  });

  vm.runInContext(INDIGO_SUMMARY_SCRIPT, context);
  return messages;
}

test('IndiGo adapter registry, origin gate, and observed profile route gate fail closed', () => {
  const adapter = getPartnerIntegration('indigo');
  assert.deepEqual(adapter, indigoIntegration);
  assert.equal(
    adapter?.loginEntry.officialUrl,
    `${INDIGO_OFFICIAL_ORIGIN}/loyalty`,
  );
  assert.deepEqual(indigoEntries, [
    INDIGO_DASHBOARD_URL,
    `${INDIGO_OFFICIAL_ORIGIN}/`,
  ]);
  assert.equal(adapter?.loginEntry.officialHost, INDIGO_OFFICIAL_HOST);
  assert.equal(adapter?.automaticSyncAvailable, true);
  assert.doesNotMatch(
    adapter?.loginEntry.accountInstructions ?? '',
    /DOM|markup/i,
  );
  assert.deepEqual(getProviderAutoSyncStatus('indigo'), {
    supported: true,
    label: 'Sync supported',
  });

  assert.equal(
    indigoDestination(`${INDIGO_OFFICIAL_ORIGIN}/loyalty.html`),
    'indigo',
  );
  assert.equal(
    indigoDestination(`http://${INDIGO_OFFICIAL_HOST}/loyalty.html`),
    'blocked',
  );
  assert.equal(
    indigoDestination(`https://sub.${INDIGO_OFFICIAL_HOST}/loyalty.html`),
    'blocked',
  );
  assert.equal(
    indigoDestination(
      `https://${INDIGO_OFFICIAL_HOST}.evil.example/loyalty.html`,
    ),
    'blocked',
  );
  assert.equal(
    indigoDestination(`https://user:pass@${INDIGO_OFFICIAL_HOST}/loyalty.html`),
    'blocked',
  );
  assert.equal(
    indigoDestination(`https://${INDIGO_OFFICIAL_HOST}:8443/loyalty.html`),
    'blocked',
  );

  // Only the observed first-party profile route is allowed
  assert.equal(
    isIndiGoSummaryPath(`${INDIGO_OFFICIAL_ORIGIN}/account/my-profile.html`),
    true,
  );
  assert.equal(
    isIndiGoSummaryPath(`${INDIGO_OFFICIAL_ORIGIN}/loyalty/dashboard.html`),
    true,
  );
  assert.equal(
    isIndiGoSummaryPath(`${INDIGO_OFFICIAL_ORIGIN}/account/my-profile`),
    false,
  );
  assert.equal(
    isIndiGoSummaryPath(
      `${INDIGO_OFFICIAL_ORIGIN}/loyalty/loyalty-dashboard.html`,
    ),
    false,
  );
  assert.equal(
    isIndiGoSummaryPath(`${INDIGO_OFFICIAL_ORIGIN}/bluchip/dashboard`),
    false,
  );
  assert.equal(isIndiGoSummaryPath(`${INDIGO_OFFICIAL_ORIGIN}/loyalty`), false);
  assert.equal(
    isIndiGoSummaryPath(`${INDIGO_OFFICIAL_ORIGIN}/loyalty.html`),
    false,
  );
  assert.equal(isIndiGoSummaryPath(`${INDIGO_OFFICIAL_ORIGIN}/`), false);
  assert.equal(
    isIndiGoSummaryPath('https://other.example/account/my-profile.html'),
    false,
  );
  assert.equal(
    isIndiGoSummaryPath('https://other.example/loyalty/dashboard.html'),
    false,
  );
});

test('shouldAllowIndiGoNavigation handles benign about:blank iframes without broadening origin gates', () => {
  assert.deepEqual(
    shouldAllowIndiGoNavigation('https://myaccount.goindigo.in/', false),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.equal(
    shouldAllowIndiGoNavigation('https://myaccount.goindigo.in/', true).allow,
    false,
  );
  assert.equal(
    shouldAllowIndiGoNavigation(
      'https://myaccount.goindigo.in.evil.example/',
      false,
    ).allow,
    false,
  );
  assert.equal(indigoDestination('https://myaccount.goindigo.in/'), 'blocked');
  // Exact first-party origin remains allowed for top frame and subframes
  assert.deepEqual(
    shouldAllowIndiGoNavigation(`${INDIGO_OFFICIAL_ORIGIN}/loyalty`, true),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(
    shouldAllowIndiGoNavigation(`${INDIGO_OFFICIAL_ORIGIN}/`, false),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );

  // Benign about:blank iframe allowed without flagging blocked or granting first-party origin
  assert.deepEqual(shouldAllowIndiGoNavigation('about:blank', false), {
    allow: true,
    blockedTopFrame: false,
  });
  assert.equal(indigoDestination('about:blank'), 'blocked');
  assert.equal(isIndiGoSummaryPath('about:blank'), false);

  // Top-frame about:blank suppressed from false outside-IndiGo warning, still not allowed to navigate
  assert.deepEqual(shouldAllowIndiGoNavigation('about:blank', true), {
    allow: false,
    blockedTopFrame: false,
  });

  // External / non-HTTPS / lookalike hosts remain blocked in both top frame and subframes
  assert.deepEqual(
    shouldAllowIndiGoNavigation('https://auth.third-party.example/login', true),
    {
      allow: false,
      blockedTopFrame: true,
    },
  );
  assert.deepEqual(
    shouldAllowIndiGoNavigation(
      'https://auth.third-party.example/login',
      false,
    ),
    {
      allow: false,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(shouldAllowIndiGoNavigation('about:srcdoc', true), {
    allow: false,
    blockedTopFrame: true,
  });
});

test('IndiGo tier badges resolve Blu 3, Blu 2, and Blu 1 in both themes with fallback', () => {
  for (const [raw, expected] of [
    ['Blu 3', 'Blu 3'],
    ['blu3', 'Blu 3'],
    ['Blu 2', 'Blu 2'],
    ['BLU 1', 'Blu 1'],
  ] as const) {
    assert.equal(normalizeIndiGoTier(raw), expected);
    const light = resolvePartnerTierBadge('indigo', raw, 'light');
    const dark = resolvePartnerTierBadge('indigo', raw, 'dark');
    assert.equal(light?.label, expected);
    assert.equal(light?.known, true);
    assert.ok(light?.colors);
    assert.equal(dark?.label, expected);
    assert.equal(dark?.known, true);
    assert.ok(dark?.colors);
  }

  const unknown = resolvePartnerTierBadge('indigo', 'Blu 9', 'light');
  assert.equal(unknown?.label, 'Blu 9');
  assert.equal(unknown?.known, false);
  assert.equal(unknown?.colors, null);
});

test('readIndiGoSummary validates strict schema bounds', () => {
  const valid = readIndiGoSummary(
    JSON.stringify({
      type: 'indigo-summary',
      memberId: '123456789',
      balance: 24500,
      tier: 'Blu 2',
      pointsExpiry: { amount: 1200, month: 9, year: 2027 },
    }),
  );
  assert.deepEqual(valid, {
    memberId: '123456789',
    balance: 24500,
    tier: 'Blu 2',
    pointsExpiry: { amount: 1200, month: 9, year: 2027 },
  });

  assert.equal(
    readIndiGoSummary(
      JSON.stringify({
        type: 'air-india-summary',
        memberId: '123456789',
        balance: 100,
      }),
    ),
    null,
  );
  assert.equal(
    readIndiGoSummary(
      JSON.stringify({
        type: 'indigo-summary',
        memberId: '12345',
        balance: 100,
      }),
    ),
    null,
  );
  assert.equal(
    readIndiGoSummary(
      JSON.stringify({
        type: 'indigo-summary',
        memberId: '123456789',
        balance: -1,
      }),
    ),
    null,
  );
  assert.equal(
    readIndiGoSummary(
      JSON.stringify({
        type: 'indigo-summary',
        memberId: '123456789',
        balance: 50_000_001,
      }),
    ),
    null,
  );
  assert.equal(
    readIndiGoSummary(
      JSON.stringify({
        type: 'indigo-summary',
        memberId: '123456789',
        balance: 12.5,
      }),
    ),
    null,
  );
  assert.equal(readIndiGoSummary('x'.repeat(513)), null);
});

test('INDIGO_SUMMARY_SCRIPT enforces zero clicks, no storage/network reads, and extracts synthetic public labels on /account/my-profile.html', () => {
  assert.deepEqual(
    runIndiGoScript({
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/loyalty',
      innerText: 'IndiGo BluChip ID:\n123456789\nLog out',
    }),
    ['indigo-signed-in'],
  );
  assert.deepEqual(
    runIndiGoScript({
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/loyalty',
      innerText: 'IndiGo BluChip ID:\n123456789\nLog out',
      hasAuthInput: true,
    }),
    ['indigo-verification'],
  );
  assert.deepEqual(
    runIndiGoScript({
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/loyalty',
      innerText: 'Login\nIndiGo BluChip ID:',
    }),
    ['indigo-verification'],
  );
  const actualDashboardLayout = runIndiGoScript({
    origin: INDIGO_OFFICIAL_ORIGIN,
    pathname: '/loyalty/dashboard.html',
    innerText:
      'IndiGo BluChip Blu 3 Member\nHi Example Member\nIndiGo BluChip Membership No.:\n123456789\nIndiGo BluChips expiring soon\n0\nLifetime Redemptions\n0\n10,783\nIndiGo BluChips Balance',
  });
  const saved = actualDashboardLayout.find((message) =>
    message.startsWith('{'),
  );
  assert.ok(saved);
  const result = JSON.parse(saved);
  assert.equal(result.balance, 10783);
  assert.equal(result.tier, 'Blu 3');
  assert.equal(result.memberId, '123456789');
  const dashboard = runIndiGoScript({
    origin: INDIGO_OFFICIAL_ORIGIN,
    pathname: '/loyalty/dashboard.html',
    innerText:
      'Dashboard\nIndiGo BluChip ID: 123456789\nAvailable BluChips: 500',
  });
  assert.ok(
    dashboard.some((message) => message.includes('"type":"indigo-summary"')),
  );
  assert.equal(INDIGO_SUMMARY_SCRIPT.includes('.click('), false);
  assert.equal(INDIGO_SUMMARY_SCRIPT.includes('document.cookie'), false);
  assert.equal(INDIGO_SUMMARY_SCRIPT.includes('localStorage'), false);
  assert.equal(INDIGO_SUMMARY_SCRIPT.includes('sessionStorage'), false);
  assert.equal(INDIGO_SUMMARY_SCRIPT.includes('fetch('), false);
  assert.equal(INDIGO_SUMMARY_SCRIPT.includes('XMLHttpRequest'), false);

  // Wrong origin or iframe -> silent no-op
  assert.deepEqual(
    runIndiGoScript({
      origin: 'https://evil.example',
      pathname: '/account/my-profile.html',
      innerText:
        'My Profile\nIndiGo BluChip ID: 123456789\nAvailable BluChips: 500',
    }),
    [],
  );
  assert.deepEqual(
    runIndiGoScript({
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/account/my-profile.html',
      innerText:
        'My Profile\nIndiGo BluChip ID: 123456789\nAvailable BluChips: 500',
      isTopFrame: false,
    }),
    [],
  );

  // Visible auth input -> verification stage, no extraction
  assert.deepEqual(
    runIndiGoScript({
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/account/my-profile.html',
      innerText:
        'My Profile\nIndiGo BluChip ID: 123456789\nAvailable BluChips: 500',
      hasAuthInput: true,
    }),
    ['indigo-verification'],
  );

  // Unauthenticated IndiGo dashboard skeleton ("undefined" / "undefined:" / "0") -> pause for sign-in
  assert.deepEqual(
    runIndiGoScript({
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/loyalty/dashboard.html',
      innerText: 'undefined\nundefined:\n0\nExplore\nProfile',
    }),
    ['indigo-verification'],
  );

  // Unauthenticated IndiGo profile screen ("Hello there," / "Login as:" / "Customer") -> pause for sign-in
  assert.deepEqual(
    runIndiGoScript({
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/account/my-profile.html',
      innerText:
        'Hello there,\nLog in to save up to 10% on your bookings.\nLogin as:\nCustomer',
    }),
    ['indigo-verification'],
  );

  // Unobserved or landing paths -> verification stage, no extraction
  for (const rejectedPath of [
    '/loyalty.html',
    '/loyalty/loyalty-dashboard.html',
    '/bluchip/dashboard',
  ]) {
    assert.deepEqual(
      runIndiGoScript({
        origin: INDIGO_OFFICIAL_ORIGIN,
        pathname: rejectedPath,
        innerText:
          'My Profile\nIndiGo BluChip ID: 123456789\nAvailable BluChips: 500',
      }),
      ['indigo-verification'],
    );
  }

  // Missing summary heading on profile route -> unavailable
  assert.deepEqual(
    runIndiGoScript({
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/account/my-profile.html',
      innerText: 'IndiGo BluChip ID: 123456789\nAvailable BluChips: 18,450',
    }),
    ['indigo-checking'],
  );

  // Ambiguous member IDs -> unavailable
  assert.deepEqual(
    runIndiGoScript({
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/account/my-profile.html',
      innerText:
        'My Account\nIndiGo BluChip ID: 123456789\nMembership Number: 987654321\nAvailable BluChips: 18,450',
    }),
    ['indigo-checking'],
  );

  // Ambiguous balances -> unavailable
  assert.deepEqual(
    runIndiGoScript({
      origin: INDIGO_OFFICIAL_ORIGIN,
      pathname: '/account/my-profile.html',
      innerText:
        'My Account\nIndiGo BluChip ID: 123456789\nAvailable BluChips: 500\nTotal BluChips: 700',
    }),
    ['indigo-checking'],
  );

  // Synthetic fixture 1: full profile with observed labels, tier, promo exclusion, and explicit expiry
  const fullMsgs = runIndiGoScript({
    origin: INDIGO_OFFICIAL_ORIGIN,
    pathname: '/account/my-profile.html',
    innerText: [
      'My Account',
      'My Profile',
      'IndiGo BluChip ID: 123456789',
      'Available BluChips: 18,450',
      'Current Tier: Blu 2',
      'Earn up to 12 BluChips per ₹100 on flights',
      'Upgrade to Blu 1 to unlock 30% off add-ons',
      'BluChips expiring soon',
      '2,000 BluChips',
      'in March 2028',
    ].join('\n'),
  });
  assert.equal(fullMsgs[0], 'indigo-checking');
  assert.deepEqual(readIndiGoSummary(fullMsgs[1]!), {
    memberId: '123456789',
    balance: 18450,
    tier: 'Blu 2',
    pointsExpiry: { amount: 2000, month: 3, year: 2028 },
  });

  // Synthetic fixture 2: partial optional values (balance + ID only, lifetime validity prose)
  const minimalMsgs = runIndiGoScript({
    origin: INDIGO_OFFICIAL_ORIGIN,
    pathname: '/account/my-profile.html',
    innerText: [
      'IndiGo BluChip',
      'IndiGo BluChip ID',
      '987654321',
      'Total BluChips Balance',
      '4,200',
      'Lifetime validity with active account',
    ].join('\n'),
  });
  assert.equal(minimalMsgs[0], 'indigo-checking');
  assert.deepEqual(readIndiGoSummary(minimalMsgs[1]!), {
    memberId: '987654321',
    balance: 4200,
  });
});

test('applyIndiGoSync and walletStore preserve legacy Air India, manual accounts, timestamps, and reject mismatches', async () => {
  const ownerId = 'owner-1';
  const airIndiaKey = hashKey(ownerId, '555666777');
  const indigoKey = hashKey(ownerId, 'indigo', '123456789');
  const otherIndiGoKey = hashKey(ownerId, 'indigo', '987654321');
  assert.notEqual(airIndiaKey, hashKey(ownerId, '123456789'));
  assert.notEqual(indigoKey, hashKey(ownerId, '123456789'));

  // Seed legacy synced Air India + manual account
  let state = createDefaultUserWalletState(ownerId);
  const aiResult = applyAirIndiaSync(
    state,
    airIndiaKey,
    { balance: 15000, tier: 'Gold' },
    undefined,
    '2026-12-01T10:00:00.000Z',
  );
  assert.ok(aiResult);
  state = aiResult.state;

  const manualResult = upsertPersonalAccount(state.personalAccounts, {
    programName: 'Custom Hotel Club',
    providerId: 'custom',
    category: 'other',
    balance: 50000,
    unit: 'points',
    expiryDate: null,
  });
  state = { ...state, personalAccounts: manualResult.accounts };

  // First IndiGo sync
  const firstSync = applyIndiGoSync(
    state,
    indigoKey,
    {
      balance: 10000,
      tier: 'Blu 2',
      pointsExpiry: { amount: 500, month: 6, year: 2027 },
    },
    undefined,
    '2026-12-10T08:00:00.000Z',
  );
  assert.ok(firstSync);
  assert.equal(firstSync.account.unit, 'BluChips');
  assert.equal(firstSync.account.membershipTier, 'Blu 2');
  assert.equal(firstSync.account.lastSyncedAt, '2026-12-10T08:00:00.000Z');

  // Partial update preserves optional tier/expiry & respects preserveSyncTimestamp
  const partialSync = applyIndiGoSync(
    firstSync.state,
    indigoKey,
    { balance: 10500 },
    firstSync.account.id,
    '2026-12-11T09:00:00.000Z',
    { preserveSyncTimestamp: true },
  );
  assert.ok(partialSync);
  assert.equal(partialSync.account.balance, 10500);
  assert.equal(partialSync.account.membershipTier, 'Blu 2');
  assert.deepEqual(partialSync.account.pointsExpiry, {
    amount: 500,
    month: 6,
    year: 2027,
  });
  assert.equal(partialSync.account.lastSyncedAt, '2026-12-10T08:00:00.000Z');

  // Mismatched member key or accountId rejected
  assert.equal(
    applyIndiGoSync(partialSync.state, otherIndiGoKey, { balance: 100 }),
    null,
  );
  assert.equal(
    applyIndiGoSync(
      partialSync.state,
      indigoKey,
      { balance: 100 },
      'wrong-account-id',
    ),
    null,
  );
  assert.equal(
    applyIndiGoSync(state, 'not-a-sha256-hash', { balance: 100 }),
    null,
  );

  // Round-trip persistence keeps synced IndiGo, legacy Air India, and manual accounts
  const store = createMemoryStore();
  const saved = await saveUserWalletStateWithStore(
    ownerId,
    partialSync.state,
    store,
  );
  assert.equal(saved.ok, true);

  const loaded = await loadUserWalletStateWithStore(ownerId, store);
  assert.equal(loaded.ok, true);
  assert.equal(loaded.state.personalAccounts.length, 3);
  assert.ok(
    loaded.state.personalAccounts.some(
      (a) => a.providerId === 'air-india' && a.source === 'synced',
    ),
  );
  assert.ok(
    loaded.state.personalAccounts.some(
      (a) =>
        a.providerId === 'indigo' &&
        a.source === 'synced' &&
        a.balance === 10500,
    ),
  );
  assert.ok(
    loaded.state.personalAccounts.some(
      (a) => a.providerId === 'custom' && a.source === 'manual',
    ),
  );

  // Invalid syncMemberKey on synced IndiGo account is dropped on load
  const corrupted = {
    ...partialSync.state,
    personalAccounts: partialSync.state.personalAccounts.map((a) =>
      a.providerId === 'indigo' ? { ...a, syncMemberKey: 'bad-key' } : a,
    ),
  };
  await store.setItem(
    `libremiles.wallet.user.v1:${ownerId}`,
    JSON.stringify(corrupted),
  );
  const reloaded = await loadUserWalletStateWithStore(ownerId, store);
  assert.equal(
    reloaded.state.personalAccounts.some((a) => a.providerId === 'indigo'),
    false,
  );
  assert.equal(
    reloaded.state.personalAccounts.some((a) => a.providerId === 'air-india'),
    true,
  );

  const cloudCopyState = {
    ...partialSync.state,
    personalAccounts: [
      {
        id: 'cloud-aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
        programName: 'IndiGo BluChip',
        providerId: 'indigo' as const,
        category: 'airline' as const,
        balance: 10783,
        unit: 'BluChips',
        expiryDate: null,
        expiryConfirmed: false,
        source: 'synced' as const,
        syncStatus: 'stale' as const,
        statusText: 'Cloud copy · Reconnect to refresh',
        updatedAt: '2026-12-19T10:40:34.846Z',
        membershipTier: 'Blu 3',
      },
    ],
  };
  const savedCloudCopy = await saveUserWalletStateWithStore(
    ownerId,
    cloudCopyState,
    store,
  );
  assert.equal(savedCloudCopy.ok, true);
  const loadedCloudCopy = await loadUserWalletStateWithStore(ownerId, store);
  assert.equal(loadedCloudCopy.ok, true);
  assert.equal(loadedCloudCopy.state.personalAccounts.length, 1);
  assert.equal(
    loadedCloudCopy.state.personalAccounts[0]?.id,
    'cloud-aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
  );
  assert.equal(loadedCloudCopy.state.personalAccounts[0]?.balance, 10783);
});
