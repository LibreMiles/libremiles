import assert from 'node:assert/strict';
import test from 'node:test';
import { handlePartnerSyncMonitor } from '../functions/partner-sync-monitor/handler.ts';
import {
  applyHysteresis,
  classifyMonitorFailure,
  opsNotificationForTransition,
  renderPublicMonitorHtml,
  renderPublicMonitorIndexHtml,
} from '../functions/partner-sync-monitor/logic.ts';
import { provisionPartnerMonitors } from './provision-partner-monitors-lib.mjs';

const KEYWORD_CHECK_FREQUENCIES = new Set([30, 45, 60, 120, 180, 300, 600, 900, 1800]);
const RECOVERY_PERIODS = new Set([0, 60, 180, 300, 900, 1800, 3600, 7200]);

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function assertMonitorContract(body) {
  assert.equal(Object.hasOwn(body, 'policy_id'), false);
  assert.equal(body.monitor_type, 'keyword');
  assert.equal(typeof body.required_keyword, 'string');
  assert.equal(KEYWORD_CHECK_FREQUENCIES.has(body.check_frequency), true);
  assert.equal(body.check_frequency, 180);
  assert.equal(Number.isInteger(body.confirmation_period), true);
  assert.ok(body.confirmation_period >= 0 && body.confirmation_period <= 86400);
  assert.equal(RECOVERY_PERIODS.has(body.recovery_period), true);
  assert.equal(body.confirmation_period, 300);
  assert.equal(body.recovery_period, 300);
  if (Object.hasOwn(body, 'escalation_policy_id')) {
    assert.equal(typeof body.escalation_policy_id, 'string');
    assert.notEqual(body.escalation_policy_id, '');
  }
}

function createContractAwareBetterStack({ existingMonitors = [], existingResources = [], statusPage } = {}) {
  const calls = [];
  const monitors = existingMonitors.map((monitor) => structuredClone(monitor));
  const resources = existingResources.map((resource) => structuredClone(resource));
  const page = structuredClone(statusPage ?? {
    data: {
      id: '123',
      attributes: {
        design: 'v2',
        navigation_links: [{ text: 'Website', href: 'https://libremiles.app' }],
      },
    },
  });
  let nextId = 1;

  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method, body });

    if (url.includes('/api/v6/monitors') && method === 'GET' && !/\/api\/v6\/monitors\/[^/?]+$/.test(url)) {
      return jsonResponse({ data: monitors, pagination: {} });
    }
    if (url.includes('/resources') && method === 'GET') {
      return jsonResponse({ data: resources, pagination: {} });
    }
    if (url.includes('/api/v8/status-pages/') && method === 'GET') {
      return jsonResponse(page);
    }
    if (url.includes('/functions/v1/partner-sync-monitor') && url.includes('scope=infrastructure')) {
      return jsonResponse({ infrastructure: 'ok' });
    }
    if (url.includes('/functions/v1/partner-sync-monitor')) {
      const partner = new URL(url).searchParams.get('partner');
      return jsonResponse({
        partner,
        status: 'unknown',
        partner_ok: null,
        alert_ready: false,
        infrastructure: 'ok',
        last_success_at: null,
        success_rate_24h: null,
      });
    }
    if (url.endsWith('/api/v6/monitors') && method === 'POST') {
      assertMonitorContract(body);
      const monitor = { id: String(nextId++), attributes: { ...body } };
      monitors.push(monitor);
      return jsonResponse({ data: monitor }, 201);
    }
    if (/\/api\/v6\/monitors\/[^/?]+$/.test(url) && method === 'PATCH') {
      assertMonitorContract(body);
      const id = url.split('/').pop();
      const monitor = monitors.find((item) => item.id === id);
      assert.ok(monitor, `missing monitor ${id}`);
      monitor.attributes = { ...monitor.attributes, ...body };
      return jsonResponse({ data: monitor });
    }
    if (url.includes('/resources') && method === 'POST') {
      assert.equal(body.widget_type, 'history');
      const resource = { id: `r${nextId++}`, attributes: { ...body } };
      resources.push(resource);
      return jsonResponse({ data: resource }, 201);
    }
    if (url.includes('/api/v8/status-pages/') && method === 'PATCH') {
      assert.ok(Array.isArray(body.navigation_links));
      assert.ok(body.navigation_links.length <= 4);
      assert.ok(body.navigation_links.every((link) => link.text && /^https:\/\//.test(link.href)));
      page.data.attributes.navigation_links = body.navigation_links;
      return jsonResponse(page);
    }
    throw new Error(`Unexpected outbound call ${method} ${url}`);
  };

  return { calls, fetchImpl, monitors, resources, page };
}

const provisionEnv = {
  BETTERSTACK_API_TOKEN: 'token',
  BETTERSTACK_STATUS_PAGE_ID: '123',
  SUPABASE_URL: 'https://example.supabase.co',
  BETTERSTACK_OPS_POLICY_ID: 'pol_ops',
};

test('partner handler renders public timestamps and percentage', async () => {
  const fetchImpl = async () => jsonResponse({
    partner: 'air-india',
    status: 'operational',
    paging_ready: true, raw_status: 'operational',
    last_success_at: '2026-12-22T06:00:00Z',
    success_rate_24h: 0.95,
  });
  const json = await handlePartnerSyncMonitor(
    new Request('https://example.test/functions/v1/partner-sync-monitor?partner=air-india'),
    { env: { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service' }, fetchImpl },
  );
  assert.equal(json.status, 200);
  const body = await json.json();
  assert.equal(body.partner_ok, true);
  assert.equal(body.alert_ready, true);
  assert.equal(body.success_rate_24h, 0.95);
  assert.equal(body.last_success_at, '2026-12-22T06:00:00Z');

  const html = await handlePartnerSyncMonitor(
    new Request('https://example.test/functions/v1/partner-sync-monitor?partner=air-india&view=html'),
    { env: { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service' }, fetchImpl },
  );
  const page = await html.text();
  assert.match(page, /24-hour success rate: 95%/);
  assert.match(page, /Last successful sync: 2026-12-22T06:00:00Z/);
  assert.match(page, /href="\?view=html"/);
});

test('public metrics index links each partner HTML page', async () => {
  const index = await handlePartnerSyncMonitor(
    new Request('https://example.test/functions/v1/partner-sync-monitor?view=html'),
  );
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-type') ?? '', /text\/html/);
  const page = await index.text();
  assert.match(page, /LibreMiles partner sync metrics/);
  assert.match(page, /href="\?partner=air-india&view=html"/);
  assert.match(page, /href="\?partner=virgin-atlantic&view=html"/);
});

test('degraded partner fails partner_ok while infrastructure stays ok', async () => {
  const fetchImpl = async () => jsonResponse({
    partner: 'indigo',
    status: 'degraded',
    paging_ready: true, raw_status: 'degraded',
    last_success_at: '2026-12-22T06:00:00Z',
    success_rate_24h: 0.8,
  });
  const response = await handlePartnerSyncMonitor(
    new Request('https://example.test/functions/v1/partner-sync-monitor?partner=indigo'),
    { env: { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service' }, fetchImpl },
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.partner_ok, false);
  assert.equal(body.alert_ready, true);
  assert.equal(body.infrastructure, 'ok');
  assert.equal(classifyMonitorFailure(body), 'partner_degraded');
  assert.equal(
    opsNotificationForTransition('operational', 'degraded', 'partner_degraded')?.kind,
    'partner_degraded',
  );
  assert.equal(
    opsNotificationForTransition('degraded', 'operational', 'ok')?.kind,
    'recovered',
  );
});

test('first operational raw sample cannot announce recovery from a stabilized Down', async () => {
  const response = await handlePartnerSyncMonitor(
    new Request('https://example.test/functions/v1/partner-sync-monitor?partner=accor'),
    {
      env: { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service' },
      fetchImpl: async () => jsonResponse({ partner: 'accor', status: 'down', paging_ready: true, raw_status: 'operational', last_success_at: '2026-12-01T06:00:00Z', success_rate_24h: 0.9 }),
    },
  );
  const body = await response.json();
  assert.equal(body.status, 'down');
  assert.equal(body.partner_ok, false);
  assert.equal(body.alert_ready, false);
});

test('held operational verdict cannot authorize incident recovery while raw evidence is degraded', async () => {
  const response = await handlePartnerSyncMonitor(
    new Request('https://example.test/functions/v1/partner-sync-monitor?partner=accor'),
    {
      env: { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service' },
      fetchImpl: async () => jsonResponse({ partner: 'accor', status: 'operational', paging_ready: true, raw_status: 'degraded', last_success_at: '2026-12-01T06:00:00Z', success_rate_24h: 0.7 }),
    },
  );
  const body = await response.json();
  assert.equal(body.status, 'operational');
  assert.equal(body.partner_ok, true);
  assert.equal(body.alert_ready, false);
});

test('infrastructure failure does not mark every partner down', async () => {
  const fetchImpl = async () => {
    throw new Error('rpc unavailable');
  };
  const partner = await handlePartnerSyncMonitor(
    new Request('https://example.test/functions/v1/partner-sync-monitor?partner=accor'),
    { env: { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service' }, fetchImpl },
  );
  const partnerBody = await partner.json();
  assert.equal(partner.status, 503);
  assert.equal(partnerBody.partner_ok, null);
  assert.equal(partnerBody.alert_ready, false);
  assert.equal(partnerBody.infrastructure, 'unavailable');
  assert.equal(classifyMonitorFailure(partnerBody), 'infrastructure');

  const infra = await handlePartnerSyncMonitor(
    new Request('https://example.test/functions/v1/partner-sync-monitor?scope=infrastructure'),
    { env: { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service' }, fetchImpl },
  );
  assert.equal(infra.status, 503);
  const infraBody = await infra.json();
  assert.deepEqual(infraBody, { infrastructure: 'unavailable' });
});

test('sparse current evidence cannot turn a previous incident into a recovery', async () => {
  const fetchImpl = async () => jsonResponse({
    partner: 'accor',
    status: 'down', // Stabilized SQL status carried through a short sparse window.
    paging_ready: false, raw_status: 'unknown',
    last_success_at: '2026-12-22T06:00:00Z',
    success_rate_24h: 0.1,
  });
  const response = await handlePartnerSyncMonitor(
    new Request('https://example.test/functions/v1/partner-sync-monitor?partner=accor'),
    { env: { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service' }, fetchImpl },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body, {
    partner: 'accor', status: 'unknown', partner_ok: null, alert_ready: false,
    last_success_at: null, success_rate_24h: null, infrastructure: 'ok',
  });
  assert.equal(classifyMonitorFailure(body), 'unknown');
  assert.equal(opsNotificationForTransition('down', 'unknown', 'unknown'), null);
});

test('infrastructure checks all snapshot rows via a dedicated health RPC', async () => {
  const env = { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service' };
  for (const healthy of [true, false]) {
    const fetchImpl = async (url, init) => {
      assert.equal(url, 'https://example.test/rest/v1/rpc/partner_sync_monitor_health_v1');
      assert.deepEqual(JSON.parse(init.body), {});
      return jsonResponse(healthy);
    };
    const response = await handlePartnerSyncMonitor(
      new Request('https://example.test/functions/v1/partner-sync-monitor?scope=infrastructure'),
      { env, fetchImpl },
    );
    assert.equal(response.status, healthy ? 200 : 503);
    assert.deepEqual(await response.json(), { infrastructure: healthy ? 'ok' : 'unavailable' });
  }
});

test('infrastructure or invalid evidence cannot be interpreted as a partner pass', async () => {
  const env = { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service' };
  const failures = [
    async () => jsonResponse({ code: 'upstream' }, 500),
    async () => jsonResponse({ partner: 'accor', status: 'operational' }), // Old/mismatched RPC.
    async () => new Response('Non-JSON gateway reply'),
  ];
  for (const fetchImpl of failures) {
    const response = await handlePartnerSyncMonitor(
      new Request('https://example.test/functions/v1/partner-sync-monitor?partner=accor'),
      { env, fetchImpl },
    );
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.partner_ok, null);
    assert.equal(body.alert_ready, false);
  }
});

test('legacy partner keyword checks stop provisioning without changing incidents', async () => {
  const api = createContractAwareBetterStack({
    existingMonitors: [{
      id: 'legacy-1',
      attributes: { url: 'https://example.supabase.co/functions/v1/partner-sync-monitor?view=html&partner=accor' },
    }],
  });
  await assert.rejects(
    provisionPartnerMonitors({ env: provisionEnv, fetchImpl: api.fetchImpl, apply: true, log() {} }),
    /Retire legacy per-partner monitors \(legacy-1\).*No changes were made/,
  );
  assert.ok(api.calls.every((call) => call.method === 'GET'));
});

test('provisioner makes no writes if the infrastructure route already fails', async () => {
  const api = createContractAwareBetterStack();
  const fetchImpl = async (input, init) => {
    if (String(input).includes('scope=infrastructure')) return jsonResponse({ infrastructure: 'unavailable' }, 503);
    return api.fetchImpl(input, init);
  };
  await assert.rejects(
    provisionPartnerMonitors({ env: provisionEnv, fetchImpl, apply: true, log() {} }),
    /Infrastructure endpoint is not healthy; no changes were made/,
  );
  assert.ok(api.calls.every((call) => call.method === 'GET'));
});

test('provisioner creates only an infrastructure keyword monitor and a public metrics link', async () => {
  const api = createContractAwareBetterStack();

  await provisionPartnerMonitors({
    env: provisionEnv,
    fetchImpl: api.fetchImpl,
    apply: true,
    log() {},
  });

  const createdMonitors = api.calls.filter((call) => call.method === 'POST' && call.url.endsWith('/api/v6/monitors'));
  assert.equal(createdMonitors.length, 1);
  assert.ok(createdMonitors.every((call) => call.body.monitor_type === 'keyword'));
  assert.equal(api.calls.some((call) => call.url.includes('partner=')), false);
  assert.ok(createdMonitors.some((call) => call.body.required_keyword === '"infrastructure":"ok"'));
  assert.ok(createdMonitors.every((call) => call.body.escalation_policy_id === 'pol_ops'));
  assert.ok(createdMonitors.every((call) => call.body.check_frequency === 180));
  assert.equal(createdMonitors.some((call) => Object.hasOwn(call.body, 'policy_id')), false);

  const createdResources = api.calls.filter((call) => call.method === 'POST' && call.url.includes('/resources'));
  assert.equal(createdResources.length, 1);
  assert.ok(createdResources.every((call) => call.body.widget_type === 'history'));

  const pagePatch = api.calls.find((call) => call.method === 'PATCH' && call.url.includes('/api/v8/status-pages/'));
  assert.ok(pagePatch);
  assert.ok(pagePatch.body.navigation_links.some((link) =>
    link.text === 'Sync metrics'
    && link.href === 'https://example.supabase.co/functions/v1/partner-sync-monitor?view=html'));
  assert.equal(api.calls.some((call) => call.url.includes('/api/v2/')), false);
});

test('repeat provision leaves matching monitors unchanged and PATCHes drifted settings', async () => {
  const matching = createContractAwareBetterStack();
  await provisionPartnerMonitors({
    env: provisionEnv,
    fetchImpl: matching.fetchImpl,
    apply: true,
    log() {},
  });
  matching.calls.length = 0;
  await provisionPartnerMonitors({
    env: provisionEnv,
    fetchImpl: matching.fetchImpl,
    apply: true,
    log() {},
  });
  assert.equal(matching.calls.some((call) => call.method === 'POST' && call.url.endsWith('/api/v6/monitors')), false);
  assert.equal(matching.calls.some((call) => call.method === 'PATCH' && call.url.includes('/api/v6/monitors/')), false);
  assert.equal(matching.calls.some((call) => call.method === 'PATCH' && call.url.includes('/api/v8/status-pages/')), false);

  const driftedMonitors = matching.monitors.map((monitor) => ({
    id: monitor.id,
    attributes: {
      ...monitor.attributes,
      check_frequency: 300,
      confirmation_period: 0,
      recovery_period: 180,
      escalation_policy_id: 'old_policy',
    },
  }));
  const drifted = createContractAwareBetterStack({
    existingMonitors: driftedMonitors,
    existingResources: matching.resources,
    statusPage: matching.page,
  });
  await provisionPartnerMonitors({
    env: provisionEnv,
    fetchImpl: drifted.fetchImpl,
    apply: true,
    log() {},
  });
  const patches = drifted.calls.filter((call) => call.method === 'PATCH' && call.url.includes('/api/v6/monitors/'));
  assert.equal(patches.length, 1);
  assert.ok(patches.every((call) => call.body.check_frequency === 180));
  assert.ok(patches.every((call) => call.body.confirmation_period === 300));
  assert.ok(patches.every((call) => call.body.recovery_period === 300));
  assert.ok(patches.every((call) => call.body.escalation_policy_id === 'pol_ops'));
  assert.equal(drifted.calls.some((call) => call.method === 'POST' && call.url.endsWith('/api/v6/monitors')), false);
});

test('rerun without BETTERSTACK_OPS_POLICY_ID preserves existing escalation policy', async () => {
  const api = createContractAwareBetterStack();
  await provisionPartnerMonitors({
    env: provisionEnv,
    fetchImpl: api.fetchImpl,
    apply: true,
    log() {},
  });
  assert.ok(api.monitors.every((monitor) => monitor.attributes.escalation_policy_id === 'pol_ops'));

  api.calls.length = 0;
  const { BETTERSTACK_OPS_POLICY_ID, ...envWithoutPolicy } = provisionEnv;
  await provisionPartnerMonitors({
    env: envWithoutPolicy,
    fetchImpl: api.fetchImpl,
    apply: true,
    log() {},
  });

  assert.equal(api.calls.some((call) => call.method === 'PATCH' && call.url.includes('/api/v6/monitors/')), false);
  assert.equal(api.calls.some((call) => Object.hasOwn(call.body ?? {}, 'escalation_policy_id')), false);
  assert.ok(api.monitors.every((monitor) => monitor.attributes.escalation_policy_id === 'pol_ops'));

  api.monitors.forEach((monitor) => {
    monitor.attributes.check_frequency = 300;
  });
  api.calls.length = 0;
  await provisionPartnerMonitors({
    env: envWithoutPolicy,
    fetchImpl: api.fetchImpl,
    apply: true,
    log() {},
  });
  const patches = api.calls.filter((call) => call.method === 'PATCH' && call.url.includes('/api/v6/monitors/'));
  assert.equal(patches.length, 1);
  assert.ok(patches.every((call) => call.body.check_frequency === 180));
  assert.ok(patches.every((call) => !Object.hasOwn(call.body, 'escalation_policy_id')));
  assert.ok(api.monitors.every((monitor) => monitor.attributes.escalation_policy_id === 'pol_ops'));
});

test('degradation and recovery wait for a second matching check', () => {
  const firstDrop = applyHysteresis('operational', null, 0, 'degraded');
  assert.equal(firstDrop.published, 'operational');
  const secondDrop = applyHysteresis(
    firstDrop.published,
    firstDrop.pendingStatus,
    firstDrop.pendingCount,
    'degraded',
  );
  assert.equal(secondDrop.published, 'degraded');
});

test('public HTML helper includes rate and timestamp', () => {
  const html = renderPublicMonitorHtml({
    partner: 'marriott',
    status: 'degraded',
    paging_ready: true, raw_status: 'degraded',
    last_success_at: '2026-12-22T06:00:00Z',
    success_rate_24h: 0.8,
    infrastructure: 'ok',
  });
  assert.match(html, /24-hour success rate: 80%/);
  assert.match(html, /Last successful sync: 2026-12-22T06:00:00Z/);
  assert.match(renderPublicMonitorIndexHtml(), /href="\?partner=marriott&view=html"/);
});

test('malformed known snapshot is unavailable and cannot authorize an incident change', async () => {
  const request = new Request('https://example.test/functions/v1/partner-sync-monitor?partner=accor');
  const env = { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service' };
  for (const invalid of [{ paging_ready: 'true' }, { paging_ready: undefined }, { success_rate_24h: '' }, { last_success_at: 'not a timestamp' }]) {
    const response = await handlePartnerSyncMonitor(request, {
      env,
      fetchImpl: async () => jsonResponse({
        partner: 'accor', status: 'degraded', paging_ready: true, raw_status: 'degraded',
        success_rate_24h: 0.55, last_success_at: null, ...invalid,
      }),
    });
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.partner_ok, null);
    assert.equal(body.alert_ready, false);
  }
});

test('a known community verdict alone cannot page or recover', async () => {
  for (const status of ['down', 'degraded', 'operational']) {
    const response = await handlePartnerSyncMonitor(
      new Request('https://example.test/functions/v1/partner-sync-monitor?partner=indigo'),
      {
        env: { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'fixture' },
        fetchImpl: async () => jsonResponse({
          partner: 'indigo', status, raw_status: status, paging_ready: false,
          last_success_at: null, success_rate_24h: status === 'operational' ? 1 : 0.25,
        }),
      },
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.status, status);
    assert.equal(body.alert_ready, false);
  }
});
