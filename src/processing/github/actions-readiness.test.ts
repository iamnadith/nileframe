/** @jest-environment node */
import { ensureProcessorActions } from './client';
import { WORKFLOW } from './policy';
jest.mock('@/platforms/postgres', () => ({ query: jest.fn(), withPostgresTransaction: jest.fn() }));
jest.mock('@/access/enrollment', () => ({ sealAccessData: jest.fn(), unsealAccessData: jest.fn() }));
jest.mock('./configuration', () => ({ githubOAuthSettings: jest.fn() }));
const originalFetch = global.fetch;
let enabled: boolean, state: string, owner: number, denied: boolean;
const requests: { path: string; method: string; body?: Record<string, unknown> }[] = [];
beforeEach(() => {
  enabled = true; state = 'active'; owner = 22; denied = false; requests.length = 0;
  global.fetch = jest.fn(async (input, init) => {
    const path = new URL(String(input)).pathname, method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ path, method, body });
    if (path === '/repositories/11') return Response.json({ id: 11, owner: { id: owner }, full_name: 'fixture/processor' });
    if (path.endsWith('/actions/permissions')) {
      if (method === 'PUT') { if (denied) return new Response(null, { status: 403 }); enabled = body.enabled; return new Response(null, { status: 204 }); }
      return Response.json({ enabled, allowed_actions: 'selected', sha_pinning_required: true });
    }
    if (path.endsWith('/' + WORKFLOW + '/enable')) { state = 'active'; return new Response(null, { status: 204 }); }
    if (path.endsWith('/' + WORKFLOW)) return Response.json({ state });
    throw new Error('Unexpected fixture API path');
  });
});
afterAll(() => { global.fetch = originalFetch; });
it.each([0, 1])('handles an inherited enabled policy with %i indexed workflows', async count => {
  const api = global.fetch;
  let missing = true;
  global.fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path === '/repositories/11') return Response.json({ id: 11, owner: { id: 22 },
      fork: true, parent: { id: 1331389790 }, full_name: 'fixture/processor' });
    if (path.endsWith('/actions/workflows')) return Response.json({ total_count: count });
    if (path.includes('/contents/')) return Response.json({ type: 'file', path: '.github/workflows/' + WORKFLOW });
    if (missing && path.endsWith('/' + WORKFLOW)) {
      missing = false;
      return new Response(null, { status: 404 });
    }
    return api(input, init);
  };
  await check();
  const writes = requests.filter(request => request.method === 'PUT');
  expect(writes).toHaveLength(count === 0 ? 1 : 0);
  if (!count) expect(writes[0].body).toEqual({ enabled: true, allowed_actions: 'selected', sha_pinning_required: true });
});
const check = () => ensureProcessorActions('fixture-token', '22', '11', 'fixture/processor');
it('leaves active repositories and workflows unchanged', async () => {
  await check(); expect(requests.every(row => row.method === 'GET')).toBe(true);
});
it.each(['disabled_fork', 'disabled_inactivity', 'disabled_manually'])('repairs %s before dispatch', async reason => {
  state = reason; await check();
  expect(state).toBe('active'); expect(requests.filter(row => row.path.endsWith('/enable'))).toHaveLength(1);
  expect(requests.some(row => row.path.endsWith('/dispatches'))).toBe(false);
});
it('re-enables repo Actions while preserving the allowlist and SHA policy', async () => {
  enabled = false; await check();
  expect(requests.find(row => row.method === 'PUT')?.body).toEqual({ enabled: true, allowed_actions: 'selected', sha_pinning_required: true });
});
it('checks numeric ownership before changing settings', async () => {
  owner = 999; enabled = false;
  await expect(check()).rejects.toThrow('ownership'); expect(requests).toHaveLength(1);
});
it('surfaces GitHub policy restrictions without trying broader permissions', async () => {
  enabled = false; denied = true;
  await expect(check()).rejects.toThrow('GitHub denied');
  expect(requests.filter(row => row.method === 'PUT')).toHaveLength(1);
  expect(requests.some(row => row.path.includes('/orgs/') || row.path.includes('/permissions/workflow'))).toBe(false);
});
it('does not attempt to resurrect a deleted workflow', async () => {
  state = 'deleted'; await expect(check()).rejects.toThrow('unavailable');
  expect(requests.every(row => row.method === 'GET')).toBe(true);
});
it('waits for a fork to appear in the Actions index after repository enablement', async () => {
  enabled = false; state = 'disabled_fork';
  const api = global.fetch;
  let missing = true;
  global.fetch = async (input, init) => {
    if (missing && String(input).endsWith('/' + WORKFLOW)) {
      missing = false;
      return new Response(null, { status: 404 });
    }
    return api(input, init);
  };
  await check();
  expect(state).toBe('active');
  expect(requests.filter(request => request.method === 'PUT')).toHaveLength(2);
});
