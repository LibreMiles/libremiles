import type { PartnerIntegrationAdapter } from '../types';
import { QATAR_TIER_BADGES } from './tiers';

export const QATAR_OFFICIAL_HOST = 'www.qatarairways.com';
export const QATAR_OFFICIAL_ORIGIN = `https://${QATAR_OFFICIAL_HOST}`;
export const QATAR_ROOT_DOMAIN = 'qatarairways.com';
const QATAR_RECAPTCHA_ORIGIN = 'https://www.recaptcha.net';
export const QATAR_ACCOUNT_URL = `${QATAR_OFFICIAL_ORIGIN}/en/Privilege-Club/postLogin/dashboardqrpcuser.html`;
export const QATAR_LOGIN_URL = `${QATAR_OFFICIAL_ORIGIN}/en/Privilege-Club/login.mobile.html`;
export const QATAR_BALANCE_URL = `${QATAR_OFFICIAL_ORIGIN}/en-in/Privilege-Club/postLogin/dashboardqrpcuser/avios-balance.html`;

export function qatarBalanceUrl(dashboardUrl: string): string | null {
  if (!isQatarSummaryPath(dashboardUrl)) return null;
  const isDashboard =
    /^\/[a-z]{2}(?:-[a-z]{2})?\/privilege-club\/postlogin\/dashboardqrpcuser\.html$/i;
  return isDashboard.test(new URL(dashboardUrl).pathname)
    ? QATAR_BALANCE_URL
    : null;
}

/**
 * First-party Privilege Club post-login dashboard routes, including a single
 * locale prefix (`en`, `en-us`). Login pages are navigation only.
 */
export const QATAR_SUMMARY_PATH_RE =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?privilege-club\/postlogin(?:\/|$|\.)/i;

const QATAR_LOGIN_PATH_RE =
  /(?:^|\/)(?:login(?:page)?(?:\.mobile)?(?:\.html)?|sign-in|signin)(?:\/|$|\.)/i;

/**
 * The pilot's primary entry is the Privilege Club dashboard. Avios extraction
 * stays on https://www.qatarairways.com post-login routes. login.mobile.html
 * is sign-in navigation only and is never a summary path.
 */
export const qatarIntegration: PartnerIntegrationAdapter = {
  providerId: 'qatar-airways',
  automaticSyncAvailable: true,
  loginEntry: {
    officialUrl: QATAR_ACCOUNT_URL,
    officialHost: QATAR_OFFICIAL_HOST,
    accountInstructions:
      'This version can open the official Qatar Airways website to view Privilege Club Avios, but cannot yet confirm automatic balance reading.',
    returnedMessage: 'Browser closed. Your wallet balance is unchanged.',
  },
  tierBadges: QATAR_TIER_BADGES,
};

export const qatarEntries = [
  QATAR_ACCOUNT_URL,
  `${QATAR_OFFICIAL_ORIGIN}/`,
] as const;

export function qatarRetryDelay(
  code: number,
  attempt: number,
  initialLoad: boolean,
): number | null {
  if (!initialLoad || code !== -1005 || attempt >= qatarEntries.length - 1)
    return null;
  return attempt === 0 ? 1000 : 2500;
}

export function qatarDestination(url: string): 'qatar' | 'blocked' {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return 'blocked';
    if (target.port && target.port !== '443') return 'blocked';
    if (target.origin === QATAR_OFFICIAL_ORIGIN) return 'qatar';
  } catch {
    return 'blocked';
  }
  return 'blocked';
}

export function isQatarDomainUrl(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    const host = target.hostname.toLowerCase();
    return host === QATAR_ROOT_DOMAIN || host.endsWith(`.${QATAR_ROOT_DOMAIN}`);
  } catch {
    return false;
  }
}

export function isQatarLoginUrl(url: string): boolean {
  if (!isQatarDomainUrl(url)) return false;
  try {
    const target = new URL(url);
    return QATAR_LOGIN_PATH_RE.test(target.pathname);
  } catch {
    return false;
  }
}

export interface QatarNavigationDecision {
  allow: boolean;
  blockedTopFrame: boolean;
}

/**
 * Navigation policy for the Qatar Privilege Club WebView pilot:
 * - Allows exact HTTPS https://qatarairways.com and *.qatarairways.com (default port, no credentials)
 * - Allows benign about:blank subframes without granting first-party origin access
 * - Allows Qatar's reCAPTCHA origin only in subframes
 * - Blocks other origins and lookalike domains
 *
 * Summary extraction remains strictly locked to https://www.qatarairways.com post-login routes.
 */
export function shouldAllowQatarNavigation(
  url: string,
  isTopFrame: boolean,
): QatarNavigationDecision {
  if (!isTopFrame && url === 'about:blank') {
    return { allow: true, blockedTopFrame: false };
  }
  if (isTopFrame && url === 'about:blank') {
    return { allow: false, blockedTopFrame: false };
  }
  if (!isTopFrame && URL.canParse(url)) {
    const target = new URL(url);
    if (
      target.origin === QATAR_RECAPTCHA_ORIGIN &&
      !target.username &&
      !target.password
    ) {
      return { allow: true, blockedTopFrame: false };
    }
  }
  const allowed = isQatarDomainUrl(url);
  return {
    allow: allowed,
    blockedTopFrame: isTopFrame && !allowed,
  };
}

export function isQatarSummaryPath(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    if (target.origin !== QATAR_OFFICIAL_ORIGIN) return false;
    if (QATAR_LOGIN_PATH_RE.test(target.pathname)) return false;
    return QATAR_SUMMARY_PATH_RE.test(target.pathname);
  } catch {
    return false;
  }
}
