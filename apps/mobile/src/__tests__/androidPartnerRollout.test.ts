import assert from 'node:assert/strict';
import test from 'node:test';
import { androidPartnerAvailable } from '../loyalty-accounts/androidPartnerRollout';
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

test('Emirates fixture only runs on the isolated smoke package and never grants live access', () => {
  const fixture = { ...authorized, fixtureRequested: true };
  for (const provider of all) {
    assert.equal(androidPartnerAvailable(provider, fixture), false);
    assert.equal(androidPartnerAvailable(provider, { ...fixture, smokePackage: true }), provider === 'emirates');
    assert.equal(androidPartnerAvailable(provider, { ...authorized, smokePackage: true }), false);
  }
});
