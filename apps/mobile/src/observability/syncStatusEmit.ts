import { getSupabaseClient } from '../auth/supabase';
import { APP_VERSION } from '../utils/appVersion';
import {
  buildSyncStatusPayload,
  syncErrorCodeFromMessage,
  SyncOutcome,
} from './syncStatusPayload';

/**
 * Fire-and-forget community sync report from a signed-in account.
 * The payload stays anonymous. The server uses the authenticated account
 * only for a short-lived private pseudonymous vote and rate limits.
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
    void client.auth.getSession().then(async ({ data: { session } }) => {
      if (session && !session.user.is_anonymous) {
        await client.rpc('sync_event_ingest_v1', payload);
      }
    }).catch(() => undefined);
  } catch {
    // Observability must never break sync.
  }
}
