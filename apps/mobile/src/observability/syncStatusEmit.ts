import { getSupabaseClient } from '../auth/supabase';
import { APP_VERSION } from '../utils/appVersion';
import {
  buildSyncStatusPayload,
  syncErrorCodeFromMessage,
  SyncOutcome,
} from './syncStatusPayload';

/**
 * Fire-and-forget anonymous sync-status event (issue #39).
 * Never blocks or fails the user's sync; sends allowlisted fields only.
 * Note: the request itself carries the Supabase anon/auth header like any
 * API call, but the server stores no user id or IP in sync_events.
 */
export function emitSyncStatusEvent(input: {
  partner: string;
  outcome: SyncOutcome;
  errorCode?: string;
  errorMessage?: string;
  syncStep?: string;
}): void {
  try {
    const payload = buildSyncStatusPayload({
      partner: input.partner,
      outcome: input.outcome,
      errorCode:
        input.errorCode ??
        (input.errorMessage ? syncErrorCodeFromMessage(input.errorMessage) : undefined),
      syncStep: input.syncStep,
      appVersion: APP_VERSION,
    });
    if (!payload) return;
    const { client } = getSupabaseClient();
    if (!client) return;
    void client
      .rpc('sync_event_ingest_v1', payload)
      .then(() => undefined, () => undefined);
  } catch {
    // Observability must never break sync.
  }
}
