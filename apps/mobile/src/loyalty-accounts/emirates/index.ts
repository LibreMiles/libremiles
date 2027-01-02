import type { PartnerIntegrationAdapter } from '../types';
import { EMIRATES_TIER_BADGES } from './tiers';

export const EMIRATES_ORIGIN = 'https://www.emirates.com';
export const EMIRATES_SIGN_IN_ORIGIN = 'https://accounts.emirates.com';
export const EMIRATES_AUTH_ORIGIN = 'https://auth.emirates.com';
export const EMIRATES_OKTA_ORIGIN = 'https://emirates.okta-emea.com';
export const EMIRATES_ROOT_DOMAIN = 'emirates.com';
export const EMIRATES_PROFILE_PATH =
  '/in/english/skywards/account/my-profile/personal-details/';
export const EMIRATES_PROFILE_URL = EMIRATES_ORIGIN + EMIRATES_PROFILE_PATH;

const EMIRATES_LOGIN_ORIGINS = new Set([
  EMIRATES_SIGN_IN_ORIGIN,
  EMIRATES_AUTH_ORIGIN,
  EMIRATES_OKTA_ORIGIN,
]);

export const emiratesIntegration: PartnerIntegrationAdapter = {
  providerId: 'emirates',
  automaticSyncAvailable: true,
  loginEntry: {
    officialUrl: EMIRATES_PROFILE_URL,
    officialHost: 'www.emirates.com',
    accountInstructions:
      'Sign in on the official Emirates website to view your Skywards account.',
    returnedMessage: 'Browser closed. Your wallet balance is unchanged.',
  },
  tierBadges: EMIRATES_TIER_BADGES,
};

function parseHttpsUrl(url: string): URL | null {
  try {
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.username || target.password)
      return null;
    if (target.port && target.port !== '443') return null;
    return target;
  } catch {
    return null;
  }
}

export function isEmiratesDomainUrl(url: string): boolean {
  const target = parseHttpsUrl(url);
  if (!target) return false;
  const host = target.hostname.toLowerCase();
  return (
    host === EMIRATES_ROOT_DOMAIN || host.endsWith(`.${EMIRATES_ROOT_DOMAIN}`)
  );
}

export function isEmiratesLoginUrl(url: string): boolean {
  const target = parseHttpsUrl(url);
  return Boolean(target && EMIRATES_LOGIN_ORIGINS.has(target.origin));
}

export interface EmiratesNavigationDecision {
  allow: boolean;
  blockedTopFrame: boolean;
}

/**
 * Navigation policy for the Emirates Skywards WebView pilot:
 * - Allows HTTPS emirates.com, *.emirates.com, and the official Okta SSO host
 * - Allows benign about:blank subframes without granting first-party origin access
 * - Blocks lookalike domains
 *
 * Summary extraction stays locked to the personal-details profile route.
 */
export function shouldAllowEmiratesNavigation(
  url: string,
  isTopFrame: boolean,
): EmiratesNavigationDecision {
  if (!isTopFrame && url === 'about:blank') {
    return { allow: true, blockedTopFrame: false };
  }
  if (isTopFrame && url === 'about:blank') {
    return { allow: false, blockedTopFrame: false };
  }
  const allowed = isEmiratesDomainUrl(url) || isEmiratesLoginUrl(url);
  return {
    allow: allowed,
    blockedTopFrame: isTopFrame && !allowed,
  };
}

export function emiratesPage(
  url: string,
): 'profile' | 'login' | 'website' | 'blocked' {
  const target = parseHttpsUrl(url);
  if (!target) return 'blocked';
  if (EMIRATES_LOGIN_ORIGINS.has(target.origin)) return 'login';
  if (!isEmiratesDomainUrl(url)) return 'blocked';
  if (target.origin !== EMIRATES_ORIGIN) return 'website';
  const path = target.pathname.endsWith('/')
    ? target.pathname
    : `${target.pathname}/`;
  return path === EMIRATES_PROFILE_PATH ? 'profile' : 'website';
}
