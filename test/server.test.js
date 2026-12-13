import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createApp } from '../server.js';

const env = {
  PORT: '0',
  SORARE_CLIENT_ID: 'test-client',
  SORARE_CLIENT_SECRET: 'test-secret',
  SORARE_AGENT_KEY: 'test-agent-key',
  APP_SESSION_SECRET: 'test-session-secret-with-sufficient-length',
};

let server;
let baseUrl;
let calls;

function mockFetch(url, options = {}) {
  calls.push({ url: String(url), options });
  if (String(url).endsWith('/oauth/token')) {
    return Promise.resolve(Response.json({ access_token: 'mock-access-token', refresh_token: 'mock-refresh-token', expires_in: 3600 }));
  }
  if (String(url).endsWith('/graphql')) {
    const body = JSON.parse(options.body);
    return Promise.resolve(Response.json({ data: body.query.includes('currentUser') ? { currentUser: { slug: 'demo-user', nickname: 'Demo' } } : { demo: true } }));
  }
  throw new Error(`Unexpected request: ${url}`);
}

beforeEach(async () => {
  calls = [];
  server = createApp({ env: { ...env }, fetchImpl: mockFetch });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  if (server?.listening) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

async function connectWithOAuth() {
  const start = await fetch(`${baseUrl}/auth/sorare`, { redirect: 'manual' });
  assert.equal(start.status, 302);
  const authUrl = new URL(start.headers.get('location'));
  const state = authUrl.searchParams.get('state');
  const stateCookie = start.headers.get('set-cookie').match(/sorare_oauth_state=[^;,]+/)[0];
  const callback = await fetch(`${baseUrl}/auth/sorare/callback?state=${state}&code=mock-code`, {
    headers: { cookie: stateCookie },
    redirect: 'manual',
  });
  assert.equal(callback.status, 302);
  const setCookie = callback.headers.get('set-cookie');
  const sessionCookie = setCookie.match(/sorare_session=[^;,]+/)[0];
  return { sessionCookie, setCookie, state };
}

test('OAuth rejects a callback without the matching state cookie', async () => {
  const response = await fetch(`${baseUrl}/auth/sorare/callback?state=forged&code=mock-code`);
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test('OAuth callback creates a signed session cookie and session endpoint reads the profile', async () => {
  const { sessionCookie, setCookie } = await connectWithOAuth();
  assert.match(setCookie, /HttpOnly/);
  const response = await fetch(`${baseUrl}/api/session`, { headers: { cookie: sessionCookie } });
  assert.deepEqual(await response.json(), { connected: true, user: { slug: 'demo-user', nickname: 'Demo' } });
  assert.equal(calls.filter((call) => call.url.endsWith('/oauth/token')).length, 1);
});

test('logout invalidates the signed session', async () => {
  const { sessionCookie } = await connectWithOAuth();
  const logout = await fetch(`${baseUrl}/api/logout`, { method: 'POST', headers: { cookie: sessionCookie } });
  assert.equal(logout.status, 200);
  const response = await fetch(`${baseUrl}/api/session`, { headers: { cookie: sessionCookie } });
  assert.deepEqual(await response.json(), { connected: false });
});

test('MCP requires its bearer key and rejects GraphQL mutations without calling Sorare', async () => {
  const { sessionCookie } = await connectWithOAuth();
  const unauthorized = await fetch(`${baseUrl}/mcp`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.equal(unauthorized.status, 401);

  const before = calls.length;
  const response = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.SORARE_AGENT_KEY}`, 'content-type': 'application/json', cookie: sessionCookie },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'sorare_graphql_read', arguments: { query: 'mutation { doSomething }' } } }),
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.result.isError, true);
  assert.match(body.result.content[0].text, /Solo se aceptan consultas GraphQL de lectura/);
  assert.equal(calls.length, before);
});

test('MCP tool list exposes only the three read-only tools', async () => {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.SORARE_AGENT_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' }),
  });
  const body = await response.json();
  assert.deepEqual(body.result.tools.map((tool) => tool.name), ['sorare_connection_status', 'sorare_profile', 'sorare_graphql_read']);
  assert.ok(body.result.tools.every((tool) => tool.annotations.readOnlyHint));
});

test('MCP runs a read query with its variables and returns mocked data', async () => {
  await connectWithOAuth();
  const query = 'query Demo($slug: String!) { user(slug: $slug) { slug } }';
  const variables = { slug: 'demo-user' };
  const response = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.SORARE_AGENT_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'sorare_graphql_read', arguments: { query, variables } } }),
  });
  const body = await response.json();
  assert.deepEqual(body.result.structuredContent, { demo: true });
  const graphqlCall = calls.findLast((call) => call.url.endsWith('/graphql'));
  assert.deepEqual(JSON.parse(graphqlCall.options.body), { query, variables });
});
