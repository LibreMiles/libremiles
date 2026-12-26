import assert from 'node:assert/strict';
import test from 'node:test';
import { androidPartnerAvailable, androidPartnerNavigationFrame } from '../loyalty-accounts/androidPartnerRollout';
import { fixturePagesFor } from '../loyalty-accounts/android-smoke/fixtures';
import { shouldAllowIndiGoNavigation } from '../loyalty-accounts/indigo';
import { shouldAllowQatarNavigation } from '../loyalty-accounts/qatar-airways';
import { getPartnerIntegration } from '../loyalty-accounts/registry';
import type { ProviderId } from '../types/wallet';

const all: ProviderId[] = [
  'air-india', 'indigo', 'accor', 'marriott', 'singapore-airlines', 'qatar-airways',
  'virgin-atlantic', 'emirates', 'british-airways',
];
const authorized = { isolatedProfiles: true, smokePackage: false, fixtureRequested: false, authorizedProviders: all.join(',') };

test('Android partner sync requires both the native WebView feature and explicit partner rollout', () => {
  for (const provider of all) {
    assert.equal(androidPartnerAvailable(provider, authorized), true);
    assert.equal(androidPartnerAvailable(provider, { ...authorized, authorizedProviders: '' }), false);
    assert.equal(androidPartnerAvailable(provider, { ...authorized, isolatedProfiles: false }), false);
    assert.equal(androidPartnerAvailable(provider, { ...authorized, authorizedProviders: `${provider}.invalid` }), false);
  }
  assert.equal(androidPartnerAvailable('hilton', { ...authorized, authorizedProviders: 'hilton' }), false);
});

test('partner fixtures only run on the isolated smoke package and never grants live access', () => {
  const fixture = { ...authorized, fixtureRequested: true };
  for (const provider of all) {
    assert.equal(androidPartnerAvailable(provider, fixture), false);
    assert.equal(androidPartnerAvailable(provider, { ...fixture, smokePackage: true }), true);
    assert.equal(androidPartnerAvailable(provider, { ...authorized, smokePackage: true }), false);
  }
});

test('every authorized adapter has credential-free documents only on HTTPS fixture routes', () => {
  for (const provider of all) {
    const pages = fixturePagesFor(provider);
    assert.ok(pages, provider);
    const integration = getPartnerIntegration(provider);
    assert.ok(integration);
    assert.ok(Object.values(pages).every(html => html.includes('synthetic') || html.includes('Synthetic')));
    for (const route of Object.keys(pages)) {
      const url = new URL(route);
      assert.equal(url.protocol, 'https:');
      assert.equal(url.port || '443', '443');
      assert.ok(!url.username && !url.password && !url.search && !url.hash);
    }
    assert.ok(Object.values(pages).every(html =>
      !/ReactNativeWebView\s*\.\s*postMessage|<form\b|fetch\s*\(/i.test(html)));
  }
  assert.equal(fixturePagesFor('hilton'), null);
});

test('fixture frame origins exercise the same child-only navigation policy as live pilots', () => {
  for (const [provider, guard] of [
    ['indigo', shouldAllowIndiGoNavigation],
    ['qatar-airways', shouldAllowQatarNavigation],
  ] as const) {
    const pages = fixturePagesFor(provider);
    assert.ok(pages);
    const frame = Object.keys(pages).find(url => url.endsWith('/__libremiles-synthetic-frame'));
    assert.ok(frame);
    assert.deepEqual(guard(frame, false), { allow: true, blockedTopFrame: false });
    assert.deepEqual(guard(frame, true), { allow: false, blockedTopFrame: true });
    assert.equal(guard(frame.replace('https://', 'https://something-unrelated.'), false).allow, false);
    assert.equal(guard(frame.replace('https://', 'http://'), false).allow, false);
  }
});

test('absent native metadata stays main-frame; an asynchronous child cannot be replayed as top-level', () => {
  assert.equal(androidPartnerNavigationFrame({}), 'main');
  assert.equal(androidPartnerNavigationFrame({ lockIdentifier: 3 }), 'main');
  assert.equal(androidPartnerNavigationFrame({ isTopFrame: true }), 'main');
  assert.equal(androidPartnerNavigationFrame({ isTopFrame: false, lockIdentifier: 4 }), 'child');
  assert.equal(androidPartnerNavigationFrame({ isTopFrame: false }), 'unsupported-child');
  assert.equal(androidPartnerNavigationFrame({ isTopFrame: false, lockIdentifier: 0 }), 'unsupported-child');
});
