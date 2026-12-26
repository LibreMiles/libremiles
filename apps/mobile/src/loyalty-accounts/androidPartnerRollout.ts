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
  if (capability.smokePackage) return capability.fixtureRequested;
  if (capability.fixtureRequested) return false;
  return capability.authorizedProviders.split(',').some(value => value.trim() === provider);
}

/** Without a native decision lock RN WebView resumes with a main-page loadUrl. */
export function androidPartnerNavigationFrame(
  request: { isTopFrame?: boolean; lockIdentifier?: number },
): 'main' | 'child' | 'unsupported-child' {
  if (request.isTopFrame !== false) return 'main';
  return request.lockIdentifier ? 'child' : 'unsupported-child';
}
