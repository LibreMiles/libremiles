import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseSessionId } from '../auth/config';
import {
  buildSyncStatusPayload,
  syncErrorCodeFromMessage,
  type SyncOutcome,
  type SyncStatusPayload,
} from './syncStatusPayload';

type SyncStatusInput = {
  partner: string;
  outcome: SyncOutcome;
  errorCode?: string;
  errorMessage?: string;
  syncStep?: string;
};

export type SyncStatusSession = {
  access_token: string;
  user: { id: string; is_anonymous?: boolean };
};

export type PartnerSyncAttempt = {
  isCurrent: () => boolean;
  report: (input: SyncStatusInput) => void;
};

type ReportTransport = {
  appVersion: string;
  readSession: () => Promise<SyncStatusSession | null>;
  consent: () => Promise<boolean>;
  consentSignal: AbortSignal;
  send: (
    payload: SyncStatusPayload,
    token: string,
    signal: AbortSignal,
  ) => PromiseLike<unknown>;
};

/** Explicit Authorization survives Supabase's per-request auth fallback. */
export function sendSyncStatusRpc(
  client: Pick<SupabaseClient, 'rpc'>,
  payload: SyncStatusPayload,
  token: string,
  signal: AbortSignal,
) {
  return client
    .rpc('sync_event_ingest_v1', payload)
    .setHeader('Authorization', `Bearer ${token}`)
    .abortSignal(signal);
}

function identity(session: SyncStatusSession | null) {
  if (!session || session.user.is_anonymous) return null;
  const owner = session.user.id;
  const sessionId = supabaseSessionId(session.access_token, owner);
  return sessionId ? { owner, sessionId } : null;
}

/**
 * One tracker per WalletProvider. Capture an already-observed Auth session
 * before opening a partner page, never infer an attempt's owner at completion.
 * A token refresh retains the same session ID; sign-out invalidates the
 * generation even if the next sign-in is the very same account.
 */
export function createSyncStatusSessionTracker() {
  let current:
    | (NonNullable<ReturnType<typeof identity>> & {
        controller: AbortController;
      })
    | null = null;

  return {
    observe(session: SyncStatusSession | null) {
      const next = identity(session);
      if (
        next &&
        current?.owner === next.owner &&
        current.sessionId === next.sessionId
      )
        return;
      current?.controller.abort();
      current = next ? { ...next, controller: new AbortController() } : null;
    },
    begin(
      owner: string,
      transport: ReportTransport,
    ): PartnerSyncAttempt | undefined {
      const origin = current;
      if (!origin || origin.owner !== owner) return undefined;
      const isCurrent = () =>
        current === origin && !origin.controller.signal.aborted;
      const canReport = () => isCurrent() && !transport.consentSignal.aborted;
      // Do not report an attempt that started before opt-in, even if consent is
      // enabled while its partner page is open. Never reject into the UI.
      const allowedAtStart = Promise.resolve()
        .then(transport.consent)
        .catch(() => false);

      return {
        isCurrent,
        report(input) {
          try {
            if (!canReport()) return;
            const payload = buildSyncStatusPayload({
              partner: input.partner,
              outcome: input.outcome,
              errorCode:
                input.errorCode ??
                (input.errorMessage
                  ? syncErrorCodeFromMessage(input.errorMessage)
                  : undefined),
              syncStep: input.syncStep,
              appVersion: transport.appVersion,
            });
            if (!payload) return;

            void (async () => {
              if (!(await allowedAtStart) || !canReport()) return;
              const session = await transport.readSession();
              const observed = identity(session);
              if (
                !session ||
                observed?.owner !== origin.owner ||
                observed.sessionId !== origin.sessionId ||
                !canReport() ||
                !(await transport.consent()) ||
                !canReport()
              )
                return;

              // Abort in-flight work on sign-out or opt-out where networking
              // permits. A request already received by the server is bound to
              // the originating session token, never the next user's JWT.
              const controller = new AbortController();
              const invalidate = () => controller.abort();
              origin.controller.signal.addEventListener('abort', invalidate);
              transport.consentSignal.addEventListener('abort', invalidate);
              try {
                await transport.send(
                  payload,
                  session.access_token,
                  controller.signal,
                );
              } finally {
                origin.controller.signal.removeEventListener(
                  'abort',
                  invalidate,
                );
                transport.consentSignal.removeEventListener(
                  'abort',
                  invalidate,
                );
              }
            })().catch(() => undefined);
          } catch {
            // Optional reporting must not affect partner or Wallet sync.
          }
        },
      };
    },
  };
}
