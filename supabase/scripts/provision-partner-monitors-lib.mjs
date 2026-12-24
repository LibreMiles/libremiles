const apiOrigin = 'https://incidents.betterstack.com';

export const PARTNERS = Object.entries({
  'air-india': 'Air India Maharaja Club',
  indigo: 'IndiGo BluChip',
  accor: 'Accor ALL',
  marriott: 'Marriott Bonvoy',
  'singapore-airlines': 'Singapore Airlines KrisFlyer',
  'qatar-airways': 'Qatar Airways Privilege Club',
  'virgin-atlantic': 'Virgin Atlantic Flying Club',
});

// Official create-monitor docs default keyword checks to 180 seconds.
// Confirmation and recovery stay at 300 seconds, which those fields accept.
export const MONITOR_CHECK_FREQUENCY = 180;
export const MONITOR_CONFIRMATION_PERIOD = 300;
export const MONITOR_RECOVERY_PERIOD = 300;
export const PUBLIC_METRICS_LINK_TEXT = 'Sync metrics';

function withOptionalPolicy(spec, policyId) {
  if (policyId) spec.escalation_policy_id = policyId;
  return spec;
}

export function partnerMonitorSpec(endpoint, name, policyId) {
  return withOptionalPolicy({
    url: endpoint,
    pronounceable_name: `${name} sync`,
    monitor_type: 'keyword',
    required_keyword: '"partner_ok":true',
    check_frequency: MONITOR_CHECK_FREQUENCY,
    confirmation_period: MONITOR_CONFIRMATION_PERIOD,
    recovery_period: MONITOR_RECOVERY_PERIOD,
    email: true,
  }, policyId);
}

export function infrastructureMonitorSpec(endpoint, policyId) {
  return withOptionalPolicy({
    url: endpoint,
    pronounceable_name: 'LibreMiles partner sync infrastructure',
    monitor_type: 'keyword',
    required_keyword: '"infrastructure":"ok"',
    check_frequency: MONITOR_CHECK_FREQUENCY,
    confirmation_period: MONITOR_CONFIRMATION_PERIOD,
    recovery_period: MONITOR_RECOVERY_PERIOD,
    email: true,
  }, policyId);
}

export function statusPageResourceSpec(monitorId, name, explanation) {
  return {
    resource_type: 'Monitor',
    resource_id: monitorId,
    public_name: name,
    widget_type: 'history',
    explanation,
  };
}

export function publicMetricsIndexUrl(projectUrl) {
  const url = new URL('/functions/v1/partner-sync-monitor', projectUrl);
  url.searchParams.set('view', 'html');
  return url.href;
}

function sameId(left, right) {
  return String(left ?? '') === String(right ?? '');
}

export function monitorNeedsUpdate(monitor, spec) {
  const attributes = monitor?.attributes ?? {};
  return attributes.monitor_type !== spec.monitor_type
    || attributes.required_keyword !== spec.required_keyword
    || Number(attributes.check_frequency) !== spec.check_frequency
    || Number(attributes.confirmation_period) !== spec.confirmation_period
    || Number(attributes.recovery_period) !== spec.recovery_period
    || (
      Object.hasOwn(spec, 'escalation_policy_id')
      && !sameId(attributes.escalation_policy_id, spec.escalation_policy_id)
    );
}

export function navigationLinksWithMetrics(existingLinks, metricsUrl) {
  const links = Array.isArray(existingLinks) ? existingLinks.map((link) => ({
    text: link.text,
    href: link.href,
  })) : [];
  const current = links.find((link) => link.text === PUBLIC_METRICS_LINK_TEXT);
  if (current?.href === metricsUrl) return { links, changed: false };
  if (current) {
    current.href = metricsUrl;
    return { links, changed: true };
  }
  if (links.length >= 4) {
    throw new Error('The status page already has four navigation links.');
  }
  links.push({ text: PUBLIC_METRICS_LINK_TEXT, href: metricsUrl });
  return { links, changed: true };
}

export async function provisionPartnerMonitors({
  env,
  fetchImpl = fetch,
  apply = false,
  log = console.log,
} = {}) {
  const token = env.BETTERSTACK_API_TOKEN;
  const pageId = env.BETTERSTACK_STATUS_PAGE_ID;
  const projectUrl = env.SUPABASE_URL;
  const policyId = env.BETTERSTACK_OPS_POLICY_ID;
  if (!token || !pageId || !projectUrl || !/^\d+$/.test(pageId)) {
    throw new Error('Set BETTERSTACK_API_TOKEN, BETTERSTACK_STATUS_PAGE_ID and SUPABASE_URL.');
  }
  if (new URL(projectUrl).protocol !== 'https:') throw new Error('SUPABASE_URL must use HTTPS.');

  async function request(path, body, method = body ? 'POST' : 'GET') {
    const url = new URL(path, apiOrigin);
    if (![apiOrigin, 'https://uptime.betterstack.com'].includes(url.origin)) {
      throw new Error('Unexpected Better Stack API origin.');
    }
    const result = await fetchImpl(url, {
      method,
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
  const statusPagePath = `/api/v8/status-pages/${pageId}`;
  const [monitors, resources, statusPage] = await Promise.all([
    list('/api/v6/monitors'),
    list(resourcePath),
    request(statusPagePath),
  ]);

  const created = [];

  async function ensureMonitor(endpoint, spec, label) {
    const matches = monitors.filter(({ attributes }) => attributes.url === endpoint);
    if (matches.length > 1) throw new Error(`Multiple monitors already exist for ${label}.`);
    let monitor = matches[0];
    if (!monitor) {
      log(`${apply ? 'Creating' : 'Would create'} monitor for ${label}`);
      if (apply) {
        const preview = await fetchImpl(endpoint, { signal: AbortSignal.timeout(10000) });
        const data = await preview.json();
        if (spec.required_keyword === '"partner_ok":true') {
          if (data.partner !== new URL(endpoint).searchParams.get('partner')
              || typeof data.partner_ok !== 'boolean') {
            throw new Error(`Monitor endpoint is not ready for ${label}.`);
          }
        } else if (data.infrastructure !== 'ok' && data.infrastructure !== 'unavailable') {
          throw new Error(`Infrastructure endpoint is not ready.`);
        }
        ({ data: monitor } = await request('/api/v6/monitors', spec));
        monitors.push(monitor);
        created.push(spec);
      }
    } else if (monitorNeedsUpdate(monitor, spec)) {
      log(`${apply ? 'Updating' : 'Would update'} monitor for ${label}`);
      if (apply) {
        ({ data: monitor } = await request(`/api/v6/monitors/${monitor.id}`, spec, 'PATCH'));
      }
    }
    return monitor;
  }

  async function ensureResource(monitor, name, explanation) {
    const resource = resources.find(({ attributes }) => attributes.public_name === name);
    const linked = monitor && resources.some(({ attributes }) =>
      attributes.resource_type === 'Monitor' && String(attributes.resource_id) === String(monitor.id));
    if (resource && !linked) throw new Error(`The status page already has an unrelated entry named ${name}.`);
    if (!linked) {
      log(`${apply ? 'Adding' : 'Would add'} ${name} to the status page`);
      if (apply) {
        await request(resourcePath, statusPageResourceSpec(monitor.id, name, explanation));
      }
    } else if (resource?.attributes?.widget_type === 'plain') {
      log(`${apply ? 'Updating' : 'Would update'} ${name} status-page widget`);
      if (apply) {
        await request(`${resourcePath}/${resource.id}`, {
          widget_type: 'history',
          explanation,
        }, 'PATCH');
      }
    } else {
      log(`${name} already appears on the status page`);
    }
  }

  for (const [partner, name] of PARTNERS) {
    const endpoint = new URL('/functions/v1/partner-sync-monitor', projectUrl);
    endpoint.searchParams.set('partner', partner);
    const spec = partnerMonitorSpec(endpoint.href, name, policyId);
    const monitor = await ensureMonitor(endpoint.href, spec, name);
    await ensureResource(
      monitor,
      name,
      'Community sync health. Open Sync metrics for last success and the 24-hour percentage.',
    );
  }

  const infraEndpoint = new URL('/functions/v1/partner-sync-monitor', projectUrl);
  infraEndpoint.searchParams.set('scope', 'infrastructure');
  const infraSpec = infrastructureMonitorSpec(infraEndpoint.href, policyId);
  const infraMonitor = await ensureMonitor(infraEndpoint.href, infraSpec, 'partner sync infrastructure');
  await ensureResource(
    infraMonitor,
    'Partner sync infrastructure',
    'Fails only when the partner sync monitor pipeline is unavailable.',
  );

  const metricsUrl = publicMetricsIndexUrl(projectUrl);
  const page = statusPage.data?.attributes ?? {};
  if (page.design && page.design !== 'v2') {
    log(`Status page design is ${page.design}; visitors open ${metricsUrl} for public metrics.`);
  } else {
    const next = navigationLinksWithMetrics(page.navigation_links, metricsUrl);
    if (next.changed) {
      log(`${apply ? 'Updating' : 'Would update'} status page navigation link to public metrics`);
      if (apply) {
        await request(statusPagePath, { navigation_links: next.links }, 'PATCH');
      }
    } else {
      log('Status page already links to public metrics');
    }
  }

  return { created, metricsUrl };
}
