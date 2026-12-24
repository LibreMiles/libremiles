import { mkdir, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const incidentOwnershipKey = 'LibreMiles automation owner';
export const incidentOwnershipValue = 'partner-sync-reconciler-v1';

const api = new URL('https://incidents.betterstack.com');
const listPath = '/api/v8/incidents';
const monitorPath = '/functions/v1/partner-sync-monitor';
const pageSize = '50';
const maxPages = 20;
const holds = new Set(['Started', 'Acknowledged', 'Validating', 'Unconfirmed']);
const partners = new Map([
  ['air-india', 'Air India Maharaja Club'],
  ['indigo', 'IndiGo BluChip'],
  ['accor', 'Accor ALL'],
  ['marriott', 'Marriott Bonvoy'],
  ['singapore-airlines', 'Singapore Airlines KrisFlyer'],
  ['qatar-airways', 'Qatar Airways Privilege Club'],
  ['virgin-atlantic', 'Virgin Atlantic Flying Club'],
]);

export const incidentName = (partner) => `LibreMiles community sync: ${partner}`;

const record = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const numericId = (value) => typeof value === 'string' && /^[1-9]\d{0,24}$/.test(value);
const teamId = (value) => typeof value === 'string' && /^t[1-9]\d{0,24}$/.test(value);

function configure(env, apply) {
  const { SUPABASE_URL: project, BETTERSTACK_API_TOKEN: token, BETTERSTACK_TEAM_ID: team,
    BETTERSTACK_OPS_POLICY_ID: policy, BETTERSTACK_REQUESTER_EMAIL: requester } = env;
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(project ?? '')) {
    throw new Error('Set SUPABASE_URL to the exact HTTPS Supabase project origin.');
  }
  if (!token || !/^[\x21-\x7e]{1,1024}$/.test(token) || !teamId(team) || !numericId(policy)) {
    throw new Error('Set a team-scoped BETTERSTACK_API_TOKEN, BETTERSTACK_TEAM_ID (t123), and BETTERSTACK_OPS_POLICY_ID.');
  }
  if (apply && (!requester || requester.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requester))) {
    throw new Error('Set BETTERSTACK_REQUESTER_EMAIL for an apply run.');
  }
  return { project: new URL(project), token, team, policy, requester };
}

function selectedPartners(partner) {
  if (partner === 'all') return [...partners.keys()];
  if (!partners.has(partner)) throw new Error('Unknown partner selection.');
  return [partner];
}

function plausibleTimestamp(value) {
  return typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value)) && Date.parse(value) <= Date.now() + 60_000;
}

async function readMonitor(fetchImpl, project, parameter, value) {
  const url = new URL(monitorPath, project);
  url.searchParams.set(parameter, value);
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    return response.status === 200 ? await response.json() : null;
  } catch {
    return null;
  }
}

async function healthyPipeline(fetchImpl, project) {
  const value = await readMonitor(fetchImpl, project, 'scope', 'infrastructure');
  return record(value) && value.infrastructure === 'ok';
}

async function decisionFor(fetchImpl, project, partner) {
  const value = await readMonitor(fetchImpl, project, 'partner', partner);
  if (!record(value) || value.partner !== partner || value.infrastructure !== 'ok' ||
      value.alert_ready !== true || typeof value.success_rate_24h !== 'number' ||
      !Number.isFinite(value.success_rate_24h) || value.success_rate_24h < 0 ||
      value.success_rate_24h > 1 ||
      !(value.last_success_at === null || plausibleTimestamp(value.last_success_at))) {
    return null;
  }
  if (value.status === 'operational' && value.partner_ok === true &&
      value.success_rate_24h >= 0.8 && value.last_success_at !== null) {
    return { action: 'resolve', status: value.status };
  }
  // The degraded verdict can be triggered by the shorter recent window even
  // when the 24-hour rate is above 90%. Do not recompute it from that rate.
  const plausibleFault = value.status === 'down'
    ? value.success_rate_24h <= 0.5
    : value.status === 'degraded' && value.success_rate_24h >= 0.5 && value.success_rate_24h < 1;
  if (plausibleFault && value.partner_ok === false) {
    return { action: 'create', status: value.status };
  }
  return null;
}

function incidentUrl(team, id, action) {
  const url = new URL(listPath, api);
  if (id !== undefined) {
    if (!numericId(id)) throw new Error('Unexpected Better Stack incident ID.');
    url.pathname += `/${id}`;
  }
  if (action === 'resolve') url.pathname += '/resolve';
  url.searchParams.set('team_id', team);
  return url;
}

function listUrl(team, page) {
  const url = incidentUrl(team);
  url.searchParams.set('resolved', 'false');
  url.searchParams.set('per_page', pageSize);
  url.searchParams.set('page', String(page));
  return url;
}

function verifyNextLink(next, expected) {
  if (typeof next !== 'string' || next !== next.trim()) throw new Error('Invalid Better Stack pagination link.');
  const url = new URL(next, new URL(listPath, api));
  if (url.origin !== api.origin || url.pathname !== listPath || url.username || url.password || url.hash ||
      url.searchParams.get('page') !== expected.searchParams.get('page')) {
    throw new Error('Unexpected Better Stack pagination URL.');
  }
  for (const [key, value] of url.searchParams) {
    if (url.searchParams.getAll(key).length !== 1 || expected.searchParams.get(key) !== value) {
      throw new Error('Unexpected Better Stack pagination filter.');
    }
  }
}

async function incidentRequest(fetchImpl, config, url, { body, expected = 200 } = {}) {
  // Do not forward the token to endpoints or redirects supplied by response data.
  if (url.origin !== api.origin || url.username || url.password || url.hash ||
      !/^\/api\/v8\/incidents(?:\/[1-9]\d{0,24}(?:\/resolve)?)?$/.test(url.pathname) ||
      url.searchParams.get('team_id') !== config.team) {
    throw new Error('Unexpected Better Stack request URL.');
  }
  const method = body ? 'POST' : 'GET';
  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new Error(`Better Stack ${method} failed. Verify incident state before any retry.`);
  }
  if (response.status !== expected) {
    throw new Error(`Better Stack ${method} returned HTTP ${response.status}. Verify incident state before any retry.`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error('Better Stack returned malformed JSON. Verify incident state before any retry.');
  }
}

function validateIncident(incident) {
  if (!record(incident) || !numericId(incident.id) || incident.type !== 'incident' ||
      !record(incident.attributes) || !teamId(incident.attributes.team_id) ||
      !(incident.attributes.name === null || typeof incident.attributes.name === 'string')) {
    throw new Error('Better Stack returned a malformed incident.');
  }
  return incident;
}

async function listOpenIncidents(fetchImpl, config) {
  const incidents = new Map();
  let total;
  for (let page = 1; page <= maxPages; page += 1) {
    const response = await incidentRequest(fetchImpl, config, listUrl(config.team, page));
    const count = response?.pagination?.total_count;
    if (!Array.isArray(response?.data) || response.data.length > Number(pageSize) ||
        !Number.isSafeInteger(count) || count < 0 || count > maxPages * Number(pageSize) ||
        (total !== undefined && total !== count)) {
      throw new Error('Better Stack incident pagination is invalid or changed during the read.');
    }
    total = count;
    for (const item of response.data) {
      const incident = validateIncident(item);
      if (incidents.has(incident.id)) throw new Error('Better Stack repeated an incident during pagination.');
      incidents.set(incident.id, incident);
    }
    if (response.pagination.next === null) {
      if (incidents.size !== total) throw new Error('Better Stack incident pagination was incomplete.');
      return [...incidents.values()];
    }
    if (!response.data.length || incidents.size >= total) throw new Error('Better Stack returned an inconsistent page.');
    verifyNextLink(response.pagination.next, listUrl(config.team, page + 1));
  }
  throw new Error('Better Stack incident pagination exceeded its safety limit.');
}

function isOwned(incident, partner, config) {
  const attributes = incident.attributes;
  const marker = attributes.metadata?.[incidentOwnershipKey];
  return attributes.name === incidentName(partner) && attributes.team_id === config.team &&
    attributes.escalation_policy_id === config.policy && attributes.shared === false &&
    attributes.url === null && incident.relationships?.monitor?.data == null &&
    incident.relationships?.heartbeat?.data == null &&
    Array.isArray(marker) && marker.length === 1 &&
    marker[0]?.type === 'String' && marker[0]?.value === incidentOwnershipValue;
}

function currentFor(incidents, partner, config) {
  const matches = incidents.filter(({ attributes }) =>
    attributes.name === incidentName(partner) && attributes.team_id === config.team);
  if (matches.length > 1) return { conflict: 'duplicate_name' };
  if (matches.some((item) => !isOwned(item, partner, config) ||
      !holds.has(item.attributes.status) || item.attributes.resolved_at !== null)) {
    return { conflict: 'name_collision' };
  }
  return { incident: matches[0] };
}

function incidentBody(partner, status, config) {
  return {
    name: incidentName(partner),
    summary: `${partners.get(partner)}: LibreMiles community sync ${status}`,
    description: 'This is a confirmed community sync signal, not a claim that the loyalty provider is offline.',
    requester_email: config.requester,
    escalation_policy_id: config.policy,
    metadata: { [incidentOwnershipKey]: incidentOwnershipValue },
    call: false,
    sms: false,
    email: false,
    push: false,
    critical_alert: false,
    team_wait: null,
  };
}

export async function reconcilePartnerIncidents({
  env = process.env,
  fetchImpl = fetch,
  partner = 'all',
  apply = false,
  report = () => {},
} = {}) {
  if (typeof apply !== 'boolean') throw new Error('Apply must be explicitly true or false.');
  const config = configure(env, apply);
  const selection = selectedPartners(partner);
  const results = [];
  const result = (selected, action, reason, incident) => {
    const entry = { partner: selected, action, reason, ...(incident ? { incident_id: incident.id } : {}) };
    results.push(entry);
    report(entry);
  };
  if (!await healthyPipeline(fetchImpl, config.project)) {
    for (const selected of selection) result(selected, 'unchanged', 'infrastructure_unavailable');
    return results;
  }

  const checks = new Map(await Promise.all(selection.map(async (selected) =>
    [selected, await decisionFor(fetchImpl, config.project, selected)])));
  const incidents = [...checks.values()].some(Boolean) ? await listOpenIncidents(fetchImpl, config) : [];

  for (const selected of selection) {
    const desired = checks.get(selected);
    if (!desired) {
      result(selected, 'unchanged', 'no_confident_evidence');
      continue;
    }
    const current = currentFor(incidents, selected, config);
    if (current.conflict) {
      result(selected, 'unchanged', current.conflict);
      continue;
    }
    if (desired.action === 'create' && current.incident) {
      result(selected, 'unchanged', 'already_open', current.incident);
      continue;
    }
    if (desired.action === 'resolve' && !current.incident) {
      result(selected, 'unchanged', 'nothing_to_resolve');
      continue;
    }
    if (!apply) {
      result(selected, `would_${desired.action}`, desired.status, current.incident);
      continue;
    }
    const stillConfirmed = async () => {
      const healthy = await healthyPipeline(fetchImpl, config.project);
      const evidence = healthy && await decisionFor(fetchImpl, config.project, selected);
      return evidence && evidence.action === desired.action && evidence.status === desired.status;
    };

    if (desired.action === 'create') {
      const latest = currentFor(await listOpenIncidents(fetchImpl, config), selected, config);
      if (latest.conflict || latest.incident) {
        result(selected, 'unchanged', latest.conflict ?? 'already_open', latest.incident);
        continue;
      }
      if (!await stillConfirmed()) {
        result(selected, 'unchanged', 'evidence_changed');
        continue;
      }
      const created = validateIncident((await incidentRequest(fetchImpl, config, incidentUrl(config.team), {
        body: incidentBody(selected, desired.status, config),
        expected: 201,
      })).data);
      if (!isOwned(created, selected, config) || !holds.has(created.attributes.status) ||
          created.attributes.resolved_at !== null) {
        throw new Error('Created incident did not confirm ownership or its open state. Review Better Stack.');
      }
      result(selected, 'created', desired.status, created);
    } else {
      const { id } = current.incident;
      const latest = validateIncident((await incidentRequest(fetchImpl, config, incidentUrl(config.team, id))).data);
      if (latest.id !== id || !isOwned(latest, selected, config) ||
          !holds.has(latest.attributes.status) || latest.attributes.resolved_at !== null) {
        result(selected, 'unchanged', 'incident_changed');
        continue;
      }
      if (!await stillConfirmed()) {
        result(selected, 'unchanged', 'evidence_changed');
        continue;
      }
      const resolved = validateIncident((await incidentRequest(fetchImpl, config, incidentUrl(config.team, id, 'resolve'), {
        body: { resolved_by: 'LibreMiles community sync reconciler' },
      })).data);
      if (resolved.id !== id || !isOwned(resolved, selected, config) || resolved.attributes.status !== 'Resolved' ||
          !plausibleTimestamp(resolved.attributes.resolved_at)) {
        throw new Error('Resolution did not confirm ownership or its resolved state. Review Better Stack.');
      }
      result(selected, 'resolved', desired.status, resolved);
    }
  }
  return results;
}

async function runCli(args) {
  let apply = false;
  let partner;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--apply' && !apply) apply = true;
    else if (args[index] === '--partner' && !partner && args[index + 1]) partner = args[++index];
    else throw new Error('Usage: node supabase/scripts/reconcile-partner-incidents.mjs [--partner SLUG|all] [--apply]');
  }
  if (apply && !partner) throw new Error('Apply requires an explicit --partner SLUG or --partner all.');
  const config = configure(process.env, apply);
  selectedPartners(partner ?? 'all');
  const options = {
    apply, partner: partner ?? 'all',
    report: (entry) => console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', ...entry })),
  };
  if (!apply) return reconcilePartnerIncidents(options);

  // Single host, single operator. The API does not document a create idempotency key.
  const lock = join(tmpdir(), `libremiles-partner-incidents-${config.team}-${config.policy}.lock`);
  try {
    await mkdir(lock, { mode: 0o700 });
  } catch {
    throw new Error('Another reconciler may be running. Confirm its state before removing the local lock.');
  }
  try {
    return await reconcilePartnerIncidents(options);
  } finally {
    await rmdir(lock);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runCli(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : 'Incident reconciliation failed.');
    process.exitCode = 1;
  });
}
