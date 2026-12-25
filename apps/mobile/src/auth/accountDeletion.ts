export type AccountDeletionResult =
  | 'deleted'
  | 'reauth_required'
  | 'unauthorized'
  | 'invalid_confirmation'
  | 'delete_unconfirmed'
  | 'unavailable';

export type AccountDeletionNotice = 'deleted' | 'cleanup_pending' | 'cleanup_pending_this_run' | 'shared_signins_retained' | 'unconfirmed';

export interface AccountDeletionIntent {
  readonly ownerId: string;
  readonly email: string;
}

type DeleteEndpoint = {
  url: string;
  publishableKey: string;
};

export async function requestAccountDeletion(
  endpoint: DeleteEndpoint,
  token: string,
  send: typeof fetch = fetch,
  timeoutMs = 25_000,
): Promise<AccountDeletionResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await send(endpoint.url + '/functions/v1/delete-account', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        apikey: endpoint.publishableKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ confirm: true }),
      signal: controller.signal,
      redirect: 'error',
    });
    const body: unknown = await response.json().catch(() => null);
    const payload = body && typeof body === 'object' ? body as Record<string, unknown> : null;
    if (response.status === 200 && payload?.deleted === true && Object.keys(payload).length === 1) return 'deleted';
    if (response.status === 401) return 'unauthorized';
    if (response.status === 403 && payload?.code === 'reauth_required') return 'reauth_required';
    if (payload?.code === 'invalid_confirmation') return 'invalid_confirmation';
    if (payload?.code === 'unavailable') return 'unavailable';
    return 'delete_unconfirmed';
  } catch {
    // The server may have received the POST even if the response disappeared.
    return 'delete_unconfirmed';
  } finally {
    clearTimeout(timer);
  }
}
