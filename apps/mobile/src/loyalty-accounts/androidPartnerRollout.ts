import type { ProviderId } from '../types/wallet';

const ANDROID_ADAPTERS: ReadonlySet<ProviderId> = new Set([
  'air-india', 'indigo', 'accor', 'marriott', 'singapore-airlines', 'qatar-airways',
  'virgin-atlantic', 'emirates', 'british-airways',
]);

export function androidPartnerAvailable(
  provider: ProviderId,
  capability: { isolatedProfiles: boolean; smokePackage: boolean; fixtureRequested: boolean; authorizedProviders: string },
): boolean {
  if (!capability.isolatedProfiles || !ANDROID_ADAPTERS.has(provider)) return false;
  // A smoke package never navigates to a live partner; ordinary builds never run fixture mode.
  if (capability.smokePackage) return capability.fixtureRequested && provider === 'emirates';
  if (capability.fixtureRequested) return false;
  return capability.authorizedProviders.split(',').some(value => value.trim() === provider);
}
