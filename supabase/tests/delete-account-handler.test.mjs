// Fast HTTP contract tests for branches that are unsafe or difficult to
// induce on a running Auth service. Fake token accepted only by our stub.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleDeleteAccount } from '../functions/delete-account/handler.ts';

const url = 'http://127.0.0.1:34567';
const owner = '11111111-2222-4333-8444-555555555555';
const now = 1_800_000_000;
const session = '22222222-3333-4444-8555-666666666666';
const token = (overrides = {}) => 'fake.' + Buffer.from(JSON.stringify({
  sub: owner, role: 'authenticated', is_anonymous: false, session_id: session,
  iat: now, amr: [{ method: 'oauth', timestamp: now - 1 }], ...overrides,
})).toString('base64url') + '.signature';

async function invoke({ access = token(), remoteUser = owner, expectedSteps = [], body = { confirm: true },
  time = now, secret = 'test-service-key', project = url } = {}) {
  const calls = [];
  const request = new Request(url + '/functions/v1/delete-account', {
    method: 'POST',
    headers: { ...(access ? { Authorization: 'Bearer ' + access } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const response = await handleDeleteAccount(request, {
    env: { SUPABASE_URL: project, SUPABASE_SERVICE_ROLE_KEY: secret },
    now: () => time * 1000,
    fetchImpl: async (path, options) => {
      calls.push({ path, options });
      if (path === url + '/auth/v1/user') {
        assert.equal(options.headers.Authorization, 'Bearer ' + access);
        return Response.json({ id: remoteUser, is_anonymous: false });
      }
      assert.equal(path, url + '/auth/v1/admin/users/' + owner);
      assert.equal(options.headers.Authorization, 'Bearer ' + secret);
      const next = expectedSteps.shift();
      assert.ok(next, 'Unexpected privileged request');
      assert.equal(options.method ?? 'GET', next.method);
      if (next.method === 'DELETE') assert.deepEqual(JSON.parse(options.body), { should_soft_delete: false });
      if (next.throw) throw new Error('synthetic transport failure');
      return Response.json(next.body ?? {}, { status: next.status });
    },
  });
  assert.equal(expectedSteps.length, 0);
  return { response, calls, payload: await response.json() };
}

test('explicit confirmation cannot contain a target and a mismatched Auth subject cannot delete', async () => {
  const extra = await invoke({ body: { confirm: true, uid: owner } });
  assert.equal(extra.response.status, 400);
  assert.equal(extra.calls.length, 0);
  const mismatch = await invoke({ remoteUser: session });
  assert.equal(mismatch.response.status, 401);
  assert.equal(mismatch.calls.length, 1);
});

test('fresh token issue time, refresh-only methods and missing session do not qualify', async () => {
  for (const amr of [[], [{ method: 'token_refresh', timestamp: now }], [{ method: 'oauth', timestamp: now - 301 }]]) {
    const result = await invoke({ access: token({ amr }) });
    assert.equal(result.response.status, 403);
    assert.equal(result.payload.code, 'reauth_required');
    assert.equal(result.calls.length, 1);
  }
  for (const overrides of [{ session_id: '' }, { is_anonymous: true }, { client_id: session }]) {
    const result = await invoke({ access: token(overrides) });
    assert.equal(result.response.status, 401);
    assert.equal(result.calls.length, 1);
  }
});

test('only committed deletion or Auth-confirmed absence of the verified user succeeds', async () => {
  const direct = await invoke({ expectedSteps: [{ method: 'DELETE', status: 200 }] });
  assert.equal(direct.response.status, 200);
  assert.deepEqual(direct.payload, { deleted: true });
  const lost = await invoke({ expectedSteps: [
    { method: 'DELETE', throw: true },
    { method: 'GET', status: 404, body: { error_code: 'user_not_found' } },
  ] });
  assert.equal(lost.response.status, 200);
  for (const check of [
    { status: 404, body: { message: 'upstream route not found' } },
    { status: 200, body: { id: owner } },
    { status: 503 },
  ]) {
    const ambiguous = await invoke({ expectedSteps: [
      { method: 'DELETE', throw: true },
      { method: 'GET', ...check },
    ] });
    assert.equal(ambiguous.response.status, 502);
    assert.deepEqual(ambiguous.payload, { code: 'delete_unconfirmed' });
  }
});

test('status receipt is issued only to a recently verified owner and cannot authorize deletion', async () => {
  const prepare = { prepare: true };
  for (const [access, expected] of [[null, 401], [token({ amr: [] }), 403], [token({ sub: session }), 401]]) {
    const res = await invoke({ body: prepare, access });
    assert.equal(res.response.status, expected);
    assert.equal(res.payload.ticket, undefined);
  }
  const prepared = await invoke({ body: prepare });
  assert.equal(prepared.response.status, 200);
  assert.equal(prepared.calls.length, 1);
  assert.deepEqual(Object.keys(prepared.payload), ['ticket']);
  const { ticket } = prepared.payload;
  assert.ok(ticket.startsWith('v1.' + owner + '.'));
  for (const body of [{ ...prepare, uid: session }, { status: ticket, confirm: true }]) {
    const res = await invoke({ body });
    assert.equal(res.response.status, 400);
    assert.equal(res.calls.length, 0);
  }
  const res = await invoke({ access: ticket, body: { confirm: true } });
  assert.equal(res.response.status, 401);
  assert.equal(res.calls.length, 0);
});

test('status is a read-only exact owner check, independent of the deleted login', async () => {
  const { ticket } = (await invoke({ body: { prepare: true } })).payload;
  for (const [step, expected] of [
    [{ status: 200, body: { id: owner } }, false],
    [{ status: 404, body: { code: 'user_not_found' } }, true],
    [{ status: 404, body: { error_code: 'user_not_found' } }, true],
    [{ status: 404, body: { message: 'unrelated 404' } }, null],
    [{ status: 200, body: { id: session } }, null],
    [{ status: 401 }, null], [{ status: 503 }, null], [{ throw: true }, null],
  ]) {
    const res = await invoke({ access: null, body: { status: ticket }, expectedSteps: [{ method: 'GET', ...step }] });
    assert.equal(res.calls.length, 1);
    assert.equal(res.response.status, expected === null ? 502 : 200);
    assert.deepEqual(res.payload, expected === null ? { code: 'delete_unconfirmed' } : { deleted: expected });
    assert.equal(res.response.headers.get('Cache-Control'), 'no-store');
  }
});

test('invalid, retired or cross-project receipts do not perform an account lookup', async () => {
  const { ticket } = (await invoke({ body: { prepare: true } })).payload;
  for (const params of [
    { body: { status: owner } }, { body: { status: ticket.replace(owner, session) } },
    { time: now + 30 * 86400 }, { time: now - 20 },
    { secret: 'rotated-test-service-key' }, { project: url + '-another' },
  ]) {
    const res = await invoke({ access: null, body: { status: ticket }, ...params });
    assert.equal(res.response.status, 403);
    assert.deepEqual(res.payload, { code: 'invalid_status_ticket' });
    assert.equal(res.calls.length, 0);
  }
});
