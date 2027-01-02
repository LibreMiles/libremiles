import type { PartnerIntegrationAdapter } from '../types';
import { MARRIOTT_TIER_BADGES } from './tiers';

export const MARRIOTT_OFFICIAL_HOST = 'www.marriott.com';
export const MARRIOTT_OFFICIAL_ORIGIN = `https://${MARRIOTT_OFFICIAL_HOST}`;
export const MARRIOTT_ROOT_DOMAIN = 'marriott.com';
export const MARRIOTT_ACCOUNT_URL = `${MARRIOTT_OFFICIAL_ORIGIN}/loyalty/myAccount/default.mi`;
export const MARRIOTT_SIGN_IN_URL = `${MARRIOTT_OFFICIAL_ORIGIN}/sign-in.mi`;

/**
 * First-party loyalty account routes, including a single locale prefix.
 * Sign-in (`/sign-in.mi`) is navigation only and never a summary route.
 */
export const MARRIOTT_SUMMARY_PATH_RE =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?loyalty\/myAccount(?:\/|$|\.)/i;

/**
 * The pilot's primary entry is the member account page. Points extraction
 * stays on https://www.marriott.com summary routes. /sign-in.mi is navigation
 * for sign-in only and is never a summary path.
 */
export const marriottIntegration: PartnerIntegrationAdapter = {
  providerId: 'marriott',
  automaticSyncAvailable: true,
  loginEntry: {
    officialUrl: MARRIOTT_ACCOUNT_URL,
    officialHost: MARRIOTT_OFFICIAL_HOST,
    accountInstructions:
      'This version can open the official Marriott Bonvoy website to view Points, but cannot yet confirm automatic balance reading.',
    returnedMessage: 'Browser closed. Your wallet balance is unchanged.',
  },
  tierBadges: MARRIOTT_TIER_BADGES,
};

export const marriottEntries = [
  MARRIOTT_ACCOUNT_URL,
  `${MARRIOTT_OFFICIAL_ORIGIN}/`,
] as const;

export function marriottRetryDelay(
  code: number,
  attempt: number,
  initialLoad: boolean,
): number | null {
  if (!initialLoad || code !== -1005 || attempt >= marriottEntries.length - 1)
    return null;
  return attempt === 0 ? 1000 : 2500;
}

export function marriottDestination(url: string): 'marriott' | 'blocked' {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return 'blocked';
    if (target.port && target.port !== '443') return 'blocked';
    if (target.origin === MARRIOTT_OFFICIAL_ORIGIN) return 'marriott';
  } catch {
    return 'blocked';
  }
  return 'blocked';
}

export function isMarriottDomainUrl(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    const host = target.hostname.toLowerCase();
    return (
      host === MARRIOTT_ROOT_DOMAIN || host.endsWith(`.${MARRIOTT_ROOT_DOMAIN}`)
    );
  } catch {
    return false;
  }
}

export function isMarriottLoginUrl(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    if (target.origin !== MARRIOTT_OFFICIAL_ORIGIN) return false;
    return /^\/sign-in\.mi\/?$/i.test(target.pathname);
  } catch {
    return false;
  }
}

export interface MarriottNavigationDecision {
  allow: boolean;
  blockedTopFrame: boolean;
}

/**
 * Navigation policy for the Marriott Bonvoy WebView pilot:
 * - Allows exact HTTPS https://marriott.com and *.marriott.com (default port, no credentials)
 * - Allows benign about:blank subframes without granting first-party origin access
 * - Suppresses false "outside Marriott Bonvoy" alerts for top-frame about:blank
 * - Blocks every other origin and lookalike domain (e.g. evil-marriott.com, marriott.com.evil.com)
 *
 * Summary extraction remains strictly locked to https://www.marriott.com summary routes.
 * isMarriottSummaryPath rejects every other subdomain and /sign-in.mi.
 */
export function shouldAllowMarriottNavigation(
  url: string,
  isTopFrame: boolean,
): MarriottNavigationDecision {
  if (!isTopFrame && url === 'about:blank') {
    return { allow: true, blockedTopFrame: false };
  }
  if (isTopFrame && url === 'about:blank') {
    return { allow: false, blockedTopFrame: false };
  }
  const allowed = isMarriottDomainUrl(url);
  return {
    allow: allowed,
    blockedTopFrame: isTopFrame && !allowed,
  };
}

export function isMarriottSummaryPath(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    if (target.origin !== MARRIOTT_OFFICIAL_ORIGIN) return false;
    if (/\/sign-in\.mi(?:\/|$)/i.test(target.pathname)) return false;
    return MARRIOTT_SUMMARY_PATH_RE.test(target.pathname);
  } catch {
    return false;
  }
}
