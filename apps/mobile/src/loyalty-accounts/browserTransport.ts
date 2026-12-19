import * as WebBrowser from 'expo-web-browser';
import { ProviderId, SessionKind } from '../types/wallet';
import { launchPartnerPortal } from './portalLauncher';
import { PartnerPortalLaunchResult } from './types';

export async function openPartnerPortalInAppBrowser(
  providerId: ProviderId,
  sessionKind: SessionKind
): Promise<PartnerPortalLaunchResult> {
  return launchPartnerPortal({
    providerId,
    sessionKind,
    openExternalBrowser: async (url) =>
      WebBrowser.openBrowserAsync(url, {
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      }),
  });
}
