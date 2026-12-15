import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const cookieName = 'sorare_session';

async function loadEnv() {
  try {
    const raw = await readFile(join(root, '.env'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
      }
    }
  } catch { /* .env is optional; environment variables take precedence. */ }
}

function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((part) => {
    const index = part.indexOf('=');
    return index < 0 ? ['', ''] : [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }).filter(([key]) => key));
}

function send(res, status, body, type = 'application/json; charset=utf-8', headers = {}) {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...headers });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

async function sorareGraphql(query, accessToken, variables = {}, fetchImpl = fetch, jwtAud = '') {
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` };
  if (jwtAud) headers['JWT-AUD'] = jwtAud;
  const response = await fetchImpl('https://api.sorare.com/graphql', {
    method: 'POST',
    headers,
    body: JSON.stringify({ query, variables }),
  });
  const result = await response.json();
  if (!response.ok || result.errors?.length) throw new Error(result.errors?.[0]?.message || `Sorare respondió ${response.status}`);
  return result.data;
}

function hasSorareAgentAuth(req, env) {
  const expected = env.SORARE_AGENT_KEY || '';
  const supplied = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!expected || supplied.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

async function getActiveSorareSession({ sessions, getActiveId, setActiveId, env, fetchImpl }) {
  let activeSorareSessionId = getActiveId();
  if (!activeSorareSessionId) return null;
  const session = sessions.get(activeSorareSessionId);
  if (!session) { setActiveId(null); return null; }
  if (session.expiresAt > Date.now()) return session;
  if (!session.refreshToken || !env.SORARE_CLIENT_ID || !env.SORARE_CLIENT_SECRET) {
    sessions.delete(activeSorareSessionId);
    setActiveId(null);
    return null;
  }
  const form = new URLSearchParams({ client_id: env.SORARE_CLIENT_ID, client_secret: env.SORARE_CLIENT_SECRET, refresh_token: session.refreshToken, grant_type: 'refresh_token' });
  const response = await fetchImpl('https://api.sorare.com/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form });
  const token = await response.json();
  if (!response.ok || !token.access_token) {
    sessions.delete(activeSorareSessionId);
    setActiveId(null);
    return null;
  }
  session.accessToken = token.access_token;
  session.refreshToken = token.refresh_token || session.refreshToken;
  session.expiresAt = Date.now() + (token.expires_in || 7200) * 1000;
  return session;
}

export const sorareTools = [
  { name: 'sorare_connection_status', description: 'Check whether the Sorare account is connected. Does not expose credentials.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'sorare_profile', description: 'Read the connected Sorare profile.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: 'sorare_graphql_read', description: 'Run a read-only GraphQL query against Sorare for the connected account. Mutations and subscriptions are rejected.', inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'A GraphQL query beginning with query or {' }, variables: { type: 'object', description: 'Optional GraphQL variables' } }, required: ['query'], additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
];

async function readJsonBody(req, maxBytes = 64 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function handleMcp(req, res, dependencies) {
  const { env, fetchImpl } = dependencies;
  if (!hasSorareAgentAuth(req, env)) return send(res, 401, { error: 'Unauthorized' });
  if (req.method !== 'POST') return send(res, 405, { error: 'MCP supports POST requests only.' }, 'application/json; charset=utf-8', { Allow: 'POST' });
  let message;
  try { message = await readJsonBody(req); }
  catch { return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON-RPC request.' } }); }
  const { id = null, method, params = {} } = message || {};
  const rpc = (result) => send(res, 200, { jsonrpc: '2.0', id, result }, 'application/json; charset=utf-8', { 'Mcp-Protocol-Version': '2025-03-26' });
  const rpcError = (code, messageText) => send(res, 200, { jsonrpc: '2.0', id, error: { code, message: messageText } }, 'application/json; charset=utf-8', { 'Mcp-Protocol-Version': '2025-03-26' });

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return send(res, 202, '', 'text/plain; charset=utf-8');
  if (method === 'initialize') return rpc({ protocolVersion: params.protocolVersion || '2025-03-26', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'sorare-scout', version: '0.1.0' } });
  if (method === 'ping') return rpc({});
  if (method === 'tools/list') return rpc({ tools: sorareTools });
  if (method !== 'tools/call') return rpcError(-32601, 'Method not found.');

  const { name, arguments: args = {} } = params;
  try {
    if (name === 'sorare_connection_status') {
      const session = await getActiveSorareSession(dependencies);
      return rpc({ content: [{ type: 'text', text: JSON.stringify({ connected: Boolean(session) }) }], structuredContent: { connected: Boolean(session) } });
    }
    const session = await getActiveSorareSession(dependencies);
    if (!session) return rpc({ isError: true, content: [{ type: 'text', text: 'Sorare no está conectado. Abre el dashboard local y conecta la cuenta.' }] });
    if (name === 'sorare_profile') {
      const data = await sorareGraphql('query SorareScoutProfile { currentUser { slug nickname } }', session.accessToken, {}, fetchImpl, session.jwtAud);
      return rpc({ content: [{ type: 'text', text: JSON.stringify(data.currentUser) }], structuredContent: data.currentUser });
    }
    if (name === 'sorare_graphql_read') {
      const query = String(args.query || '').trim();
      if (!query || query.length > 10_000 || !/^(?:query\b|\{)/i.test(query) || /\b(?:mutation|subscription)\b/i.test(query)) {
        return rpc({ isError: true, content: [{ type: 'text', text: 'Solo se aceptan consultas GraphQL de lectura de hasta 10 000 caracteres.' }] });
      }
      const variables = args.variables && typeof args.variables === 'object' && !Array.isArray(args.variables) ? args.variables : {};
      const data = await sorareGraphql(query, session.accessToken, variables, fetchImpl, session.jwtAud);
      return rpc({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
    }
    return rpcError(-32602, `Unknown Sorare tool: ${String(name)}`);
  } catch (error) {
    return rpc({ isError: true, content: [{ type: 'text', text: `Sorare query failed: ${error.message}` }] });
  }
}

export function createApp({ env = process.env, fetchImpl = fetch, staticRoot = join(root, 'public'), sessionSecret = randomBytes(32) } = {}) {
const sessions = new Map();
const pendingStates = new Map();
let activeSorareSessionId = null;
const port = Number(env.PORT || 3000);
const sign = (value) => createHmac('sha256', env.APP_SESSION_SECRET || sessionSecret).update(value).digest('hex');
const sessionCookie = (sid, maxAge = 60 * 60 * 24 * 7) => {
  const value = `${sid}.${sign(sid)}`;
  const secure = env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${cookieName}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
};
const getSession = (req) => {
  const value = parseCookies(req)[cookieName] || '';
  const [sid, signature] = value.split('.');
  if (!sid || !signature) return null;
  const expected = sign(sid);
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  return sessions.has(sid) ? { sid, data: sessions.get(sid) } : null;
};
const dependencies = { sessions, getActiveId: () => activeSorareSessionId, setActiveId: (sid) => { activeSorareSessionId = sid; }, env, fetchImpl };
const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  try {
    if (req.method === 'GET' && url.pathname === '/auth/sorare') {
      if (!env.SORARE_CLIENT_ID || !env.SORARE_CLIENT_SECRET) return send(res, 503, { error: 'Configura SORARE_CLIENT_ID y SORARE_CLIENT_SECRET en .env.' });
      const state = randomBytes(24).toString('hex');
      pendingStates.set(state, Date.now());
      for (const [key, created] of pendingStates) if (Date.now() - created > 10 * 60_000) pendingStates.delete(key);
      const target = new URL('https://sorare.com/oauth/authorize');
      target.search = new URLSearchParams({ client_id: env.SORARE_CLIENT_ID, redirect_uri: env.SORARE_REDIRECT_URI || `http://localhost:${port}/auth/sorare/callback`, response_type: 'code', scope: '', state }).toString();
      const secure = env.NODE_ENV === 'production' ? '; Secure' : '';
      return send(res, 302, '', 'text/plain', { Location: target.toString(), 'Set-Cookie': `sorare_oauth_state=${state}; Path=/auth/sorare/callback; HttpOnly; SameSite=Lax; Max-Age=600${secure}` });
    }

    if (req.method === 'GET' && url.pathname === '/auth/sorare/callback') {
      const state = url.searchParams.get('state') || '';
      const cookies = parseCookies(req);
      if (!state || cookies.sorare_oauth_state !== state || !pendingStates.has(state)) return send(res, 400, 'La autorización caducó o no es válida. Vuelve a conectar Sorare.', 'text/plain; charset=utf-8');
      pendingStates.delete(state);
      if (url.searchParams.has('error')) return send(res, 400, 'Sorare canceló la autorización. Puedes cerrar esta pestaña.', 'text/plain; charset=utf-8');
      const form = new URLSearchParams({ client_id: env.SORARE_CLIENT_ID, client_secret: env.SORARE_CLIENT_SECRET, code: url.searchParams.get('code') || '', grant_type: 'authorization_code', redirect_uri: env.SORARE_REDIRECT_URI || `http://localhost:${port}/auth/sorare/callback` });
      const tokenResponse = await fetchImpl('https://api.sorare.com/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form });
      const token = await tokenResponse.json();
      if (!tokenResponse.ok || !token.access_token) return send(res, 502, 'No se pudo completar la conexión con Sorare.', 'text/plain; charset=utf-8');
      const sid = randomBytes(32).toString('hex');
      sessions.set(sid, { accessToken: token.access_token, refreshToken: token.refresh_token, expiresAt: Date.now() + (token.expires_in || 7200) * 1000 });
      activeSorareSessionId = sid;
      return send(res, 302, '', 'text/plain', { Location: '/', 'Set-Cookie': [sessionCookie(sid), 'sorare_oauth_state=; Path=/auth/sorare/callback; HttpOnly; SameSite=Lax; Max-Age=0'] });
    }

    if (url.pathname === '/mcp') return await handleMcp(req, res, dependencies);

    if (req.method === 'GET' && url.pathname === '/api/sorare/salt') {
      const email = url.searchParams.get('email') || '';
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { error: 'Introduce un correo válido.' });
      const saltResponse = await fetchImpl(`https://api.sorare.com/api/v1/users/${encodeURIComponent(email)}`);
      const saltData = await saltResponse.json();
      if (!saltResponse.ok || typeof saltData.salt !== 'string' || !/^\$2[aby]\$\d\d\$/.test(saltData.salt)) return send(res, 502, { error: 'Sorare no devolvió una sal válida para esta cuenta.' });
      return send(res, 200, { salt: saltData.salt }, 'application/json; charset=utf-8', { 'Cache-Control': 'no-store' });
    }

    if (req.method === 'POST' && url.pathname === '/api/sorare/login') {
      const expectedOrigin = `http://${req.headers.host || 'localhost'}`;
      if (req.headers.origin !== expectedOrigin) return send(res, 403, { error: 'Origen de inicio de sesión no válido.' });
      let payload;
      try { payload = await readJsonBody(req, 16 * 1024); }
      catch { return send(res, 400, { error: 'Solicitud de inicio de sesión no válida.' }); }
      const email = String(payload.email || '');
      const passwordHash = String(payload.passwordHash || '');
      const isOtp = Boolean(payload.otpSessionChallenge && payload.otpAttempt);
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (!isOtp && !/^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/.test(passwordHash))) {
        return send(res, 400, { error: 'Datos de inicio de sesión no válidos.' });
      }
      const aud = 'sorare-scout-local';
      const input = isOtp
        ? { otpSessionChallenge: String(payload.otpSessionChallenge).slice(0, 256), otpAttempt: String(payload.otpAttempt).slice(0, 32) }
        : { email, password: passwordHash };
      const query = `mutation SignInMutation($input: signInInput!) { signIn(input: $input) { currentUser { slug } jwtToken(aud: "${aud}") { token expiredAt } otpSessionChallenge errors { message } } }`;
      const response = await fetchImpl('https://api.sorare.com/graphql', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operationName: 'SignInMutation', query, variables: { input } }),
      });
      const result = await response.json();
      if (!response.ok || result.errors?.length) return send(res, 502, { error: result.errors?.[0]?.message || 'Sorare no pudo completar el inicio de sesión.' });
      const signIn = result.data?.signIn;
      if (signIn?.otpSessionChallenge) return send(res, 200, { otpRequired: true, challenge: signIn.otpSessionChallenge });
      if (signIn?.errors?.length || !signIn?.currentUser || !signIn?.jwtToken?.token) {
        return send(res, 401, { error: signIn?.errors?.map((item) => item.message).filter(Boolean).join(' ') || 'Sorare no ha aceptado el inicio de sesión.' });
      }
      const sid = randomBytes(32).toString('hex');
      const expiresAt = Date.parse(signIn.jwtToken.expiredAt) || Date.now() + 30 * 24 * 60 * 60 * 1000;
      sessions.set(sid, { accessToken: signIn.jwtToken.token, jwtAud: aud, expiresAt });
      activeSorareSessionId = sid;
      return send(res, 200, { connected: true, user: signIn.currentUser }, 'application/json; charset=utf-8', { 'Set-Cookie': sessionCookie(sid), 'Cache-Control': 'no-store' });
    }

    if (req.method === 'GET' && url.pathname === '/api/session') {
      const session = getSession(req);
      if (!session) return send(res, 200, { connected: false });
      if (session.data.expiresAt < Date.now()) {
        if (session.data.jwtAud || !session.data.refreshToken) { sessions.delete(session.sid); return send(res, 200, { connected: false, expired: true }); }
        const form = new URLSearchParams({ client_id: env.SORARE_CLIENT_ID, client_secret: env.SORARE_CLIENT_SECRET, refresh_token: session.data.refreshToken, grant_type: 'refresh_token' });
        const refreshResponse = await fetchImpl('https://api.sorare.com/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form });
        const refreshed = await refreshResponse.json();
        if (!refreshResponse.ok || !refreshed.access_token) { sessions.delete(session.sid); return send(res, 200, { connected: false, expired: true }); }
        session.data.accessToken = refreshed.access_token;
        session.data.refreshToken = refreshed.refresh_token || session.data.refreshToken;
        session.data.expiresAt = Date.now() + (refreshed.expires_in || 7200) * 1000;
      }
      const data = await sorareGraphql('query DashboardMe { currentUser { slug nickname } }', session.data.accessToken, {}, fetchImpl, session.data.jwtAud);
      return send(res, 200, { connected: true, user: data.currentUser });
    }

    if (req.method === 'POST' && url.pathname === '/api/logout') {
      const session = getSession(req);
      if (session) {
        sessions.delete(session.sid);
        if (activeSorareSessionId === session.sid) activeSorareSessionId = null;
      }
      return send(res, 200, { connected: false }, 'application/json; charset=utf-8', { 'Set-Cookie': `${cookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` });
    }

    if (req.method !== 'GET') return send(res, 405, { error: 'Método no permitido.' });
    const safePath = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\]|\.\.(?:[/\\]|$))+/, '');
    const file = safePath && extname(safePath) ? safePath : 'index.html';
    const body = await readFile(join(staticRoot, file));
    const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
    return send(res, 200, body, types[extname(file)] || 'application/octet-stream');
  } catch (error) {
    console.error('Request failed:', error.message);
    return send(res, 500, { error: 'Error interno. Revisa los logs del servidor.' });
  }
});
server.mcpHandler = (req, res) => handleMcp(req, res, dependencies);
return server;
}

async function start() {
  await loadEnv();
  const port = Number(process.env.PORT || 3000);
  const server = createApp();
  server.listen(port, '127.0.0.1', () => console.log(`Dashboard Sorare disponible en http://localhost:${port}`));
if (process.env.SORARE_MCP_TLS_PFX && process.env.SORARE_MCP_TLS_PASSPHRASE) {
  const pfxPath = process.env.SORARE_MCP_TLS_PFX;
  const pfx = await readFile(pfxPath);
  const tlsServer = createHttpsServer({ pfx, passphrase: process.env.SORARE_MCP_TLS_PASSPHRASE }, async (req, res) => {
    const url = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/mcp') return send(res, 404, { error: 'Not found.' });
    try { await server.mcpHandler(req, res); }
    catch { send(res, 500, { error: 'MCP request failed.' }); }
  });
  const tlsPort = Number(process.env.SORARE_MCP_TLS_PORT || 3443);
  tlsServer.listen(tlsPort, '0.0.0.0', () => console.log(`Sorare MCP disponible por HTTPS en el puerto ${tlsPort}`));
}
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await start();
