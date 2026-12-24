const partners = new Set([
  'air-india', 'indigo', 'accor', 'marriott', 'singapore-airlines', 'qatar-airways', 'virgin-atlantic',
]);

Deno.serve(async (request) => {
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  const partner = new URL(request.url).searchParams.get('partner');
  if (!partner || !partners.has(partner)) return new Response(null, { status: 404 });

  const base = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!base || !key) return Response.json({ partner, status: 'unavailable' }, { status: 502 });

  try {
    const result = await fetch(`${base}/rest/v1/rpc/partner_sync_monitor_v1`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_partner: partner }),
      signal: AbortSignal.timeout(5000),
    });
    if (result.ok) {
      const status = await result.json();
      if (['unknown', 'operational', 'degraded', 'down'].includes(status)) {
        return Response.json({ partner, status }, {
          status: status === 'down' ? 503 : 200,
          headers: { 'Cache-Control': 'no-store' },
        });
      }
    }
  } catch {
    // Return a distinct response for monitoring pipeline failures.
  }
  return Response.json({ partner, status: 'unavailable' }, { status: 502 });
});
