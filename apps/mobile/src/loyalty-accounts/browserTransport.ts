import * as WebBrowser from 'expo-web-browser';
import type { ProviderId, SessionKind } from '../types/wallet';
import { isAndroidPartnerSmokeBuild } from './partnerSession';
import { launchPartnerPortal } from './portalLauncher';
import type { PartnerPortalLaunchResult } from './types';

export async function openPartnerPortalInAppBrowser(
  providerId: ProviderId,
  sessionKind: SessionKind,
): Promise<PartnerPortalLaunchResult> {
  if (isAndroidPartnerSmokeBuild())
    return {
      ok: false,
      status: 'blocked',
      message:
        'Live partner websites are unavailable in the synthetic smoke app.',
    };
  return launchPartnerPortal({
    providerId,
    sessionKind,
    openExternalBrowser: async (url) =>
      WebBrowser.openBrowserAsync(url, {
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      }),
  });
}
