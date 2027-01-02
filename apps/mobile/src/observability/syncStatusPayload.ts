/**
 * Community partner sync-status events (issue #39).
 *
 * Payload allowlist: partner slug, outcome, stable error code, sync step,
 * app version. The body never includes user id, balance, member id, email, IP, device id,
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

const ERROR_CODES = new Set([
  'timeout',
  'not_signed_in',
  'account_mismatch',
  'session_changed',
  'network_error',
  'sync_failed',
]);
const SYNC_STEPS = new Set(['sync', 'save']);
const VERSION_PATTERN = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

export function isSyncPartner(value: string): value is SyncPartner {
  return (SYNC_PARTNERS as readonly string[]).includes(value);
}

export function buildSyncStatusPayload(input: {
  partner: string;
  outcome: SyncOutcome;
  errorCode?: string;
  syncStep?: string;
  appVersion: string;
}): SyncStatusPayload | null {
  if (!isSyncPartner(input.partner)) return null;
  if (
    !VERSION_PATTERN.test(input.appVersion) ||
    input.appVersion.trim() !== input.appVersion
  )
    return null;
  const errorCode =
    input.errorCode && ERROR_CODES.has(input.errorCode)
      ? input.errorCode
      : 'sync_failed';
  const syncStep =
    input.syncStep && SYNC_STEPS.has(input.syncStep) ? input.syncStep : 'sync';
  return {
    p_partner: input.partner,
    p_outcome: input.outcome,
    p_error_code: input.outcome === 'failure' ? errorCode : null,
    p_sync_step: input.syncStep ? syncStep : null,
    p_app_version: input.appVersion,
  };
}

/** Map a user-facing pilot error message to a stable, PII-free code. */
export function syncErrorCodeFromMessage(message: string): string {
  const text = message.toLowerCase();
  if (text.includes('taking too long') || text.includes('timed out'))
    return 'timeout';
  if (text.includes('session changed')) return 'session_changed';
  if (
    text.includes('doesn’t match') ||
    text.includes("doesn't match") ||
    text.includes('linked wallet')
  ) {
    return 'account_mismatch';
  }
  if (text.includes('signed-in') || text.includes('sign in'))
    return 'not_signed_in';
  if (text.includes('network') || text.includes('connection'))
    return 'network_error';
  return 'sync_failed';
}

export function syncStepForPilotFailure(fromSave: boolean): 'sync' | 'save' {
  return fromSave ? 'save' : 'sync';
}
