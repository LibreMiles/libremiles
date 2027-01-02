import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { createSessionPublication } from '../auth/sessionPublication';
import { createClient } from '@supabase/supabase-js';
import {
  createSyncStatusSessionTracker,
  sendSyncStatusRpc,
  type SyncStatusSession,
} from '../observability/syncStatusEmit';
import type { SyncStatusPayload } from '../observability/syncStatusPayload';

const A1 = '10000000-0000-4000-8000-100000000001';
const A2 = '10000000-0000-4000-8000-100000000002';
const B1 = '10000000-0000-4000-8000-100000000003';

function makeSession(
  owner: string,
  sessionId: string,
  version = 1,
): SyncStatusSession {
  const encoded = Buffer.from(
    JSON.stringify({ sub: owner, session_id: sessionId, version }),
  ).toString('base64url');
  return {
    access_token: `non-production-header.${encoded}.non-production-signature`,
    user: { id: owner, is_anonymous: false },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const success = {
  partner: 'air-india',
  outcome: 'success',
  syncStep: 'save',
} as const;
const failure = {
  partner: 'air-india',
  outcome: 'failure',
  syncStep: 'sync',
  errorMessage:
    'Synthetic connection error containing fixture@example.test and 123456789',
} as const;

function harness() {
  const tracker = createSyncStatusSessionTracker();
  let active: SyncStatusSession | null = makeSession('synthetic-A', A1);
  let enabled = true;
  const revocation = new AbortController();
  const sent: {
    payload: SyncStatusPayload;
    token: string;
    signal: AbortSignal;
  }[] = [];
  tracker.observe(active);

  const transport = {
    appVersion: '1.2.3',
    readSession: async () => active,
    consent: async () => enabled,
    consentSignal: revocation.signal,
    send: async (
      payload: SyncStatusPayload,
      token: string,
      signal: AbortSignal,
    ) => {
      sent.push({ payload, token, signal });
    },
  };
  return {
    tracker,
    transport,
    sent,
    revocation,
    setSession(session: SyncStatusSession | null) {
      active = session;
      tracker.observe(session);
    },
    setConsent(value: boolean) {
      enabled = value;
    },
  };
}

test('drops A results after A→B during an async credential read, including the error lane', async () => {
  const h = harness();
  const readStarted = deferred<void>();
  const result = deferred<SyncStatusSession>();
  const attempt = h.tracker.begin('synthetic-A', {
    ...h.transport,
    readSession: () => {
      readStarted.resolve();
      return result.promise;
    },
  });
  assert.ok(attempt);
  attempt.report(success);
  await readStarted.promise;
  const nextSession = makeSession('synthetic-B', B1);
  h.setSession(nextSession);
  result.resolve(nextSession);
  attempt.report(failure);
  await setImmediate();
  assert.equal(attempt.isCurrent(), false);
  assert.equal(h.sent.length, 0);

  const newAttempt = h.tracker.begin('synthetic-B', h.transport);
  assert.ok(newAttempt);
  newAttempt.report(failure);
  await setImmediate();
  assert.equal(h.sent.length, 1);
  assert.deepEqual(h.sent[0]?.payload, {
    p_partner: 'air-india',
    p_outcome: 'failure',
    p_error_code: 'network_error',
    p_sync_step: 'sync',
    p_app_version: '1.2.3',
  });
  assert.equal(h.sent[0]?.token, nextSession.access_token);
});

test('token refresh can send for the same session; reauthentication as the same owner cannot revive old work', async () => {
  const h = harness();
  const attempt = h.tracker.begin('synthetic-A', h.transport);
  assert.ok(attempt);
  const refreshed = makeSession('synthetic-A', A1, 2);
  h.setSession(refreshed);
  attempt.report(success);
  await setImmediate();
  assert.equal(attempt.isCurrent(), true);
  assert.equal(h.sent[0]?.token, refreshed.access_token);

  h.setSession(null);
  h.setSession(makeSession('synthetic-A', A2));
  attempt.report(failure);
  await setImmediate();
  assert.equal(attempt.isCurrent(), false);
  assert.equal(h.sent.length, 1);
});

test('sign-out aborts dispatched work and invalidates the generation even if the previous token returns', async () => {
  const h = harness();
  const started = deferred<void>();
  const finished = deferred<void>();
  let signal: AbortSignal | undefined;
  const attempt = h.tracker.begin('synthetic-A', {
    ...h.transport,
    send: (_payload, _token, currentSignal) => {
      signal = currentSignal;
      started.resolve();
      return finished.promise;
    },
  });
  assert.ok(attempt);
  attempt.report(success);
  await started.promise;
  h.setSession(null);
  h.setSession(makeSession('synthetic-A', A1));
  assert.equal(signal?.aborted, true);
  assert.equal(attempt.isCurrent(), false);
  finished.resolve();
  await setImmediate();
});

test('credential mismatch, anonymous session, and malformed or mismatched bearer subject fail closed', async () => {
  const h = harness();
  const wrongSession = makeSession('synthetic-A', A2);
  const pending = h.tracker.begin('synthetic-A', {
    ...h.transport,
    readSession: async () => wrongSession, // Auth event has not arrived yet.
  });
  assert.ok(pending);
  pending.report(success);
  await setImmediate();
  assert.equal(h.sent.length, 0);

  h.setSession({
    ...wrongSession,
    user: { id: 'synthetic-A', is_anonymous: true },
  });
  assert.equal(h.tracker.begin('synthetic-A', h.transport), undefined);
  h.setSession({ ...wrongSession, user: { id: 'different-owner' } });
  assert.equal(h.tracker.begin('different-owner', h.transport), undefined);
  h.setSession({ ...wrongSession, access_token: 'malformed' });
  assert.equal(h.tracker.begin('synthetic-A', h.transport), undefined);
});

test('opt-in does not send old attempts; opt-out stops dispatch and aborts in-flight reports without closing Wallet sync', async () => {
  const h = harness();
  h.setConsent(false);
  const noConsent = h.tracker.begin('synthetic-A', h.transport);
  assert.ok(noConsent);
  await setImmediate();
  h.setConsent(true);
  noConsent.report(success);
  await setImmediate();
  assert.equal(h.sent.length, 0);

  const started = deferred<void>();
  const finished = deferred<void>();
  let signal: AbortSignal | undefined;
  const inFlight = h.tracker.begin('synthetic-A', {
    ...h.transport,
    send: (_payload, _token, currentSignal) => {
      signal = currentSignal;
      started.resolve();
      return finished.promise;
    },
  });
  assert.ok(inFlight);
  inFlight.report(success);
  await started.promise;
  h.setConsent(false);
  h.revocation.abort();
  assert.equal(signal?.aborted, true);
  assert.equal(inFlight.isCurrent(), true);
  inFlight.report(failure);
  finished.resolve();
  await setImmediate();
  assert.equal(h.sent.length, 0);
});

test('opt-out during credential lookup drops the pending result even after opt-in again', async () => {
  const h = harness();
  const readStarted = deferred<void>();
  const session = deferred<SyncStatusSession>();
  const attempt = h.tracker.begin('synthetic-A', {
    ...h.transport,
    readSession: () => {
      readStarted.resolve();
      return session.promise;
    },
  });
  assert.ok(attempt);
  attempt.report(failure);
  await readStarted.promise;
  h.setConsent(false);
  h.revocation.abort();
  h.setConsent(true);
  session.resolve(makeSession('synthetic-A', A1));
  await setImmediate();
  assert.equal(attempt.isCurrent(), true);
  assert.equal(h.sent.length, 0);
});

test('read, consent, and transport errors never block or reject into the caller', async () => {
  const h = harness();
  for (const field of ['readSession', 'consent', 'send'] as const) {
    const attempt = h.tracker.begin('synthetic-A', {
      ...h.transport,
      [field]: async () => {
        throw new Error('synthetic infrastructure error');
      },
    });
    assert.ok(attempt);
    assert.doesNotThrow(() => attempt.report(failure));
  }
  await setImmediate();
  assert.equal(h.sent.length, 0);
});

test('real SDK transport preserves the explicit origin bearer even when its current token becomes B', async () => {
  const originToken = makeSession('synthetic-A', A1).access_token;
  const currentToken = makeSession('synthetic-B', B1).access_token;
  let observed: string | null = null;
  let observedSignal: AbortSignal | null | undefined;
  const signal = new AbortController().signal;
  const client = createClient(
    'https://example.test',
    'sb_publishable_unit_test_only',
    {
      accessToken: async () => currentToken,
      global: {
        fetch: async (_url, init) => {
          observed = new Headers(init?.headers).get('Authorization');
          observedSignal = init?.signal;
          return new Response('null', { status: 200 });
        },
      },
    },
  );
  const result = await sendSyncStatusRpc(
    client,
    {
      p_partner: 'indigo',
      p_outcome: 'success',
      p_error_code: null,
      p_sync_step: 'save',
      p_app_version: '1.2.3',
    },
    originToken,
    signal,
  );
  assert.equal(result.error, null);
  assert.equal(observed, `Bearer ${originToken}`);
  assert.equal(observedSignal, signal);
});

test('SDK restore/sign-in seeds reporting before user readiness, even if Auth events arrive later', async () => {
  const h = harness();
  h.tracker.observe(null);
  const first = makeSession('synthetic-A', A1);
  let attempt: ReturnType<typeof h.tracker.begin>;
  const publication = createSessionPublication<string, SyncStatusSession>(
    h.tracker.observe,
    (owner) => {
      // The same synchronous call a user starting a sync would make on readiness.
      attempt = owner ? h.tracker.begin(owner, h.transport) : undefined;
    },
  );
  const completeRestore = publication.beginRead();
  assert.equal(completeRestore(first.user.id, first), true);
  const restored = attempt;
  assert.ok(restored);
  publication.event(first.user.id, makeSession('synthetic-A', A1, 2));
  assert.equal(restored.isCurrent(), true);
  publication.event(null, null);
  assert.equal(restored.isCurrent(), false);

  const superseded = publication.beginRead();
  const completeSignIn = publication.beginRead();
  assert.equal(superseded(null, null), false);
  assert.equal(completeSignIn(first.user.id, first), true);
  assert.ok(attempt?.isCurrent());
  const staleRestore = publication.beginRead();
  const next = makeSession('synthetic-B', B1);
  publication.event(next.user.id, next);
  assert.equal(staleRestore(first.user.id, first), false);
  assert.equal(h.tracker.begin('synthetic-A', h.transport), undefined);
  assert.ok(h.tracker.begin('synthetic-B', h.transport));
});
