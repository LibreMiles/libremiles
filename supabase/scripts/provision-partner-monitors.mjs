const { BETTERSTACK_API_TOKEN: token, BETTERSTACK_STATUS_PAGE_ID: pageId, SUPABASE_URL: projectUrl } = process.env;
const apply = process.argv.includes('--apply');
const apiOrigin = 'https://incidents.betterstack.com';
const partners = Object.entries({
  'air-india': 'Air India Maharaja Club',
  indigo: 'IndiGo BluChip',
  accor: 'Accor ALL',
  marriott: 'Marriott Bonvoy',
  'singapore-airlines': 'Singapore Airlines KrisFlyer',
  'qatar-airways': 'Qatar Airways Privilege Club',
  'virgin-atlantic': 'Virgin Atlantic Flying Club',
});

if (!token || !pageId || !projectUrl || !/^\d+$/.test(pageId)) {
  throw new Error('Set BETTERSTACK_API_TOKEN, BETTERSTACK_STATUS_PAGE_ID and SUPABASE_URL.');
}
if (new URL(projectUrl).protocol !== 'https:') throw new Error('SUPABASE_URL must use HTTPS.');

async function request(path, body) {
  const url = new URL(path, apiOrigin);
  // Pagination may return the legacy API hostname.
  if (![apiOrigin, 'https://uptime.betterstack.com'].includes(url.origin)) {
    throw new Error('Unexpected Better Stack API origin.');
  }
  const result = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!result.ok) throw new Error(`Better Stack ${url.pathname} returned HTTP ${result.status}.`);
  return result.json();
}

async function list(path) {
  const items = [];
  while (path) {
    const page = await request(path);
    items.push(...page.data);
    path = page.pagination?.next;
  }
  return items;
}

const resourcePath = `/api/v6/status-pages/${pageId}/resources`;
const [monitors, resources] = await Promise.all([list('/api/v6/monitors'), list(`/api/v2/status-pages/${pageId}/resources`)]);
for (const [partner, name] of partners) {
  const endpoint = new URL('/functions/v1/partner-sync-monitor', projectUrl);
  endpoint.searchParams.set('partner', partner);
  const matches = monitors.filter(({ attributes }) => attributes.url === endpoint.href);
  if (matches.length > 1) throw new Error(`Multiple monitors already exist for ${name}.`);
  let monitor = matches[0];
  const resource = resources.find(({ attributes }) => attributes.public_name === name);
  const linked = monitor && resources.some(({ attributes }) =>
    attributes.resource_type === 'Monitor' && String(attributes.resource_id) === String(monitor.id));
  if (resource && !linked) throw new Error(`The status page already has an unrelated entry named ${name}.`);

  if (!monitor) {
    console.log(`${apply ? 'Creating' : 'Would create'} monitor for ${name}`);
    if (apply) {
      const preview = await fetch(endpoint, { signal: AbortSignal.timeout(10000) });
      const data = await preview.json();
      if (data.partner !== partner || !['operational', 'degraded', 'unknown', 'down'].includes(data.status)) {
        throw new Error(`Monitor endpoint is not ready for ${name}.`);
      }
      ({ data: monitor } = await request('/api/v6/monitors', {
        url: endpoint.href,
        pronounceable_name: `${name} sync`,
        monitor_type: 'status',
        check_frequency: 300,
        confirmation_period: 300,
        recovery_period: 300,
        email: true,
      }));
    }
  }

  if (!linked) {
    console.log(`${apply ? 'Adding' : 'Would add'} ${name} to the status page`);
    if (apply) await request(resourcePath, {
      resource_type: 'Monitor',
      resource_id: monitor.id,
      public_name: name,
      widget_type: 'plain',
    });
  } else {
    console.log(`${name} already appears on the status page`);
  }
}
