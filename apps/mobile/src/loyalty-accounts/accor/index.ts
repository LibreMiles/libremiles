import type { PartnerIntegrationAdapter } from '../types';
import { ACCOR_TIER_BADGES } from './tiers';

export const ACCOR_OFFICIAL_HOST = 'all.accor.com';
export const ACCOR_OFFICIAL_ORIGIN = `https://${ACCOR_OFFICIAL_HOST}`;
export const ACCOR_ROOT_DOMAIN = 'accor.com';
export const ACCOR_LOGIN_ORIGIN = 'https://login.accor.com';
export const ACCOR_AUTH_ORIGIN = 'https://authentication.accor.com';
export const ACCOR_PERMALINK_ORIGIN = 'https://permalink.accor.com';
export const ACCOR_ACCOUNT_URL = `${ACCOR_OFFICIAL_ORIGIN}/account/en/my-information`;
export const ACCOR_LOYALTY_PROGRAM_URL = `${ACCOR_OFFICIAL_ORIGIN}/account/en/my-loyalty-program`;
/** Public loyalty marketing page. Never a summary route and never used for extraction. */
export const ACCOR_LOYALTY_URL = `${ACCOR_OFFICIAL_ORIGIN}/loyalty-program/reasonstostay/index.en.shtml`;

/**
 * First-party account, profile, and loyalty summary routes, including a single
 * locale prefix. Public marketing paths such as `/loyalty-program.html` do not match.
 */
export const ACCOR_SUMMARY_PATH_RE =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:account|my-account|loyalty|profile)(?:\/|$|\.)/i;

const ACCOR_MARKETING_PATH_RE = /\/loyalty-program(?:\/|$|\.|-)/i;

/**
 * The pilot's primary entry is the member account page. Reward-points extraction
 * stays on https://all.accor.com summary routes. https://login.accor.com is
 * navigation for sign-in only and is never a summary origin.
 */
export const accorIntegration: PartnerIntegrationAdapter = {
  providerId: 'accor',
  automaticSyncAvailable: true,
  loginEntry: {
    officialUrl: ACCOR_ACCOUNT_URL,
    officialHost: ACCOR_OFFICIAL_HOST,
    accountInstructions:
      'This version can open the official ALL Accor website to view Reward points, but cannot yet confirm automatic balance reading.',
    returnedMessage: 'Browser closed. Your wallet balance is unchanged.',
  },
  tierBadges: ACCOR_TIER_BADGES,
};

export const accorEntries = [
  ACCOR_ACCOUNT_URL,
  `${ACCOR_OFFICIAL_ORIGIN}/`,
] as const;

export type AccorPilotPhase = 'primary' | 'loyalty';

export function accorHandoffResumeUrl(phase: AccorPilotPhase): string {
  return phase === 'loyalty' ? ACCOR_LOYALTY_PROGRAM_URL : ACCOR_ACCOUNT_URL;
}

export function isAccorHandoffResumeUrl(
  url: string,
  phase: AccorPilotPhase,
): boolean {
  try {
    const target = new URL(url);
    const expected = new URL(accorHandoffResumeUrl(phase));
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    return (
      target.origin === expected.origin && target.pathname === expected.pathname
    );
  } catch {
    return false;
  }
}

export function accorRetryDelay(
  code: number,
  attempt: number,
  initialLoad: boolean,
): number | null {
  if (!initialLoad || code !== -1005 || attempt >= accorEntries.length - 1)
    return null;
  return attempt === 0 ? 1000 : 2500;
}

export function accorDestination(url: string): 'accor' | 'blocked' {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return 'blocked';
    if (target.port && target.port !== '443') return 'blocked';
    if (target.origin === ACCOR_OFFICIAL_ORIGIN) return 'accor';
  } catch {
    return 'blocked';
  }
  return 'blocked';
}

export function isAccorDomainUrl(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    const host = target.hostname.toLowerCase();
    return host === ACCOR_ROOT_DOMAIN || host.endsWith(`.${ACCOR_ROOT_DOMAIN}`);
  } catch {
    return false;
  }
}

export function isAccorLoginUrl(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    return (
      target.origin === ACCOR_LOGIN_ORIGIN ||
      target.origin === ACCOR_AUTH_ORIGIN ||
      target.origin === ACCOR_PERMALINK_ORIGIN
    );
  } catch {
    return false;
  }
}

export interface AccorNavigationDecision {
  allow: boolean;
  blockedTopFrame: boolean;
}

/**
 * Navigation policy for the ALL Accor WebView pilot:
 * - Allows exact HTTPS https://accor.com and *.accor.com subdomains (default port, no credentials)
 * - Allows benign about:blank subframes without granting first-party origin access
 * - Suppresses false "outside ALL Accor" alerts for top-frame about:blank
 * - Blocks every other origin and lookalike domain (e.g. evil-accor.com, accor.com.evil.example)
 *
 * Summary extraction remains strictly locked to https://all.accor.com summary routes.
 * isAccorSummaryPath rejects all other subdomains including login/auth/api/permalink.
 */
export function shouldAllowAccorNavigation(
  url: string,
  isTopFrame: boolean,
): AccorNavigationDecision {
  if (!isTopFrame && url === 'about:blank') {
    return { allow: true, blockedTopFrame: false };
  }
  if (isTopFrame && url === 'about:blank') {
    return { allow: false, blockedTopFrame: false };
  }
  const allowed = isAccorDomainUrl(url);
  return {
    allow: allowed,
    blockedTopFrame: isTopFrame && !allowed,
  };
}

export function isAccorSummaryPath(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (target.port && target.port !== '443') return false;
    if (target.origin !== ACCOR_OFFICIAL_ORIGIN) return false;
    if (ACCOR_MARKETING_PATH_RE.test(target.pathname)) return false;
    return ACCOR_SUMMARY_PATH_RE.test(target.pathname);
  } catch {
    return false;
  }
}
