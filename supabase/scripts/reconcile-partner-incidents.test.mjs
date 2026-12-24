import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  incidentName,
  incidentOwnershipKey,
  incidentOwnershipValue,
  reconcilePartnerIncidents,
} from './reconcile-partner-incidents.mjs';

const env = {
  SUPABASE_URL: 'https://syntheticprojectxxxx.supabase.co',
  BETTERSTACK_API_TOKEN: 'synthetic-better-stack-token',
  BETTERSTACK_TEAM_ID: 't123',
  BETTERSTACK_OPS_POLICY_ID: '456',
  BETTERSTACK_REQUESTER_EMAIL: 'reconciler@example.test',
};
const partner = 'indigo';
const activeTime = () => new Date().toISOString();
const incidentAPI = 'https://incidents.betterstack.com/api/v8/incidents';

function payload(status, extra = {}) {
  return {
    partner,
    status,
    success_rate_24h: { operational: 0.95, degraded: 0.98, down: 0.2, unknown: null }[status],
    partner_ok: status === 'unknown' ? null : status === 'operational',
    last_success_at: status === 'unknown' ? null : activeTime(),
    infrastructure: 'ok',
    alert_ready: status !== 'unknown',
    ...extra,
  };
}

function owned(id = '101', attributes = {}, relationships = {}) {
  return {
    id,
    type: 'incident',
    attributes: {
      name: incidentName(partner),
      team_id: env.BETTERSTACK_TEAM_ID,
      escalation_policy_id: env.BETTERSTACK_OPS_POLICY_ID,
      shared: false,
      status: 'Started',
      resolved_at: null,
      url: null,
      metadata: { [incidentOwnershipKey]: [{ type: 'String', value: incidentOwnershipValue }] },
      ...attributes,
    },
    relationships,
  };
}

const json = (data, status = 200) => Response.json(data, { status });
const page = (data, next = null, total_count = data.length) => ({ data, pagination: { next, total_count } });

function harness({ initial = [], initialStatus = 'down', get, getList, getMonitor, write } = {}) {
  const calls = [];
  let monitorHits = 0;
  let listHits = 0;
  let state = typeof initialStatus === 'string' ? payload(initialStatus) : initialStatus;
  const stored = [...initial];
  const fetchImpl = async (url, options) => {
    assert.ok(url instanceof URL);
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ url, method: options.method, body, headers: options.headers });
    if (url.origin === env.SUPABASE_URL) {
      assert.equal(url.pathname, '/functions/v1/partner-sync-monitor');
      assert.equal(options.method, 'GET');
      assert.equal(options.headers.Authorization, undefined);
      assert.equal(body, null);
      if (url.searchParams.get('scope') === 'infrastructure') {
        return getMonitor ? getMonitor(url, monitorHits) : json({ infrastructure: 'ok' });
      }
      assert.equal(url.searchParams.get('partner'), partner);
      monitorHits += 1;
      return getMonitor ? getMonitor(url, monitorHits) : json(state);
    }
    assert.equal(url.origin, 'https://incidents.betterstack.com');
    assert.equal(url.searchParams.get('team_id'), env.BETTERSTACK_TEAM_ID);
    assert.equal(options.headers.Authorization, `Bearer ${env.BETTERSTACK_API_TOKEN}`);
    if (options.method === 'GET' && url.pathname === '/api/v8/incidents') {
      assert.equal(url.searchParams.get('resolved'), 'false');
      assert.equal(url.searchParams.get('per_page'), '50');
      listHits += 1;
      return getList ? getList(url, listHits) : json(page(stored.filter((v) => v.attributes.status !== 'Resolved')));
    }
    if (options.method === 'GET') {
      const id = url.pathname.split('/').at(-1);
      return get ? get(id) : json({ data: stored.find((i) => i.id === id) });
    }
    if (write) return write(url, options);
    if (url.pathname === '/api/v8/incidents') {
      assert.equal(body.escalation_policy_id, env.BETTERSTACK_OPS_POLICY_ID);
      assert.equal(body.requester_email, env.BETTERSTACK_REQUESTER_EMAIL);
      assert.equal(body.name, incidentName(partner));
      assert.deepEqual(body.metadata, { [incidentOwnershipKey]: incidentOwnershipValue });
      assert.equal(body.call, false);
      assert.equal(body.sms, false);
      assert.equal(body.critical_alert, false);
      assert.equal(body.team_wait, null);
      const data = owned(String(101 + stored.length));
      stored.push(data);
      return json({ data }, 201);
    }
    const id = /\/([1-9]\d*)\/resolve$/.exec(url.pathname)?.[1];
    assert.ok(id);
    assert.match(body.resolved_by, /LibreMiles/);
    const data = stored.find((i) => i.id === id);
    assert.ok(data);
    data.attributes.status = 'Resolved';
    data.attributes.resolved_at = activeTime();
    return json({ data });
  };
  return {
    calls, stored,
    writes: () => calls.filter(({ method }) => method === 'POST'),
    setStatus: (status) => { state = payload(status); },
    run: (options) => reconcilePartnerIncidents({ env, fetchImpl, partner, ...options }),
  };
}

test('default dry run lists but cannot create or resolve incidents', async () => {
  const down = harness();
  assert.deepEqual(await down.run(), [{ partner, action: 'would_create', reason: 'down' }]);
  assert.equal(down.writes().length, 0);
  const healthy = harness({ initial: [owned()], initialStatus: 'operational' });
  assert.deepEqual(await healthy.run(), [{ partner, action: 'would_resolve', reason: 'operational', incident_id: '101' }]);
  assert.equal(healthy.writes().length, 0);
});

test('confirmed degradation creates once, down leaves it alone, explicit recovery resolves once', async () => {
  const h = harness({ initialStatus: 'degraded' });
  assert.equal((await h.run({ apply: true }))[0].action, 'created');
  assert.equal((await h.run({ apply: true }))[0].reason, 'already_open');
  h.setStatus('down');
  assert.equal((await h.run({ apply: true }))[0].reason, 'already_open');
  h.setStatus('operational');
  assert.equal((await h.run({ apply: true }))[0].action, 'resolved');
  assert.equal((await h.run({ apply: true }))[0].reason, 'nothing_to_resolve');
  assert.deepEqual(h.writes().map(({ url }) => url.pathname), ['/api/v8/incidents', '/api/v8/incidents/101/resolve']);
});

test('insufficient, held, malformed, contradictory, or misattributed evidence never writes', async () => {
  for (const invalid of [
    payload('unknown'),
    payload('operational', { alert_ready: false }),
    payload('down', { alert_ready: false }),
    payload('operational', { infrastructure: 'unavailable' }),
    payload('operational', { partner_ok: false }),
    payload('operational', { success_rate_24h: null }),
    payload('operational', { last_success_at: 'malformed' }),
    payload('down', { success_rate_24h: 1 }),
    payload('degraded', { success_rate_24h: 1.2 }),
    payload('degraded', { partner: 'accor' }),
    { ...payload('operational'), alert_ready: undefined },
    [{ ...payload('operational') }],
    null,
  ]) {
    const h = harness({ initial: [owned()], initialStatus: invalid });
    assert.equal((await h.run({ apply: true }))[0].reason, 'no_confident_evidence');
    assert.equal(h.writes().length, 0);
    assert.equal(h.calls.filter(({ url }) => url.origin === 'https://incidents.betterstack.com').length, 0);
  }
});

test('unreachable infrastructure or partner endpoint leaves open incident untouched', async () => {
  for (const phase of ['infra', 'partner']) {
    const h = harness({ initial: [owned()], getMonitor(url) {
      if (phase === 'infra' || url.searchParams.has('partner')) throw new Error('synthetic network failure');
      return json({ infrastructure: 'ok' });
    } });
    assert.equal((await h.run({ apply: true }))[0].reason,
      phase === 'infra' ? 'infrastructure_unavailable' : 'no_confident_evidence');
    assert.equal(h.writes().length, 0);
  }
  const h = harness({ initial: [owned()], getMonitor(url) {
    return url.searchParams.has('scope') ? json({ infrastructure: 'ok' }) : json(payload('operational'), 503);
  } });
  assert.equal((await h.run({ apply: true }))[0].reason, 'no_confident_evidence');
  assert.equal(h.writes().length, 0);
});

test('later-page incident with configured policy is resolved; similarly named and other-team incidents are untouched', async () => {
  const h = harness({
    initial: [owned('101'), owned('102', { team_id: 't999' })],
    initialStatus: 'operational',
    getList(url) {
      return url.searchParams.get('page') === '1'
        ? json(page([owned('102', { team_id: 't999' }), owned('103', { name: `${incidentName(partner)} (human)` })],
          `${incidentAPI}?page=2`, 3))
        : json(page([owned('101')], null, 3));
    },
  });
  assert.equal((await h.run({ apply: true }))[0].action, 'resolved');
  assert.deepEqual(h.writes().map(({ url }) => url.pathname), ['/api/v8/incidents/101/resolve']);
  assert.equal(h.stored[1].attributes.status, 'Started');
});

test('duplicate, unrelated, wrong policy, automation-less and monitor-backed same-name incidents are never mutated', async () => {
  for (const initial of [
    [owned(), owned('102')],
    [owned('101', { escalation_policy_id: '777' })],
    [owned('101', { metadata: {} })],
    [owned('101', { shared: true })],
    [owned('101', { url: 'https://example.test/monitor' })],
    [owned('101', {}, { heartbeat: { data: { id: '1' } } })],
    [owned('101', {}, { monitor: { data: { id: '1' } } })],
  ]) {
    const h = harness({ initial, initialStatus: 'operational' });
    assert.match((await h.run({ apply: true }))[0].reason, /duplicate_name|name_collision/);
    assert.equal(h.writes().length, 0);
    h.setStatus('down');
    assert.match((await h.run({ apply: true }))[0].reason, /duplicate_name|name_collision/);
    assert.equal(h.writes().length, 0);
  }
});

test('unexpected pagination links fail before follow-up requests or writes', async () => {
  for (const next of [
    'https://example.test/api/v8/incidents?page=2',
    'https://incidents.betterstack.com.example.test/api/v8/incidents?page=2',
    'https://user@incidents.betterstack.com/api/v8/incidents?page=2',
    'https://incidents.betterstack.com/api/v8/monitors?page=2',
    `${incidentAPI}?page=1`,
    `${incidentAPI}?page=2&team_id=t999`,
    `${incidentAPI}?page=2&resolved=true`,
    `${incidentAPI}?page=2&page=3`,
    `${incidentAPI}?page=2#fragment`,
  ]) {
    const h = harness({ getList: () => json(page([owned()], next, 2)) });
    await assert.rejects(h.run({ apply: true }), /Unexpected Better Stack pagination/);
    assert.equal(h.writes().length, 0);
    assert.equal(h.calls.filter(({ url }) => url.origin === 'https://incidents.betterstack.com').length, 1);
  }
});

test('incomplete pagination and list read failures fail without writing or leaking upstream error body', async () => {
  for (const getList of [
    () => json(page([], null, 1)),
    () => json({ data: [] }),
    () => json(page([owned(), owned()], null, 2)),
    () => { throw new Error(env.BETTERSTACK_API_TOKEN); },
    () => new Response(env.BETTERSTACK_API_TOKEN, { status: 503 }),
  ]) {
    const h = harness({ getList });
    await assert.rejects(h.run({ apply: true }), (error) =>
      /Better Stack/.test(error.message) && !error.message.includes(env.BETTERSTACK_API_TOKEN));
    assert.equal(h.writes().length, 0);
  }
});

test('freshly changed evidence or incident ownership cancels an apply mutation', async () => {
  const lostEvidence = harness({ getMonitor(url, n) {
    return json(url.searchParams.has('scope')
      ? { infrastructure: 'ok' }
      : n === 1 ? payload('down') : payload('unknown'));
  } });
  assert.equal((await lostEvidence.run({ apply: true }))[0].reason, 'evidence_changed');
  assert.equal(lostEvidence.writes().length, 0);

  const changed = harness({ initial: [owned()], initialStatus: 'operational',
    get: () => json({ data: owned('101', { escalation_policy_id: '777' }) }) });
  assert.equal((await changed.run({ apply: true }))[0].reason, 'incident_changed');
  assert.equal(changed.writes().length, 0);

  const already = harness({ getList: (_, n) => json(n === 1 ? page([]) : page([owned()])) });
  assert.equal((await already.run({ apply: true }))[0].reason, 'already_open');
  assert.equal(already.writes().length, 0);
});

test('uncertain POST is not retried and does not expose credentials', async () => {
  const h = harness({ write() { throw new Error(env.BETTERSTACK_API_TOKEN); } });
  await assert.rejects(h.run({ apply: true }), (error) =>
    /Verify incident state before any retry/.test(error.message) && !error.message.includes(env.BETTERSTACK_API_TOKEN));
  assert.equal(h.writes().length, 1);
});

test('invalid URL, team, policy, or apply scope cannot reach any external API', async () => {
  const h = harness();
  for (const override of [
    { SUPABASE_URL: 'https://syntheticprojectxxxx.supabase.co/other' },
    { SUPABASE_URL: 'https://syntheticprojectxxxx.supabase.co@other.test' },
    { SUPABASE_URL: 'https://syntheticprojectxxxx.supabase.co.other.test' },
    { SUPABASE_URL: 'http://syntheticprojectxxxx.supabase.co' },
    { BETTERSTACK_TEAM_ID: '234' },
    { BETTERSTACK_OPS_POLICY_ID: 'team/234' },
    { BETTERSTACK_API_TOKEN: 'token\nheader' },
  ]) await assert.rejects(h.run({ env: { ...env, ...override } }));
  await assert.rejects(h.run({ apply: true, env: { ...env, BETTERSTACK_REQUESTER_EMAIL: '' } }));
  await assert.rejects(h.run({ partner: '../../../' }));
  assert.equal(h.calls.length, 0);
  const result = spawnSync(process.execPath, ['supabase/scripts/reconcile-partner-incidents.mjs', '--apply'], {
    env: {}, encoding: 'utf-8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Apply requires an explicit --partner/);
});
