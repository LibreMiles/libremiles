import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { createDefaultUserWalletState } from '../data/walletStore';
import { createPartnerAuthHandoff, reducePartnerAuthHandoff } from '../loyalty-accounts/authHandoff';
import {
  EMIRATES_PROFILE_URL,
  emiratesIntegration,
  emiratesPage,
} from '../loyalty-accounts/emirates';
import { shouldStartPrivateEmiratesSignIn } from '../loyalty-accounts/emirates/signInRecovery';
import { buildEmiratesObserver, readEmiratesSummary } from '../loyalty-accounts/emirates/summaryScript';
import { applyEmiratesSync } from '../loyalty-accounts/emirates/sync';
import { getPartnerIntegration, getProviderAutoSyncStatus } from '../loyalty-accounts/registry';

const profile = { amount: '12,345', member: '123 456 7890', balanceLabel: 'Skywards Miles' };

function observe(fixture: typeof profile, url = EMIRATES_PROFILE_URL, mode = 'active', topFrame = true): string[] {
  const amountCard = (label: string, amount: string) => ({
    querySelector: (selector: string) => ({ innerText: selector === '.mile-detail__header' ? label : amount }),
  });
  const card = {
    querySelector: (selector: string) => selector === '.skywards-info__skywardsNumber'
      ? { innerText: fixture.member }
      : { textContent: 'Silver Membership tier' },
    querySelectorAll: () => [amountCard(fixture.balanceLabel, fixture.amount), amountCard('Tier Miles', '654')],
  };
  const messages: string[] = [];
  let tick: (() => void) | undefined;
  let now = 0;
  const window = {
    top: {} as object,
    libreMilesPartnerHandoff: mode,
    ReactNativeWebView: { postMessage: (value: string) => messages.push(value) },
  };
  if (topFrame) window.top = window;
  vm.runInNewContext(buildEmiratesObserver(), {
    window,
    location: new URL(url),
    document: { querySelector: () => card },
    Date: { now: () => now },
    setInterval: (callback: () => void) => { tick = callback; },
    clearInterval: () => { tick = undefined; },
  });
  for (now = 250; now <= 15000; now += 250) tick?.();
  return messages;
}

test('Emirates adapter declares iOS automatic sync without an env opt-in', () => {
  const adapter = getPartnerIntegration('emirates');
  assert.deepEqual(adapter, emiratesIntegration);
  assert.equal(adapter?.providerId, 'emirates');
  assert.equal(adapter?.loginEntry.officialUrl, EMIRATES_PROFILE_URL);
  assert.equal(adapter?.loginEntry.officialHost, 'www.emirates.com');
  assert.equal(adapter?.automaticSyncAvailable, true);
  assert.deepEqual(getProviderAutoSyncStatus('emirates'), {
    supported: true,
    label: 'Sync supported',
  });
});

test('only the initial official sign-in may switch the saved WebView to a fresh session', () => {
  const entry = 'https://accounts.emirates.com/in/english/sso/v2/login';
  const shouldSwitch = (url: string) => shouldStartPrivateEmiratesSignIn(url, 'automatic', false, false);
  assert.equal(shouldSwitch(entry + '/?example=1'), true);
  assert.equal(shouldSwitch(EMIRATES_PROFILE_URL), false); // keep the saved session if it works
  for (const url of [entry + '/otp', entry + '-help', 'https://accounts.emirates.com/verify',
    entry.replace('accounts.emirates.com', 'accounts.emirates.com.example.test'),
    entry.replace('https://', 'https://name@'), entry.replace('https:', 'http:'),
    entry.replace('.com/', '.com:8443/'), 'about:blank', 'not a URL']) {
    assert.equal(shouldSwitch(url), false);
  }
  assert.equal(emiratesPage('blob:https://accounts.emirates.com/test'), 'blocked');
  assert.equal(shouldStartPrivateEmiratesSignIn(entry, 'automatic', true, false), false); // only once
  assert.equal(shouldStartPrivateEmiratesSignIn(entry, 'automatic', false, true), false); // no lost input
  for (const status of ['paused', 'resuming', 'cancelled'] as const) {
    assert.equal(shouldStartPrivateEmiratesSignIn(entry, status, false, false), false);
  }
});

test('captures a stable redeemable balance and omits unrelated personal data', () => {
  const messages = observe(profile);
  assert.equal(messages.length, 1);
  assert.deepEqual(JSON.parse(messages[0]!), {
    type: 'emirates-summary', memberId: '1234567890', balance: 12345, tier: 'Silver',
  });
  assert.equal(readEmiratesSummary(observe({ ...profile, amount: '0' })[0]!)?.balance, 0);
  assert.deepEqual(observe({ ...profile, amount: '' }), []);
  assert.deepEqual(observe({ ...profile, balanceLabel: 'Tier Miles' }), []);
  assert.deepEqual(observe({ ...profile, member: '987654321' }), []);
});

test('limits extraction to the profile top frame and leaves sign-in under member control', () => {
  assert.equal(emiratesPage('https://accounts.emirates.com/in/english/sso/v2/login'), 'login');
  assert.equal(emiratesPage(EMIRATES_PROFILE_URL), 'profile');
  assert.equal(emiratesPage('https://www.emirates.com.example.test'), 'blocked');
  assert.equal(emiratesPage('https://www.emirates.com:444'), 'blocked');
  assert.deepEqual(observe(profile, EMIRATES_PROFILE_URL, 'paused'), []);
  assert.deepEqual(observe(profile, EMIRATES_PROFILE_URL, 'active', false), []);
  assert.deepEqual(observe(profile, 'https://accounts.emirates.com/in/english/sso/v2/login'), []);
  assert.deepEqual(observe(profile, EMIRATES_PROFILE_URL + 'extra'), []);
});

test('keeps polling a paused Emirates profile until Continue reactivates the page', () => {
  const amountCard = (label: string, amount: string) => ({
    querySelector: (selector: string) => ({ innerText: selector === '.mile-detail__header' ? label : amount }),
  });
  const card = {
    querySelector: (selector: string) => selector === '.skywards-info__skywardsNumber'
      ? { innerText: profile.member }
      : { textContent: 'Silver Membership tier' },
    querySelectorAll: () => [amountCard(profile.balanceLabel, profile.amount), amountCard('Tier Miles', '654')],
  };
  const messages: string[] = [];
  let tick: (() => void) | undefined;
  let now = 0;
  const window = {
    top: {} as object,
    libreMilesPartnerHandoff: 'paused',
    ReactNativeWebView: { postMessage: (value: string) => messages.push(value) },
  };
  window.top = window;
  vm.runInNewContext(buildEmiratesObserver(), {
    window,
    location: new URL(EMIRATES_PROFILE_URL),
    document: { querySelector: () => card },
    Date: { now: () => now },
    setInterval: (callback: () => void) => { tick = callback; },
    clearInterval: () => { tick = undefined; },
  });
  for (now = 250; now <= 2000; now += 250) tick?.();
  assert.deepEqual(messages, []);
  window.libreMilesPartnerHandoff = 'active';
  for (now = 2250; now <= 5000; now += 250) tick?.();
  assert.equal(messages.length, 1);
  assert.equal(JSON.parse(messages[0]!).balance, 12345);
});

test('continue rejects stale profile callbacks and cancellation allows a fresh retry', () => {
  const options = { accountUrl: EMIRATES_PROFILE_URL, allowAccountUrl: true, ownerMatches: true, accountPage: true };
  const paused = reducePartnerAuthHandoff(createPartnerAuthHandoff(), 'verification', options);
  assert.equal(reducePartnerAuthHandoff(paused.state, 'summary', options).apply, false);
  const resumed = reducePartnerAuthHandoff(paused.state, 'continue', { ...options, resumeDocument: 'new' });
  assert.equal(resumed.navigateTo, EMIRATES_PROFILE_URL);
  assert.equal(reducePartnerAuthHandoff(resumed.state, 'summary', { ...options, messageDocument: 'old' }).apply, false);
  assert.equal(reducePartnerAuthHandoff(resumed.state, 'summary', { ...options, messageDocument: 'new' }).apply, true);
  const cancelled = reducePartnerAuthHandoff(resumed.state, 'cancel', options);
  assert.equal(reducePartnerAuthHandoff(cancelled.state, 'summary', { ...options, messageDocument: 'new' }).apply, false);
  assert.equal(reducePartnerAuthHandoff(createPartnerAuthHandoff(2), 'summary', options).apply, true);
});

test('sync preserves a known tier and the observation time, and rejects a different member', () => {
  const summary = readEmiratesSummary(observe(profile)[0]!)!;
  const firstTime = '2026-12-25T08:00:00.000Z';
  const secondTime = '2026-12-25T09:00:00.000Z';
  const memberKey = 'a'.repeat(64);
  const first = applyEmiratesSync(createDefaultUserWalletState('test-owner'), memberKey, summary, undefined, firstTime)!;
  const second = applyEmiratesSync(first.state, memberKey, { ...summary, balance: 1, tier: undefined }, first.account.id, secondTime)!;
  assert.equal(second.account.membershipTier, 'Silver');
  assert.equal(second.account.lastSyncedAt, secondTime);
  assert.deepEqual(second.account.historyEntries?.map((entry) => entry.syncedAt), [firstTime, secondTime]);
  assert.equal(applyEmiratesSync(second.state, 'b'.repeat(64), summary, undefined, secondTime), null);
  assert.equal(applyEmiratesSync(second.state, memberKey, summary, 'wrong-account', secondTime), null);
  assert.equal(applyEmiratesSync(second.state, memberKey, { ...summary, balance: -1 }, undefined, secondTime), null);
});
