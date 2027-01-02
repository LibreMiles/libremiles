export type AccountDeletionResult =
  | 'deleted'
  | 'reauth_required'
  | 'unauthorized'
  | 'invalid_confirmation'
  | 'delete_unconfirmed'
  | 'unavailable';

export type AccountDeletionNotice =
  | 'deleted'
  | 'cleanup_pending'
  | 'storage_unavailable'
  | 'shared_signins_retained'
  | 'unconfirmed'
  | 'still_exists'
  | 'local_only'
  | 'local_only_still_exists'
  | 'local_only_status_unavailable';

export type AccountDeletionStatus =
  'deleted' | 'exists' | 'unknown' | 'ticket_invalid';

export interface AccountDeletionIntent {
  readonly ownerId: string;
  readonly email: string;
}

type DeleteEndpoint = { url: string; publishableKey: string };
type Reply = { status: number; payload: Record<string, unknown> | null };

async function call(
  endpoint: DeleteEndpoint,
  body: Record<string, string | true>,
  token?: string,
  send: typeof fetch = fetch,
  timeoutMs = 25_000,
): Promise<Reply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await send(`${endpoint.url}/functions/v1/delete-account`, {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        apikey: endpoint.publishableKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      redirect: 'error',
      cache: 'no-store',
    });
    const json: unknown = await response.json().catch(() => null);
    return {
      status: response.status,
      payload:
        json && typeof json === 'object' && !Array.isArray(json)
          ? (json as Record<string, unknown>)
          : null,
    };
  } catch {
    return { status: 0, payload: null };
  } finally {
    clearTimeout(timer);
  }
}

function failure({
  status,
  payload,
}: Reply): Exclude<AccountDeletionResult, 'deleted'> {
  if (status === 401) return 'unauthorized';
  if (status === 403 && payload?.code === 'reauth_required')
    return 'reauth_required';
  if (payload?.code === 'invalid_confirmation') return 'invalid_confirmation';
  if (payload?.code === 'unavailable') return 'unavailable';
  return 'delete_unconfirmed';
}

export function ticketMatchesOwner(
  ticket: unknown,
  ownerId: string,
): ticket is string {
  if (
    typeof ticket !== 'string' ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(ownerId)
  )
    return false;
  const parts = ticket.split('.');
  return (
    parts.length === 4 &&
    parts[0] === 'v1' &&
    parts[1] === ownerId &&
    /^\d{1,12}$/.test(parts[2] ?? '') &&
    /^[a-zA-Z0-9_-]{43}$/.test(parts[3] ?? '')
  );
}

export async function prepareAccountDeletion(
  endpoint: DeleteEndpoint,
  token: string,
  ownerId: string,
  send = fetch,
) {
  const reply = await call(endpoint, { prepare: true }, token, send);
  const ticket = reply.payload?.ticket;
  if (
    reply.status === 200 &&
    reply.payload &&
    Object.keys(reply.payload).length === 1 &&
    ticketMatchesOwner(ticket, ownerId)
  ) {
    return { ticket } as const;
  }
  const error = failure(reply);
  return {
    error: error === 'delete_unconfirmed' ? 'unavailable' : error,
  } as const;
}

// A ticket can only read the state of its originally verified UID. Looking at
// the unsigned local fields (or at a 401, expired ticket or generic 404) never
// establishes deletion. Only the exact server response does.
export async function checkAccountDeletion(
  endpoint: DeleteEndpoint,
  ownerId: string,
  ticket: string | null,
  send = fetch,
): Promise<AccountDeletionStatus> {
  if (!ticketMatchesOwner(ticket, ownerId)) return 'unknown';
  const { status, payload } = await call(
    endpoint,
    { status: ticket },
    undefined,
    send,
    6500,
  );
  if (!payload || Object.keys(payload).length !== 1) return 'unknown';
  // The exact status-endpoint rejection means this ticket can't establish
  // anything further (e.g. expiration/key rotation), not that its owner is gone.
  if (status === 403 && payload.code === 'invalid_status_ticket')
    return 'ticket_invalid';
  if (status !== 200) return 'unknown';
  return payload.deleted === true
    ? 'deleted'
    : payload.deleted === false
      ? 'exists'
      : 'unknown';
}

export async function requestAccountDeletion(
  endpoint: DeleteEndpoint,
  token: string,
  send = fetch,
  timeoutMs = 25_000,
): Promise<AccountDeletionResult> {
  const reply = await call(endpoint, { confirm: true }, token, send, timeoutMs);
  if (
    reply.status === 200 &&
    reply.payload?.deleted === true &&
    Object.keys(reply.payload).length === 1
  )
    return 'deleted';
  return failure(reply);
}
