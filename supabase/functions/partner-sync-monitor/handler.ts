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

async function readSnapshot(
  partner: string,
  env: { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string },
  fetchImpl: typeof fetch,
) {
  const base = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) return null;
  const result = await fetchImpl(`${base}/rest/v1/rpc/partner_sync_monitor_v1`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_partner: partner }),
    signal: AbortSignal.timeout(5000),
  });
  if (!result.ok) return null;
  return parseMonitorSnapshot(await result.json(), partner);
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
    const partner = [...partners][0];
    let ok = false;
    try {
      ok = Boolean(await readSnapshot(partner, env, fetchImpl));
    } catch {
      ok = false;
    }
    return Response.json(infrastructurePayload(ok), {
      status: 200,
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
    snapshot = await readSnapshot(partner, env, fetchImpl);
  } catch {
    snapshot = null;
  }
  const response = monitorHttpResponse(snapshot, partner);
  if (wantsHtml(request)) {
    return new Response(renderPublicMonitorHtml(response.body), {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  return Response.json(response.body, {
    status: response.status,
    headers: { 'Cache-Control': 'no-store' },
  });
}
