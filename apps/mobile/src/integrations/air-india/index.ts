import { PartnerIntegrationAdapter } from '../types';

export const airIndiaIntegration: PartnerIntegrationAdapter = {
  providerId: 'air-india',
  automaticSyncAvailable: false,
  loginEntry: {
    officialUrl: 'https://www.airindia.com/in/en/maharaja-club.html',
    officialHost: 'www.airindia.com',
    accountInstructions:
      'This version can open Air India’s website to view Maharaja Points, but cannot yet read them into LibreMiles automatically.',
    returnedMessage: 'Browser closed. Your wallet balance is unchanged.',
  },
};
