import type { PartnerIntegrationAdapter } from '../types';
import { VIRGIN_ATLANTIC_TIER_BADGES } from './tiers';

export const VIRGIN_ATLANTIC_OFFICIAL_HOST = 'www.virginatlantic.com';
export const VIRGIN_ATLANTIC_OFFICIAL_ORIGIN = `https://${VIRGIN_ATLANTIC_OFFICIAL_HOST}`;
export const VIRGIN_ATLANTIC_ROOT_DOMAIN = 'virginatlantic.com';
export const VIRGIN_ATLANTIC_LOGIN_HOST = 'identity.virginatlantic.com';
export const VIRGIN_ATLANTIC_LOGIN_ORIGIN = `https://${VIRGIN_ATLANTIC_LOGIN_HOST}`;
export const VIRGIN_ATLANTIC_ACCOUNT_URL = `${VIRGIN_ATLANTIC_OFFICIAL_ORIGIN}/flying-club/account/overview`;

/**
 * First-party Flying Club account overview routes, including a single locale prefix.
 * identity.virginatlantic.com is sign-in navigation only.
 */
export const VIRGIN_ATLANTIC_SUMMARY_PATH_RE =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?flying-club\/account\/overview(?:\/|$)/i;

const VIRGIN_ATLANTIC_LOGIN_PATH_RE =
  /(?:^|\/)(?:login|sign-in|signin)(?:\/|$|\.)/i;

export const virginAtlanticIntegration: PartnerIntegrationAdapter = {
  providerId: 'virgin-atlantic',
  automaticSyncAvailable: true,
  loginEntry: {
    officialUrl: VIRGIN_ATLANTIC_ACCOUNT_URL,
    officialHost: VIRGIN_ATLANTIC_OFFICIAL_HOST,
    accountInstructions:
      'This version can open the official Virgin Atlantic website to view Flying Club Virgin Points, but cannot yet confirm automatic balance reading.',
    returnedMessage: 'Browser closed. Your wallet balance is unchanged.',
  },
  tierBadges: VIRGIN_ATLANTIC_TIER_BADGES,
};

export const virginAtlanticEntries = [
  VIRGIN_ATLANTIC_ACCOUNT_URL,
  `${VIRGIN_ATLANTIC_OFFICIAL_ORIGIN}/`,
] as const;

export function virginAtlanticRetryDelay(
  code: number,
  attempt: number,
  initialLoad: boolean,
): number | null {
  if (
    !initialLoad ||
    code !== -1005 ||
    attempt >= virginAtlanticEntries.length - 1
  )
    return null;
  return attempt === 0 ? 1000 : 2500;
}

export function virginAtlanticDestination(
  url: string,
): 'virgin-atlantic' | 'blocked' {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return 'blocked';
    if (target.port && target.port !== '443') return 'blocked';
    if (target.origin === VIRGIN_ATLANTIC_OFFICIAL_ORIGIN)
      return 'virgin-atlantic';
  } catch {
    return 'blocked';
  }
  return 'blocked';
}

export function isVirginAtlanticDomainUrl(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    const host = target.hostname.toLowerCase();
    return (
      host === VIRGIN_ATLANTIC_ROOT_DOMAIN ||
      host.endsWith(`.${VIRGIN_ATLANTIC_ROOT_DOMAIN}`)
    );
  } catch {
    return false;
  }
}

export function isVirginAtlanticLoginUrl(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    if (target.origin === VIRGIN_ATLANTIC_LOGIN_ORIGIN) return true;
    if (target.origin !== VIRGIN_ATLANTIC_OFFICIAL_ORIGIN) return false;
    return VIRGIN_ATLANTIC_LOGIN_PATH_RE.test(target.pathname);
  } catch {
    return false;
  }
}

export interface VirginAtlanticNavigationDecision {
  allow: boolean;
  blockedTopFrame: boolean;
}

export function shouldAllowVirginAtlanticNavigation(
  url: string,
  isTopFrame: boolean,
): VirginAtlanticNavigationDecision {
  if (!isTopFrame && url === 'about:blank') {
    return { allow: true, blockedTopFrame: false };
  }
  if (isTopFrame && url === 'about:blank') {
    return { allow: false, blockedTopFrame: false };
  }
  const allowed = isVirginAtlanticDomainUrl(url);
  return {
    allow: allowed,
    blockedTopFrame: isTopFrame && !allowed,
  };
}

export function isVirginAtlanticSummaryPath(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    if (target.origin !== VIRGIN_ATLANTIC_OFFICIAL_ORIGIN) return false;
    if (VIRGIN_ATLANTIC_LOGIN_PATH_RE.test(target.pathname)) return false;
    return VIRGIN_ATLANTIC_SUMMARY_PATH_RE.test(target.pathname);
  } catch {
    return false;
  }
}
