import type { PartnerIntegrationAdapter } from '../types';
import { KRISFLYER_TIER_BADGES } from './tiers';

export const KRISFLYER_OFFICIAL_HOST = 'www.singaporeair.com';
export const KRISFLYER_OFFICIAL_ORIGIN = `https://${KRISFLYER_OFFICIAL_HOST}`;
export const KRISFLYER_ROOT_DOMAIN = 'singaporeair.com';
export const KRISFLYER_ACCOUNT_URL = `${KRISFLYER_OFFICIAL_ORIGIN}/krisflyer/account-summary/elite`;

/**
 * First-party KrisFlyer account routes, including a single locale prefix
 * (`en`, `en_SG`, or `en-us`). Login and sign-in paths are navigation only.
 */
export const KRISFLYER_SUMMARY_PATH_RE =
  /^\/(?:[a-z]{2}(?:_[a-z]{2}|-[a-z]{2})?\/)?(?:krisflyer\/(?:account-summary|my-account|account|dashboard)|ppsclub-krisflyer\/account|my-account|account|profile)(?:\/|$|\.)/i;

const KRISFLYER_LOGIN_PATH_RE = /(?:^|\/)(?:login|sign-in|signin)(?:\/|$|\.)/i;

/**
 * The pilot's primary entry is the KrisFlyer account summary. Miles extraction
 * stays on https://www.singaporeair.com summary routes. Login paths are
 * navigation for sign-in only and are never summary paths.
 */
export const krisflyerIntegration: PartnerIntegrationAdapter = {
  providerId: 'singapore-airlines',
  automaticSyncAvailable: true,
  loginEntry: {
    officialUrl: KRISFLYER_ACCOUNT_URL,
    officialHost: KRISFLYER_OFFICIAL_HOST,
    accountInstructions:
      'This version can open the official Singapore Airlines website to view KrisFlyer miles, but cannot yet confirm automatic balance reading.',
    returnedMessage: 'Browser closed. Your wallet balance is unchanged.',
  },
  tierBadges: KRISFLYER_TIER_BADGES,
};

export const krisflyerEntries = [
  KRISFLYER_ACCOUNT_URL,
  `${KRISFLYER_OFFICIAL_ORIGIN}/`,
] as const;

export function krisflyerRetryDelay(
  code: number,
  attempt: number,
  initialLoad: boolean,
): number | null {
  if (!initialLoad || code !== -1005 || attempt >= krisflyerEntries.length - 1)
    return null;
  return attempt === 0 ? 1000 : 2500;
}

export function krisflyerDestination(url: string): 'krisflyer' | 'blocked' {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return 'blocked';
    if (target.port && target.port !== '443') return 'blocked';
    if (target.origin === KRISFLYER_OFFICIAL_ORIGIN) return 'krisflyer';
  } catch {
    return 'blocked';
  }
  return 'blocked';
}

export function isKrisFlyerDomainUrl(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    const host = target.hostname.toLowerCase();
    return (
      host === KRISFLYER_ROOT_DOMAIN ||
      host.endsWith(`.${KRISFLYER_ROOT_DOMAIN}`)
    );
  } catch {
    return false;
  }
}

export function isKrisFlyerLoginUrl(url: string): boolean {
  if (!isKrisFlyerDomainUrl(url)) return false;
  try {
    const target = new URL(url);
    return KRISFLYER_LOGIN_PATH_RE.test(target.pathname);
  } catch {
    return false;
  }
}

export interface KrisFlyerNavigationDecision {
  allow: boolean;
  blockedTopFrame: boolean;
}

/**
 * Navigation policy for the KrisFlyer WebView pilot:
 * - Allows exact HTTPS https://singaporeair.com and *.singaporeair.com (default port, no credentials)
 * - Allows benign about:blank subframes without granting first-party origin access
 * - Suppresses false "outside Singapore Airlines" alerts for top-frame about:blank
 * - Blocks every other origin and lookalike domain (e.g. evil-singaporeair.com, singaporeair.com.evil.com)
 *
 * Summary extraction remains strictly locked to https://www.singaporeair.com summary routes.
 * isKrisFlyerSummaryPath rejects every other subdomain, credential, non-443 port, and login path.
 */
export function shouldAllowKrisFlyerNavigation(
  url: string,
  isTopFrame: boolean,
): KrisFlyerNavigationDecision {
  if (!isTopFrame && url === 'about:blank') {
    return { allow: true, blockedTopFrame: false };
  }
  if (isTopFrame && url === 'about:blank') {
    return { allow: false, blockedTopFrame: false };
  }
  const allowed = isKrisFlyerDomainUrl(url);
  return {
    allow: allowed,
    blockedTopFrame: isTopFrame && !allowed,
  };
}

export function isKrisFlyerSummaryPath(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    if (target.origin !== KRISFLYER_OFFICIAL_ORIGIN) return false;
    if (KRISFLYER_LOGIN_PATH_RE.test(target.pathname)) return false;
    return KRISFLYER_SUMMARY_PATH_RE.test(target.pathname);
  } catch {
    return false;
  }
}
