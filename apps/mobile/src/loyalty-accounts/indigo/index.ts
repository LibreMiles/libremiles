import type { PartnerIntegrationAdapter } from '../types';
import { INDIGO_TIER_BADGES } from './tiers';

export const INDIGO_OFFICIAL_HOST = 'www.goindigo.in';
export const INDIGO_OFFICIAL_ORIGIN = `https://${INDIGO_OFFICIAL_HOST}`;
export const INDIGO_PROFILE_URL = `${INDIGO_OFFICIAL_ORIGIN}/account/my-profile.html`;
export const INDIGO_DASHBOARD_URL = `${INDIGO_OFFICIAL_ORIGIN}/loyalty/dashboard.html`;
export const INDIGO_SUMMARY_PATH_RE =
  /^\/(?:account\/my-profile|loyalty\/dashboard)\.html$/i;

/**
 * Public first-party IndiGo BluChip routes observed without signing in:
 * - Landing: https://www.goindigo.in/loyalty (with https://www.goindigo.in/ fallback)
 * - Profile: https://www.goindigo.in/account/my-profile.html (My Account / My Profile / IndiGo BluChip ID)
 *
 * The pilot fails closed unless this exact first-party origin and summary route
 * present unambiguous visible summary evidence without active auth/OTP inputs.
 */
export const indigoIntegration: PartnerIntegrationAdapter = {
  providerId: 'indigo',
  automaticSyncAvailable: true,
  loginEntry: {
    officialUrl: `${INDIGO_OFFICIAL_ORIGIN}/loyalty`,
    officialHost: INDIGO_OFFICIAL_HOST,
    accountInstructions:
      'This version can open IndiGo’s official website to view IndiGo BluChips, but cannot yet confirm automatic balance reading.',
    returnedMessage: 'Browser closed. Your wallet balance is unchanged.',
  },
  tierBadges: INDIGO_TIER_BADGES,
};

// Fresh GET requests to public first-party entry pages only.
export const indigoEntries = [
  INDIGO_DASHBOARD_URL,
  `${INDIGO_OFFICIAL_ORIGIN}/`,
] as const;

export function indigoRetryDelay(
  code: number,
  attempt: number,
  initialLoad: boolean,
): number | null {
  if (!initialLoad || code !== -1005 || attempt >= indigoEntries.length - 1)
    return null;
  return attempt === 0 ? 1000 : 2500;
}

export function indigoDestination(url: string): 'indigo' | 'blocked' {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return 'blocked';
    if (target.port && target.port !== '443') return 'blocked';
    if (target.origin === INDIGO_OFFICIAL_ORIGIN) return 'indigo';
  } catch {
    return 'blocked';
  }
  return 'blocked';
}

export interface IndiGoNavigationDecision {
  allow: boolean;
  blockedTopFrame: boolean;
}

/**
 * Navigation policy for the IndiGo WebView pilot:
 * - Allows exact https://www.goindigo.in requests (top-frame and subframes)
 * - Allows benign about:blank subframes (iframes) without granting first-party origin access
 * - Suppresses false "outside IndiGo" alerts for top-frame about:blank without allowing navigation away
 * - Blocks all other origins and non-HTTPS schemes (and flags top-frame blocks)
 */
export function shouldAllowIndiGoNavigation(
  url: string,
  isTopFrame: boolean,
): IndiGoNavigationDecision {
  if (!isTopFrame && url === 'about:blank') {
    return { allow: true, blockedTopFrame: false };
  }
  if (isTopFrame && url === 'about:blank') {
    return { allow: false, blockedTopFrame: false };
  }
  if (!isTopFrame) {
    try {
      const target = new URL(url);
      if (
        target.origin === 'https://myaccount.goindigo.in' &&
        !target.username &&
        !target.password
      ) {
        return { allow: true, blockedTopFrame: false };
      }
    } catch {
      return { allow: false, blockedTopFrame: false };
    }
  }
  const allowed = indigoDestination(url) === 'indigo';
  return {
    allow: allowed,
    blockedTopFrame: isTopFrame && !allowed,
  };
}

export function isIndiGoSummaryPath(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    if (target.origin !== INDIGO_OFFICIAL_ORIGIN) return false;
    return INDIGO_SUMMARY_PATH_RE.test(target.pathname);
  } catch {
    return false;
  }
}
