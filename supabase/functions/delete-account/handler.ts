// The caller identity comes only from the same bearer token verified by Auth.
// Parsing its payload afterwards reads signed AMR, not user metadata or iat.
type Dependencies = {
  env?: { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string };
  fetchImpl?: typeof fetch;
  now?: () => number;
};

const uuid = /^(?!00000000-0000-0000-0000-000000000000$)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const freshAuthSeconds = 5 * 60;
const statusLifetimeSeconds = 30 * 24 * 60 * 60;
const encoder = new TextEncoder();
const responseHeaders = {
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function failure(status: number, code: string) {
  return Response.json({ code }, { status, headers: responseHeaders });
}

const success = () => Response.json({ deleted: true }, { headers: responseHeaders });

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type Action = 'confirm' | 'prepare' | { status: string };

async function readAction(request: Request): Promise<Action | null> {
  if (!request.body || !/^application\/json(?:[\s;]|$)/i.test(request.headers.get('Content-Type') ?? '')) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256) {
        // No need to buffer an arbitrarily large confirmation request.
        void reader.cancel().catch(() => {});
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    const data: unknown = JSON.parse(text + decoder.decode());
    if (!record(data) || Object.keys(data).length !== 1) return null;
    if (data.confirm === true) return 'confirm';
    if (data.prepare === true) return 'prepare';
    return typeof data.status === 'string' ? { status: data.status } : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function verifiedTokenClaims(token: string) {
  try {
    const claims: unknown = JSON.parse(atob(token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')));
    return record(claims) ? claims : null;
  } catch {
    return null;
  }
}

function hasRecentSignIn(amr: unknown, nowSeconds: number) {
  // Password and OAuth are the app's supported primary sign-in methods.
  // Supabase refreshes iat/exp without recording a new primary AMR timestamp.
  return Array.isArray(amr) && amr.some((method: unknown) => {
    if (!record(method) || (method.method !== 'oauth' && method.method !== 'password')) return false;
    const timestamp = method.timestamp;
    return typeof timestamp === 'number' && Number.isSafeInteger(timestamp)
      && timestamp <= nowSeconds + 5 && timestamp >= nowSeconds - freshAuthSeconds;
  });
}

// A status capability can only ask whether the authenticated original UID is
// gone. No ticket is kept server-side. Keep it out of URLs, JWTs and logs.
// Service-key rotation intentionally invalidates outstanding status tickets.
async function statusKey(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function statusMessage(base: string, payload: string) {
  return encoder.encode('LibreMiles/delete-account/status/v1\n' + base + '\n' + payload);
}

async function issueStatusTicket(owner: string, issuedAt: number, base: string, secret: string) {
  const payload = `v1.${owner}.${issuedAt}`;
  const signature = await crypto.subtle.sign('HMAC', await statusKey(secret), statusMessage(base, payload));
  return payload + '.' + btoa(String.fromCharCode(...new Uint8Array(signature)))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function statusOwner(ticket: string, time: number, base: string, secret: string) {
  const parts = ticket.split('.');
  if (parts.length !== 4) return null;
  const [version, owner, issued, signature] = parts;
  if (version !== 'v1' || !uuid.test(owner) || !/^\d{10}$/.test(issued)
    || !/^[A-Za-z0-9_-]{43}$/.test(signature)) return null;
  const age = time - Number(issued);
  if (age < -5 || age >= statusLifetimeSeconds) return null;
  const bytes = Uint8Array.from(atob(signature.replaceAll('-', '+').replaceAll('_', '/') + '='), c => c.charCodeAt(0));
  const valid = await crypto.subtle.verify('HMAC', await statusKey(secret), bytes,
    statusMessage(base, parts.slice(0, 3).join('.')));
  return valid ? owner : null;
}

async function checkGone(base: string, owner: string, headers: Record<string, string>, fetchImpl: typeof fetch) {
  try {
    const check = await fetchImpl(base + '/admin/users/' + owner, {
      redirect: 'error', signal: AbortSignal.timeout(4000), headers,
    });
    const body: unknown = await check.json();
    if (record(body)) {
      if (check.status === 200 && body.id === owner) return false;
      if (check.status === 404 && (body.error_code === 'user_not_found' || body.code === 'user_not_found')) return true;
    }
  } catch {
    // A generic gateway error, timeout or lost response isn't authoritative.
  }
  return null;
}

export async function handleDeleteAccount(request: Request, {
  env = {}, fetchImpl = fetch, now = Date.now,
}: Dependencies = {}) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: responseHeaders });
  if (request.method !== 'POST') return failure(405, 'method_not_allowed');

  const action = await readAction(request);
  if (!action) return failure(400, 'invalid_confirmation');
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return failure(503, 'unavailable');
  const base = SUPABASE_URL.replace(/\/$/, '') + '/auth/v1';
  const adminHeaders = {
    apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY,
  };
  const nowSeconds = Math.floor(now() / 1000);
  if (typeof action === 'object') {
    // This branch cannot issue a DELETE or accept an arbitrary UID/email.
    const owner = await statusOwner(action.status, nowSeconds, base, SUPABASE_SERVICE_ROLE_KEY);
    if (!owner) return failure(403, 'invalid_status_ticket');
    const deleted = await checkGone(base, owner, adminHeaders, fetchImpl);
    return deleted === null ? failure(502, 'delete_unconfirmed')
      : Response.json({ deleted }, { headers: responseHeaders });
  }
  const auth = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i
    .exec(request.headers.get('Authorization') ?? '');
  if (!auth || auth[1].length > 8192) return failure(401, 'unauthorized');
  let user: unknown;
  try {
    // Auth verifies the access token and checks that its user and session
    // still exist. Use the service key only as apikey, never as this bearer.
    const verification = await fetchImpl(base + '/user', {
      redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + auth[1] },
    });
    if ([400, 401, 403, 404].includes(verification.status)) return failure(401, 'unauthorized');
    if (!verification.ok) return failure(503, 'unavailable');
    user = await verification.json();
  } catch {
    return failure(503, 'unavailable');
  }
  const claims = verifiedTokenClaims(auth[1]);
  if (!record(user) || typeof user.id !== 'string' || !uuid.test(user.id)
    || user.is_anonymous !== false || claims?.sub !== user.id
    || claims.role !== 'authenticated' || claims.is_anonymous !== false
    || typeof claims.session_id !== 'string' || !uuid.test(claims.session_id)
    || claims.client_id !== undefined) {
    return failure(401, 'unauthorized');
  }
  if (!hasRecentSignIn(claims.amr, nowSeconds)) return failure(403, 'reauth_required');
  if (action === 'prepare') {
    const ticket = await issueStatusTicket(user.id, nowSeconds, base, SUPABASE_SERVICE_ROLE_KEY);
    return Response.json({ ticket }, { headers: responseHeaders });
  }

  // No caller-supplied identity is accepted; deletion targets the verified UID
  // (even if another user later signs up using the same email).
  const url = base + '/admin/users/' + user.id;
  try {
    const deletion = await fetchImpl(url, {
      redirect: 'error', signal: AbortSignal.timeout(7000), method: 'DELETE',
      headers: { ...adminHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ should_soft_delete: false }),
    });
    if (deletion.status === 200 || deletion.status === 204) return success();
  } catch {
    // The Auth server may already have committed. Check instead of issuing
    // a second DELETE. Never log the request, caller, or upstream body.
  }
  return await checkGone(base, user.id, adminHeaders, fetchImpl) === true
    ? success() : failure(502, 'delete_unconfirmed');
}
