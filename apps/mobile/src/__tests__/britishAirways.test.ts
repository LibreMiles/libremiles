import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import vm from 'node:vm';
import {
  createDefaultUserWalletState,
  sanitizeUserWalletState,
} from '../data/walletStore';
import { mapFullAccountWriteArgs } from '../data/partnerBalanceObservation';
import {
  createPartnerAuthHandoff,
  partnerContinueLoadScript,
  readPartnerPilotEnvelope,
  reducePartnerAuthHandoff,
} from '../loyalty-accounts/authHandoff';
import {
  BRITISH_AIRWAYS_ACCOUNT_URL,
  britishAirwaysIntegration,
  britishAirwaysPage,
  shouldAllowBritishAirwaysNavigation,
} from '../loyalty-accounts/british-airways';
import {
  buildBritishAirwaysObserver,
  readBritishAirwaysSummary,
} from '../loyalty-accounts/british-airways/summaryScript';
import { applyBritishAirwaysSync } from '../loyalty-accounts/british-airways/sync';
import {
  getPartnerIntegration,
  getProviderAutoSyncStatus,
} from '../loyalty-accounts/registry';

const accountText = [
  'Your account',
  'Membership number',
  '12345678',
  'Avios',
  '12,345',
  'Tier Points',
  '800',
  'Gold Guest List',
].join('\n');

function observe(
  text = accountText,
  url = BRITISH_AIRWAYS_ACCOUNT_URL,
  mode = 'active',
  topFrame = true,
  continueAfterTimeout = false,
): string[] {
  const messages: string[] = [];
  let tick: (() => void) | undefined;
  let now = 0;
  const window = {
    top: {} as object,
    libreMilesPartnerHandoff: mode,
    ReactNativeWebView: {
      postMessage: (value: string) => messages.push(value),
    },
  };
  if (topFrame) window.top = window;
  const context = vm.createContext({
    window,
    location: new URL(url),
    document: { body: { innerText: text } },
    Date: { now: () => now },
    setInterval: (callback: () => void) => {
      tick = callback;
    },
    clearInterval: () => {
      tick = undefined;
    },
  });
  const observer = buildBritishAirwaysObserver();
  vm.runInContext(observer, context);
  for (now = 250; now <= 15000; now += 250) tick?.();
  if (continueAfterTimeout) {
    vm.runInContext(partnerContinueLoadScript('resumed', observer), context);
    for (; now <= 20000; now += 250) tick?.();
  }
  return messages;
}

test('British Airways declares automatic sync in the partner registry', () => {
  const adapter = getPartnerIntegration('british-airways');
  assert.deepEqual(adapter, britishAirwaysIntegration);
  assert.equal(adapter?.providerId, 'british-airways');
  assert.equal(adapter?.loginEntry.officialUrl, BRITISH_AIRWAYS_ACCOUNT_URL);
  assert.equal(adapter?.loginEntry.officialHost, 'www.britishairways.com');
  assert.equal(adapter?.automaticSyncAvailable, true);
  assert.deepEqual(getProviderAutoSyncStatus('british-airways'), {
    supported: true,
    label: 'Sync supported',
  });
});

test('British Airways setup is iOS-only in development and release', () => {
  const registryPath = require.resolve('../loyalty-accounts/registry');
  for (const dev of [true, false]) {
    // Load the app's directory predicate in fresh processes so each runs with
    // its own build mode and a newly initialized registry.
    const result = execFileSync(
      process.execPath,
      [
        '-e',
        `
      global.__DEV__ = process.argv[2] === 'true';
      const { supportsPartnerSetup } = require(process.argv[1]);
      console.log(JSON.stringify(['ios', 'android', 'web'].map(platform =>
        supportsPartnerSetup('british-airways', platform)
      )));
    `,
        registryPath,
        String(dev),
      ],
      { encoding: 'utf8' },
    );
    assert.deepEqual(JSON.parse(result), [true, false, false], `dev=${dev}`);
  }
});

test('captures labeled Avios, membership, and tier, and ignores tier points', () => {
  const messages = observe();
  assert.equal(messages.length, 1);
  assert.deepEqual(JSON.parse(messages[0]!), {
    type: 'british-airways-summary',
    memberId: '12345678',
    balance: 12345,
    tier: 'Gold Guest List',
  });
  assert.equal(
    readBritishAirwaysSummary(observe(accountText.replace('12,345', '0'))[0]!)
      ?.balance,
    0,
  );
  assert.equal(
    readBritishAirwaysSummary(
      observe(accountText.replace('12,345', '10000000'))[0]!,
    )?.balance,
    10000000,
  );
  assert.deepEqual(
    observe(
      accountText.replace(
        'Avios\n12,345',
        'Household account\nTotal Avios: 2300',
      ),
    ),
    [],
  );
  assert.deepEqual(observe(accountText.replace('Avios\n12,345', 'Avios')), []);
  assert.deepEqual(observe(accountText.replace('12345678', '1234567')), []);
});

test('limits extraction to the Your account top frame and leaves sign-in under member control', () => {
  assert.equal(
    britishAirwaysPage('https://accounts.britishairways.com/u/login'),
    'login',
  );
  assert.equal(
    britishAirwaysPage(
      'https://www.britishairways.com/nx/b/account/en/gbr/account/pre-login/',
    ),
    'login',
  );
  assert.equal(britishAirwaysPage(BRITISH_AIRWAYS_ACCOUNT_URL), 'account');
  assert.equal(
    britishAirwaysPage(`${BRITISH_AIRWAYS_ACCOUNT_URL}?tab=membership`),
    'account',
  );
  assert.equal(
    britishAirwaysPage('https://www.britishairways.com.example.test'),
    'blocked',
  );
  assert.equal(
    britishAirwaysPage('https://www.britishairways.com:444'),
    'blocked',
  );
  assert.deepEqual(
    observe(accountText, BRITISH_AIRWAYS_ACCOUNT_URL, 'paused'),
    [],
  );
  assert.deepEqual(
    observe(accountText, BRITISH_AIRWAYS_ACCOUNT_URL, 'active', false),
    [],
  );
  assert.deepEqual(
    observe(accountText, 'https://accounts.britishairways.com/u/login'),
    [],
  );
  assert.deepEqual(
    observe(
      accountText,
      'https://www.britishairways.com/nx/b/account/en/gbr/account/pre-login/',
    ),
    [],
  );
});

test('navigation allows official BA and hCaptcha subframes, and rejects lookalikes', () => {
  assert.deepEqual(
    shouldAllowBritishAirwaysNavigation(BRITISH_AIRWAYS_ACCOUNT_URL, true),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(
    shouldAllowBritishAirwaysNavigation(
      'https://accounts.britishairways.com/u/login',
      true,
    ),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(
    shouldAllowBritishAirwaysNavigation(
      'https://newassets.hcaptcha.com/captcha/v1/static/hcaptcha.html',
      false,
    ),
    {
      allow: true,
      blockedTopFrame: false,
    },
  );
  assert.deepEqual(
    shouldAllowBritishAirwaysNavigation(
      'https://newassets.hcaptcha.com/captcha/v1/static/hcaptcha.html',
      true,
    ),
    {
      allow: false,
      blockedTopFrame: true,
    },
  );
  assert.deepEqual(shouldAllowBritishAirwaysNavigation('about:blank', false), {
    allow: true,
    blockedTopFrame: false,
  });
  assert.deepEqual(
    shouldAllowBritishAirwaysNavigation(
      'https://www.britishairways.com.example.test/',
      true,
    ),
    {
      allow: false,
      blockedTopFrame: true,
    },
  );
  assert.deepEqual(
    shouldAllowBritishAirwaysNavigation(
      'https://britishairways.com.evil.example/',
      true,
    ),
    {
      allow: false,
      blockedTopFrame: true,
    },
  );
});

test('continue rejects stale account callbacks and cancellation allows a fresh retry', () => {
  const options = {
    accountUrl: BRITISH_AIRWAYS_ACCOUNT_URL,
    allowAccountUrl: true,
    ownerMatches: true,
    accountPage: true,
  };
  const paused = reducePartnerAuthHandoff(
    createPartnerAuthHandoff(),
    'verification',
    options,
  );
  assert.equal(
    reducePartnerAuthHandoff(paused.state, 'summary', options).apply,
    false,
  );
  const resumed = reducePartnerAuthHandoff(paused.state, 'continue', {
    ...options,
    resumeDocument: 'new',
  });
  assert.equal(resumed.navigateTo, BRITISH_AIRWAYS_ACCOUNT_URL);
  assert.equal(
    reducePartnerAuthHandoff(resumed.state, 'summary', {
      ...options,
      messageDocument: 'old',
    }).apply,
    false,
  );
  assert.equal(
    reducePartnerAuthHandoff(resumed.state, 'summary', {
      ...options,
      messageDocument: 'new',
    }).apply,
    true,
  );
  const cancelled = reducePartnerAuthHandoff(resumed.state, 'cancel', options);
  assert.equal(
    reducePartnerAuthHandoff(cancelled.state, 'summary', {
      ...options,
      messageDocument: 'new',
    }).apply,
    false,
  );
  assert.equal(
    reducePartnerAuthHandoff(createPartnerAuthHandoff(2), 'summary', options)
      .apply,
    true,
  );
});

test('Continue restarts an expired observer on the same account document', () => {
  const messages = observe(
    accountText,
    BRITISH_AIRWAYS_ACCOUNT_URL,
    'paused',
    true,
    true,
  );
  assert.equal(messages.length, 1);
  const envelope = readPartnerPilotEnvelope(messages[0]!);
  assert.equal(envelope.document, 'resumed');
  assert.equal(readBritishAirwaysSummary(envelope.payload)?.balance, 12345);
});

test('sync preserves a known tier and expiry, records observation time, and rejects a different member', () => {
  const summary = readBritishAirwaysSummary(
    observe([accountText, 'Avios expiry', '1 April 2028'].join('\n'))[0]!,
  )!;
  const firstTime = '2026-12-25T08:00:00.000Z';
  const secondTime = '2026-12-25T09:00:00.000Z';
  const memberKey = 'a'.repeat(64);
  const first = applyBritishAirwaysSync(
    createDefaultUserWalletState('test-owner'),
    memberKey,
    summary,
    undefined,
    firstTime,
  )!;
  assert.equal(first.account.expiryDate, '2028-04-01');
  const reloaded = sanitizeUserWalletState(first.state, 'test-owner').state;
  assert.equal(reloaded.personalAccounts[0]?.expiryDate, '2028-04-01');
  const cloudWrite = mapFullAccountWriteArgs(
    first.account,
    '11111111-1111-4111-8111-111111111111',
    0,
    { lastPartnerSyncAt: firstTime },
  );
  assert.equal(cloudWrite.p_expiries[0]?.expires_on, '2028-04-01');
  assert.equal(cloudWrite.p_account.last_partner_sync_at, firstTime);
  const cloudCopy = {
    ...first.account,
    id: 'cloud-ba',
    syncMemberKey: undefined,
    membershipId: undefined,
  };
  assert.equal(
    applyBritishAirwaysSync(
      { ...first.state, personalAccounts: [cloudCopy] },
      memberKey,
      summary,
      cloudCopy.id,
      secondTime,
    ),
    null,
  );
  const manual = { ...cloudCopy, id: 'manual-ba', source: 'manual' as const };
  const manualState = { ...first.state, personalAccounts: [manual] };
  assert.equal(
    applyBritishAirwaysSync(
      manualState,
      memberKey,
      summary,
      undefined,
      secondTime,
    ),
    null,
  );
  assert.equal(
    applyBritishAirwaysSync(
      manualState,
      memberKey,
      summary,
      manual.id,
      secondTime,
    ),
    null,
  );
  const second = applyBritishAirwaysSync(
    first.state,
    memberKey,
    { ...summary, balance: 1, tier: undefined, expiryDate: undefined },
    first.account.id,
    secondTime,
  )!;
  assert.equal(second.account.membershipTier, 'Gold Guest List');
  assert.equal(second.account.expiryDate, '2028-04-01');
  assert.equal(second.account.lastSyncedAt, secondTime);
  assert.deepEqual(
    second.account.historyEntries?.map((entry) => entry.syncedAt),
    [firstTime, secondTime],
  );
  assert.equal(
    applyBritishAirwaysSync(
      second.state,
      'b'.repeat(64),
      summary,
      undefined,
      secondTime,
    ),
    null,
  );
  assert.equal(
    applyBritishAirwaysSync(
      second.state,
      memberKey,
      summary,
      'wrong-account',
      secondTime,
    ),
    null,
  );
  assert.equal(
    applyBritishAirwaysSync(
      second.state,
      memberKey,
      { ...summary, balance: -1 },
      undefined,
      secondTime,
    ),
    null,
  );
});
