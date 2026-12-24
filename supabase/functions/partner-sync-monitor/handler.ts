import {
  infrastructurePayload,
  monitorHttpResponse,
  parseMonitorSnapshot,
  renderPublicMonitorHtml,
  renderPublicMonitorIndexHtml,
  wantsHtml,
} from './logic.ts';

const partners = new Set([
  'air-india', 'indigo', 'accor', 'marriott', 'singapore-airlines', 'qatar-airways', 'virgin-atlantic',
]);

async function readMonitorRpc(
  rpc: 'partner_sync_monitor_v1' | 'partner_sync_monitor_health_v1',
  body: Record<string, string>,
  env: { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string },
  fetchImpl: typeof fetch,
) {
  const base = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) return null;
  const result = await fetchImpl(`${base}/rest/v1/rpc/${rpc}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  return result.ok ? result.json() : null;
}

export async function handlePartnerSyncMonitor(
  request: Request,
  {
    env = {},
    fetchImpl = fetch,
  }: {
    env?: { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string };
    fetchImpl?: typeof fetch;
  } = {},
) {
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  const url = new URL(request.url);

  if (url.searchParams.get('scope') === 'infrastructure') {
    let ok = false;
    try {
      ok = (await readMonitorRpc('partner_sync_monitor_health_v1', {}, env, fetchImpl)) === true;
    } catch {
      ok = false;
    }
    return Response.json(infrastructurePayload(ok), {
      status: ok ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const partner = url.searchParams.get('partner');
  if (!partner) {
    return new Response(renderPublicMonitorIndexHtml(), {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  if (!partners.has(partner)) return new Response(null, { status: 404 });

  let snapshot = null;
  try {
    const value = await readMonitorRpc('partner_sync_monitor_v1', { p_partner: partner }, env, fetchImpl);
    snapshot = parseMonitorSnapshot(value, partner);
  } catch {
    snapshot = null;
  }
  const response = monitorHttpResponse(snapshot, partner);
  if (wantsHtml(request)) {
    return new Response(renderPublicMonitorHtml(response.body), {
      status: response.status,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  return Response.json(response.body, {
    status: response.status,
    headers: { 'Cache-Control': 'no-store' },
  });
}
