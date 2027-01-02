import type { ProviderId, SessionKind } from '../types/wallet';
import { getPartnerIntegration } from './registry';
import type { PartnerPortalLaunchResult } from './types';

export function isAllowedOfficialPortalUrl(
  url: string,
  officialHost: string,
): boolean {
  if (!url.startsWith('https://')) return false;
  const afterScheme = url.slice('https://'.length);
  const slashIdx = afterScheme.indexOf('/');
  const authority = (
    slashIdx === -1 ? afterScheme : afterScheme.slice(0, slashIdx)
  ).toLowerCase();
  return authority === officialHost.toLowerCase();
}

export async function launchPartnerPortal(opts: {
  providerId: ProviderId;
  sessionKind: SessionKind;
  openExternalBrowser: (url: string) => Promise<unknown>;
}): Promise<PartnerPortalLaunchResult> {
  if (opts.sessionKind !== 'authenticated') {
    return {
      ok: false,
      status: 'blocked',
      message:
        'Provider actions are only available when signed in to your personal wallet.',
    };
  }

  const adapter = getPartnerIntegration(opts.providerId);
  const loginEntry = adapter?.loginEntry;
  if (
    !loginEntry ||
    !isAllowedOfficialPortalUrl(loginEntry.officialUrl, loginEntry.officialHost)
  ) {
    return {
      ok: false,
      status: 'unavailable',
      message:
        'Automatic sync is unavailable and no verified provider link is configured.',
    };
  }

  try {
    await opts.openExternalBrowser(loginEntry.officialUrl);
    return {
      ok: true,
      status: 'returned_from_browser',
      url: loginEntry.officialUrl,
      message: loginEntry.returnedMessage,
    };
  } catch (err) {
    const detail =
      err instanceof Error && err.message.trim() ? err.message.trim() : null;
    return {
      ok: false,
      status: 'error',
      url: loginEntry.officialUrl,
      message: detail || 'Could not open the official provider website.',
    };
  }
}
