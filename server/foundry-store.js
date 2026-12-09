import { getDb } from './db.js';

const CDP_URL = process.env.RADAR_CDP_URL || 'http://127.0.0.1:9333';
const STORE_URL = 'https://www.foundryvtt.store/';
const LOGIN_URL = 'https://foundryvtt.com/auth/login/?next=/_oauth/authorize/%3Fclient_id%3DH7ndnLPBKgueq7F2OPkAGlJ5qW5Pi4S1MtlFwTbJ%26scope%3Dlicenses%253Aread%2520content%253Aread%2520content%253Awrite%2520subscriptions%253Aread%2520usage%253Aread%2520badges%253Aread%2520providers%253Aread%2520openid%2520profile%2520email%26response_type%3Dcode%26redirect_uri%3Dhttps%253A%252F%252Fwww.foundryvtt.store%252Fapi%252Fauth%252Fcallback%252Ffvtt%26state%3DkLFy2640yk070_0Xs4TQVugrgJ8TjDieiwBDBnwiVu4%26approval_prompt%3Dauto%26code_challenge%3D2w9BgYSsG1v88JRK5yy1X0GsDPV7ApTRlNL7ZaMDa28%26code_challenge_method%3DS256';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sanitizeResponses(responses) {
  return (Array.isArray(responses) ? responses : []).filter((response) => !String(response.url || '').includes('/api/auth/session'));
}

function stored() {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'foundryStore'").get();
  if (!row) return null;
  try {
    const data = JSON.parse(row.value);
    if (data?.responses) data.responses = sanitizeResponses(data.responses);
    return data;
  } catch { return null; }
}

function save(value) {
  getDb().prepare("INSERT INTO settings (key, value) VALUES ('foundryStore', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(JSON.stringify(value));
}

export function status() {
  const data = stored();
  const responses = Array.isArray(data?.responses) ? data.responses : [];
  const errorCount = responses.filter((response) => response.error || Number(response.status) === 0 || Number(response.status) >= 400).length;
  if (!data?.connected) return { connected: false, loginUrl: LOGIN_URL, capturedAt: data?.capturedAt || null, account: null, responseCount: 0, errorCount: 0 };
  return {
    connected: true,
    loginUrl: LOGIN_URL,
    capturedAt: data.capturedAt,
    account: data.account || null,
    responseCount: responses.length,
    errorCount,
  };
}

export async function openLogin() {
  const response = await fetch(`${CDP_URL}/json/new?${encodeURIComponent(LOGIN_URL)}`, { method: 'PUT', signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`Could not open the Foundry login tab: HTTP ${response.status}`);
  await wait(500);
  return { opened: true };
}

export function data() {
  const current = stored();
  if (!current?.connected) return { connected: false, responses: [] };
  return { connected: true, capturedAt: current.capturedAt, account: current.account || null, responses: current.responses };
}

export function disconnect() {
  save({ connected: false, capturedAt: null, account: null, responses: [] });
  return status();
}

async function storeTarget() {
  let list;
  try {
    const response = await fetch(`${CDP_URL}/json/list`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`CDP returned HTTP ${response.status}`);
    list = await response.json();
  } catch (error) {
    throw new Error(`Chrome debugging endpoint is unavailable: ${error.message}`);
  }
  const candidates = list.filter((target) => target.type === 'page' && target.url.includes('foundryvtt.store'));
  for (const target of candidates) {
    if (await signedInTarget(target)) return target;
  }
  if (candidates.length) {
    const client = cdpClient(candidates[0]);
    await client.ready;
    try { await client.call('Page.navigate', { url: STORE_URL }); } finally { client.ws.close(); }
    await wait(2000);
    const refreshed = await fetch(`${CDP_URL}/json/list`).then((response) => response.json());
    const target = refreshed.find((item) => item.type === 'page' && item.url.includes('foundryvtt.store'));
    if (target && await signedInTarget(target)) return target;
    if (target) return target;
  }
  const created = await fetch(`${CDP_URL}/json/new?${encodeURIComponent(STORE_URL)}`, { method: 'PUT', signal: AbortSignal.timeout(5000) });
  if (!created.ok) throw new Error(`Could not open the Foundry Store tab: HTTP ${created.status}`);
  await wait(2000);
  return created.json();
}

async function signedInTarget(target) {
  try {
    const client = cdpClient(target);
    await client.ready;
    try {
      const result = await client.call('Runtime.evaluate', {
        expression: "fetch('/api/auth/session', { cache: 'no-store' }).then((r) => r.json())",
        awaitPromise: true,
        returnByValue: true,
      });
      const session = result.result?.value || {};
      return Boolean(session.user?.id || session.user?.sub);
    } finally { client.ws.close(); }
  } catch { return false; }
}

function cdpClient(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let nextId = 0;
  const pending = new Map();
  const responses = [];
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
      return;
    }
    if (message.method === 'Network.responseReceived') {
      const response = message.params.response;
      if (response.url.includes('foundryvtt.store/api/') || response.url.includes('/api/users/')) {
        responses.push({ requestId: message.params.requestId, url: response.url, status: response.status });
      }
    }
  });
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  return { ws, ready, call, responses };
}

const captureScript = `(async () => {
  const session = await fetch('/api/auth/session', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}));
  const user = session && session.user;
  const id = user && (user.id || user.fvttId || user.sub);
  if (!id) return { connected: false };
  const urls = ['/api/users/' + encodeURIComponent(id), '/api/fvtt/users/' + encodeURIComponent(id) + '/fvtt-record'];
  const responses = await Promise.all(urls.map(async (url) => {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      const body = await response.json().catch(() => null);
      return { url, status: response.status, body };
    } catch (error) {
      return { url, status: 0, error: String(error) };
    }
  }));
  return {
    connected: true,
    account: { id: String(id), name: user.name || user.email || '' },
    user: user,
    responses: responses
  };
})()`;

export async function capture() {
  const target = await storeTarget();
  const client = cdpClient(target);
  await client.ready;
  try {
    await client.call('Network.enable');
    await client.call('Page.enable');
    await client.call('Network.setCacheDisabled', { cacheDisabled: true });
    await client.call('Page.reload', { ignoreCache: true });
    await wait(2500);
    const evaluation = await client.call('Runtime.evaluate', { expression: captureScript, awaitPromise: true, returnByValue: true });
    if (evaluation.exceptionDetails) throw new Error(evaluation.exceptionDetails.text || 'Store session probe failed');
    const result = evaluation.result.value || {};
    if (!result.connected) throw new Error('Foundry Store is not signed in. Open the login page, sign in, then capture again.');
    const network = [];
    for (const response of client.responses.slice(0, 40)) {
      try {
        const body = await client.call('Network.getResponseBody', { requestId: response.requestId });
        network.push({ ...response, body: body.base64Encoded ? null : safeJson(body.body) });
      } catch { /* response body already gone */ }
    }
    const data = {
      connected: true,
      capturedAt: new Date().toISOString(),
      account: result.account,
      sessionUser: result.user || null,
      responses: sanitizeResponses([...(result.responses || []), ...network]),
    };
    save(data);
    return status();
  } finally {
    client.ws.close();
  }
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return String(text).slice(0, 20000); }
}
