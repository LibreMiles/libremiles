const STATUSES = new Set(['unknown', 'operational', 'degraded', 'down']);

export type MonitorStatus = 'unknown' | 'operational' | 'degraded' | 'down';

export interface MonitorSnapshot {
  partner: string;
  status: MonitorStatus;
  raw_status: MonitorStatus;
  paging_ready: boolean;
  last_success_at: string | null;
  success_rate_24h: number | null;
}

export interface PublicMonitorPayload {
  partner: string;
  status: MonitorStatus | 'unavailable';
  last_success_at: string | null;
  success_rate_24h: number | null;
  partner_ok: boolean | null;
  alert_ready: boolean;
  infrastructure: 'ok' | 'unavailable';
}

export function parseMonitorSnapshot(value: unknown, partner: string): MonitorSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (
    row.partner !== partner
    || typeof row.status !== 'string' || !STATUSES.has(row.status)
    || typeof row.paging_ready !== 'boolean'
    || typeof row.raw_status !== 'string' || !STATUSES.has(row.raw_status)
  ) return null;
  if (row.raw_status === 'unknown' || row.status === 'unknown') {
    return {
      partner, status: 'unknown', paging_ready: false, raw_status: row.raw_status as MonitorStatus,
      last_success_at: null, success_rate_24h: null,
    };
  }
  const rate = row.success_rate_24h;
  const lastSuccess = row.last_success_at;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 1) return null;
  if (lastSuccess !== null && (typeof lastSuccess !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})$/.test(lastSuccess)
    || !Number.isFinite(Date.parse(lastSuccess)))) return null;
  return {
    partner,
    status: row.status as MonitorStatus,
    raw_status: row.raw_status as MonitorStatus,
    paging_ready: row.paging_ready,
    last_success_at: lastSuccess,
    success_rate_24h: rate,
  };
}

export function partnerOk(status: PublicMonitorPayload['status']): boolean | null {
  if (status === 'operational') return true;
  if (status === 'degraded' || status === 'down') return false;
  return null;
}

export function formatSuccessRate(rate: number | null): string {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return 'unavailable';
  return `${Math.round(rate * 1000) / 10}%`;
}

export function publicMonitorPayload(
  snapshot: MonitorSnapshot | null,
  partner: string,
  infrastructure: 'ok' | 'unavailable' = 'ok',
): PublicMonitorPayload {
  const status = snapshot?.status ?? 'unavailable';
  return {
    partner,
    status,
    last_success_at: snapshot?.last_success_at ?? null,
    success_rate_24h: snapshot?.success_rate_24h ?? null,
    partner_ok: infrastructure === 'ok' ? partnerOk(status) : null,
    // The visible verdict can be held by hysteresis. An alert may only use
    // current, known evidence that agrees with the stabilized verdict.
    alert_ready: infrastructure === 'ok' && snapshot !== null
      && snapshot.paging_ready === true && snapshot.status !== 'unknown' && snapshot.raw_status === snapshot.status,
    infrastructure,
  };
}

const PUBLIC_PARTNERS: Array<[string, string]> = [
  ['air-india', 'Air India Maharaja Club'],
  ['indigo', 'IndiGo BluChip'],
  ['accor', 'Accor ALL'],
  ['marriott', 'Marriott Bonvoy'],
  ['singapore-airlines', 'Singapore Airlines KrisFlyer'],
  ['qatar-airways', 'Qatar Airways Privilege Club'],
  ['virgin-atlantic', 'Virgin Atlantic Flying Club'],
];

export function publicPartnerHtmlPath(partner: string): string {
  return `?partner=${encodeURIComponent(partner)}&view=html`;
}

export function renderPublicMonitorIndexHtml(): string {
  const items = PUBLIC_PARTNERS.map(([partner, name]) =>
    `    <li><a href="${publicPartnerHtmlPath(partner)}">${name}</a></li>`
  ).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>LibreMiles partner sync metrics</title>
</head>
<body>
  <h1>LibreMiles partner sync metrics</h1>
  <p>Open a partner page for status, last successful sync, and the 24-hour success rate.</p>
  <ul>
${items}
  </ul>
</body>
</html>`;
}

export function renderPublicMonitorHtml(payload: PublicMonitorPayload): string {
  const rate = formatSuccessRate(payload.success_rate_24h);
  const lastSuccess = payload.last_success_at ?? 'unavailable';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${payload.partner} sync status</title>
</head>
<body>
  <p><a href="?view=html">All partner sync metrics</a></p>
  <h1>${payload.partner} community sync</h1>
  <p>Status: ${payload.status}</p>
  <p>24-hour success rate: ${rate}</p>
  <p>Last successful sync: ${lastSuccess}</p>
  <p>Infrastructure: ${payload.infrastructure}</p>
</body>
</html>`;
}

export function monitorHttpResponse(snapshot: MonitorSnapshot | null, partner: string) {
  const infrastructure = snapshot ? 'ok' : 'unavailable';
  const body = publicMonitorPayload(snapshot, partner, infrastructure);
  return { status: snapshot ? 200 : 503, body };
}

export function infrastructurePayload(ok: boolean) {
  return {
    infrastructure: ok ? 'ok' : 'unavailable',
  };
}

export function classifyMonitorFailure(payload: PublicMonitorPayload | null) {
  if (!payload || payload.infrastructure === 'unavailable' || payload.status === 'unavailable') {
    return 'infrastructure';
  }
  if (payload.status === 'unknown') return 'unknown';
  if (payload.status === 'down') return 'partner_down';
  if (payload.status === 'degraded' || payload.partner_ok === false) return 'partner_degraded';
  return 'ok';
}

export function opsNotificationForTransition(
  previousStatus: string,
  nextStatus: string,
  failureKind: string,
) {
  if (failureKind === 'infrastructure') {
    return {
      channel: '#ops',
      kind: 'infrastructure',
      text: 'Partner sync monitor infrastructure failure',
    };
  }
  if (nextStatus === 'down' && previousStatus !== 'down') {
    return { channel: '#ops', kind: 'partner_down', text: 'Partner sync is down' };
  }
  if (nextStatus === 'degraded' && previousStatus !== 'degraded' && previousStatus !== 'down') {
    return { channel: '#ops', kind: 'partner_degraded', text: 'Partner sync is degraded' };
  }
  if (
    (previousStatus === 'down' || previousStatus === 'degraded')
    && nextStatus === 'operational'
  ) {
    return { channel: '#ops', kind: 'recovered', text: 'Partner sync recovered' };
  }
  return null;
}

export function applyHysteresis(
  published: string,
  pendingStatus: string | null,
  pendingCount: number,
  rawStatus: string,
) {
  if (rawStatus === 'unknown') {
    return { published, pendingStatus: null, pendingCount: 0, carriedUnknown: true };
  }
  if (!published || published === 'unknown' || rawStatus === published) {
    return { published: rawStatus, pendingStatus: null, pendingCount: 0, carriedUnknown: false };
  }
  const nextCount = pendingStatus === rawStatus ? pendingCount + 1 : 1;
  if (nextCount >= 2) {
    return { published: rawStatus, pendingStatus: null, pendingCount: 0, carriedUnknown: false };
  }
  return { published, pendingStatus: rawStatus, pendingCount: nextCount, carriedUnknown: false };
}

export function wantsHtml(request: Request): boolean {
  const url = new URL(request.url);
  if (url.searchParams.get('view') === 'html') return true;
  const accept = request.headers.get('accept') ?? '';
  return accept.includes('text/html') && !accept.includes('application/json');
}
