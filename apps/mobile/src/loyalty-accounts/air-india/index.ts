import type { PartnerIntegrationAdapter } from '../types';
import { AIR_INDIA_TIER_BADGES } from './tiers';

export const airIndiaIntegration: PartnerIntegrationAdapter = {
  providerId: 'air-india',
  automaticSyncAvailable: true,
  loginEntry: {
    officialUrl: 'https://www.airindia.com/in/en/maharaja-club.html',
    officialHost: 'www.airindia.com',
    accountInstructions:
      'This version can open Air India’s website to view Maharaja Points, but cannot yet read them into LibreMiles automatically.',
    returnedMessage: 'Browser closed. Your wallet balance is unchanged.',
  },
  tierBadges: AIR_INDIA_TIER_BADGES,
};

// Only fresh GET requests to known public landing pages. Never replay a failed navigation.
export const airIndiaEntries = [
  airIndiaIntegration.loginEntry.officialUrl,
  airIndiaIntegration.loginEntry.officialUrl,
  'https://www.airindia.com/in/en.html',
] as const;

export const airIndiaAccountSummaryUrl =
  'https://www.airindia.com/in/en/maharaja-club/account-summary.html';
export const airIndiaPointsUrl =
  'https://www.airindia.com/in/en/maharaja-club/points.html';
export const airIndiaTierStatusUrl =
  'https://www.airindia.com/in/en/maharaja-club/tier-status.html';

export function airIndiaRetryDelay(
  code: number,
  attempt: number,
  initialLoad: boolean,
) {
  if (!initialLoad || code !== -1005 || attempt >= airIndiaEntries.length - 1)
    return null;
  return attempt === 0 ? 1000 : 2500;
}

export function airIndiaHandoffResumeUrl(
  phase: 'primary' | 'points' | 'tier',
): string {
  if (phase === 'points') return airIndiaPointsUrl;
  if (phase === 'tier') return airIndiaTierStatusUrl;
  return airIndiaAccountSummaryUrl;
}

export function isAirIndiaHandoffResumeUrl(
  url: string,
  phase: 'primary' | 'points' | 'tier',
): boolean {
  try {
    const target = new URL(url);
    const expected = new URL(airIndiaHandoffResumeUrl(phase));
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    return (
      target.origin === expected.origin && target.pathname === expected.pathname
    );
  } catch {
    return false;
  }
}

export function isAirIndiaAccountSummaryUrl(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return false;
    if (
      target.origin !== `https://${airIndiaIntegration.loginEntry.officialHost}`
    )
      return false;
    return /\/maharaja-club\/account-summary\.html$/i.test(target.pathname);
  } catch {
    return false;
  }
}

export function airIndiaDestination(url: string): 'air-india' | 'blocked' {
  try {
    const target = new URL(url);
    if (target.username || target.password || target.protocol !== 'https:')
      return 'blocked';
    if (
      target.origin === `https://${airIndiaIntegration.loginEntry.officialHost}`
    )
      return 'air-india';
  } catch {
    return 'blocked';
  }
  return 'blocked';
}
