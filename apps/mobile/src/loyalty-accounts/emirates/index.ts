import type { PartnerIntegrationAdapter } from '../types';

export const EMIRATES_ORIGIN = 'https://www.emirates.com';
export const EMIRATES_SIGN_IN_ORIGIN = 'https://accounts.emirates.com';
export const EMIRATES_PROFILE_PATH = '/in/english/skywards/account/my-profile/personal-details/';
export const EMIRATES_PROFILE_URL = EMIRATES_ORIGIN + EMIRATES_PROFILE_PATH;

export const emiratesPilotConfigured = process.env.EXPO_PUBLIC_EMIRATES_PILOT === 'true';

export const emiratesIntegration: PartnerIntegrationAdapter = {
  providerId: 'emirates',
  automaticSyncAvailable: emiratesPilotConfigured,
  loginEntry: {
    officialUrl: EMIRATES_PROFILE_URL,
    officialHost: 'www.emirates.com',
    accountInstructions: 'Sign in on the official Emirates website to view your Skywards account.',
    returnedMessage: 'Browser closed. Your wallet balance is unchanged.',
  },
};

export function emiratesPage(url: string): 'profile' | 'login' | 'website' | 'blocked' {
  try {
    const target = new URL(url);
    if (target.username || target.password) return 'blocked';
    if (target.origin === EMIRATES_SIGN_IN_ORIGIN) return 'login';
    if (target.origin !== EMIRATES_ORIGIN) return 'blocked';
    const path = target.pathname.endsWith('/') ? target.pathname : target.pathname + '/';
    return path === EMIRATES_PROFILE_PATH ? 'profile' : 'website';
  } catch {
    return 'blocked';
  }
}
