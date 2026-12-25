import type { PartnerIntegrationAdapter } from '../types';
import { BRITISH_AIRWAYS_TIER_BADGES } from './tiers';

declare const __DEV__: boolean;

export const BRITISH_AIRWAYS_ORIGIN = 'https://www.britishairways.com';
export const BRITISH_AIRWAYS_SIGN_IN_ORIGIN = 'https://accounts.britishairways.com';
export const BRITISH_AIRWAYS_ROOT_DOMAIN = 'britishairways.com';
export const BRITISH_AIRWAYS_ACCOUNT_PATH = '/nx/b/customerhub/en/gbr/your-account/';
export const BRITISH_AIRWAYS_ACCOUNT_URL = BRITISH_AIRWAYS_ORIGIN + BRITISH_AIRWAYS_ACCOUNT_PATH;
const britishAirwaysDevPilotEnabled =
  typeof __DEV__ !== 'undefined' && __DEV__ &&
  (process.env.EXPO_PUBLIC_ENABLE_BRITISH_AIRWAYS_PILOT ?? 'true') === 'true';

const BRITISH_AIRWAYS_HCAPTCHA_ORIGINS = new Set([
  'https://newassets.hcaptcha.com',
  'https://js.hcaptcha.com',
]);

const BRITISH_AIRWAYS_LOGIN_PATH_RE =
  /^\/(?:nx\/b\/account\/|u\/login(?:\/|$)|travel\/login)/i;

export const britishAirwaysIntegration: PartnerIntegrationAdapter = {
  providerId: 'british-airways',
  automaticSyncAvailable: britishAirwaysDevPilotEnabled,
  loginEntry: {
    officialUrl: BRITISH_AIRWAYS_ACCOUNT_URL,
    officialHost: 'www.britishairways.com',
    accountInstructions: 'Sign in on the official British Airways website to view your Club account.',
    returnedMessage: 'Browser closed. Your wallet balance is unchanged.',
  },
  tierBadges: BRITISH_AIRWAYS_TIER_BADGES,
};

function parseHttpsUrl(url: string): URL | null {
  try {
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.username || target.password) return null;
    if (target.port && target.port !== '443') return null;
    return target;
  } catch {
    return null;
  }
}

export function isBritishAirwaysDomainUrl(url: string): boolean {
  const target = parseHttpsUrl(url);
  if (!target) return false;
  const host = target.hostname.toLowerCase();
  return host === BRITISH_AIRWAYS_ROOT_DOMAIN || host.endsWith(`.${BRITISH_AIRWAYS_ROOT_DOMAIN}`);
}

export function isBritishAirwaysLoginUrl(url: string): boolean {
  const target = parseHttpsUrl(url);
  if (!target) return false;
  if (target.origin === BRITISH_AIRWAYS_SIGN_IN_ORIGIN) return true;
  return target.origin === BRITISH_AIRWAYS_ORIGIN && BRITISH_AIRWAYS_LOGIN_PATH_RE.test(target.pathname);
}

export function isBritishAirwaysSummaryUrl(url: string): boolean {
  const target = parseHttpsUrl(url);
  if (!target || target.origin !== BRITISH_AIRWAYS_ORIGIN) return false;
  const path = target.pathname.endsWith('/') ? target.pathname : `${target.pathname}/`;
  return path === BRITISH_AIRWAYS_ACCOUNT_PATH;
}

export interface BritishAirwaysNavigationDecision {
  allow: boolean;
  blockedTopFrame: boolean;
}

/**
 * Navigation policy for the British Airways Club WebView pilot:
 * - Allows HTTPS britishairways.com and *.britishairways.com
 * - Allows benign about:blank subframes without granting first-party origin access
 * - Allows observed hCaptcha origins only in subframes
 * - Blocks lookalike domains
 *
 * Summary extraction stays locked to the GBR Your account route.
 */
export function shouldAllowBritishAirwaysNavigation(
  url: string,
  isTopFrame: boolean
): BritishAirwaysNavigationDecision {
  if (!isTopFrame && url === 'about:blank') {
    return { allow: true, blockedTopFrame: false };
  }
  if (isTopFrame && url === 'about:blank') {
    return { allow: false, blockedTopFrame: false };
  }
  if (!isTopFrame) {
    const target = parseHttpsUrl(url);
    if (target && BRITISH_AIRWAYS_HCAPTCHA_ORIGINS.has(target.origin)) {
      return { allow: true, blockedTopFrame: false };
    }
  }
  const allowed = isBritishAirwaysDomainUrl(url);
  return {
    allow: allowed,
    blockedTopFrame: isTopFrame && !allowed,
  };
}

export function britishAirwaysPage(url: string): 'account' | 'login' | 'website' | 'blocked' {
  if (isBritishAirwaysLoginUrl(url)) return 'login';
  if (!isBritishAirwaysDomainUrl(url)) return 'blocked';
  if (isBritishAirwaysSummaryUrl(url)) return 'account';
  return 'website';
}
