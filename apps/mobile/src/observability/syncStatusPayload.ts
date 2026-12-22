/**
 * Anonymous partner sync-status events (issue #39).
 *
 * Payload allowlist: partner slug, outcome, stable error code, sync step,
 * app version. Never user id, balance, member id, email, IP, device id,
 * account name, or raw error messages.
 */

export const SYNC_PARTNERS = [
  'air-india',
  'indigo',
  'accor',
  'marriott',
  'singapore-airlines',
  'qatar-airways',
  'virgin-atlantic',
] as const;

export type SyncPartner = (typeof SYNC_PARTNERS)[number];
export type SyncOutcome = 'success' | 'failure';

export interface SyncStatusPayload {
  p_partner: SyncPartner;
  p_outcome: SyncOutcome;
  p_error_code: string | null;
  p_sync_step: string | null;
  p_app_version: string;
}

const CODE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const VERSION_PATTERN = /^[0-9]+\.[0-9]+\.[0-9]+([-.+][0-9A-Za-z.-]+)?$/;

export function isSyncPartner(value: string): value is SyncPartner {
  return (SYNC_PARTNERS as readonly string[]).includes(value);
}

function cleanCode(value: string | undefined, fallback: string): string {
  return value && CODE_PATTERN.test(value) ? value : fallback;
}

export function buildSyncStatusPayload(input: {
  partner: string;
  outcome: SyncOutcome;
  errorCode?: string;
  syncStep?: string;
  appVersion: string;
}): SyncStatusPayload | null {
  if (!isSyncPartner(input.partner)) return null;
  if (!VERSION_PATTERN.test(input.appVersion)) return null;
  return {
    p_partner: input.partner,
    p_outcome: input.outcome,
    p_error_code:
      input.outcome === 'failure' ? cleanCode(input.errorCode, 'sync_failed') : null,
    p_sync_step: input.syncStep ? cleanCode(input.syncStep, 'sync') : null,
    p_app_version: input.appVersion,
  };
}

/** Map a user-facing pilot error message to a stable, PII-free code. */
export function syncErrorCodeFromMessage(message: string): string {
  const text = message.toLowerCase();
  if (text.includes('taking too long') || text.includes('timed out')) return 'timeout';
  if (text.includes('signed-in') || text.includes('sign in')) return 'not_signed_in';
  if (text.includes('match') || text.includes('linked account')) return 'account_mismatch';
  if (text.includes('session changed')) return 'session_changed';
  if (text.includes('network') || text.includes('connection')) return 'network_error';
  return 'sync_failed';
}
