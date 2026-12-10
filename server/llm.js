import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, getDetail, getModuleSystems, getPackage, getUnclassifiedPatreonPosts, savePatreonPostClassification } from './db.js';
import { capabilityFromCatalog } from './parse.js';
import { getPreviewFor } from './preview.js';

let envCache = null;
function envValue(name) {
  if (process.env[name]) return process.env[name];
  if (!envCache) {
    const home = process.env.HERMES_HOME || path.join(process.env.LOCALAPPDATA || 'C:/Users/theap/AppData/Local', 'hermes');
    const file = path.join(home, '.env');
    envCache = {};
    if (fs.existsSync(file)) {
      for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
        const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
        if (!match) continue;
        const value = match[2].trim().replace(/^['"]|['"]$/g, '');
        if (value && !value.startsWith('#')) envCache[match[1]] = value;
      }
    }
  }
  return envCache[name] || '';
}

export const PROVIDER_PRESETS = [
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', authMode: 'api_key', wireApi: 'chat', tokenSource: 'manual', keyRequired: true },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', authMode: 'api_key', wireApi: 'chat', tokenSource: 'manual', keyRequired: true },
  { id: 'codex-oauth', label: 'Codex (OAuth)', baseUrl: 'https://chatgpt.com/backend-api/codex', model: 'gpt-5.6-luna', authMode: 'oauth', wireApi: 'codex-responses', tokenSource: 'pi-codex', oauthFlow: 'codex-device', keyRequired: false },
  { id: 'claude-oauth', label: 'Claude (OAuth)', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5', authMode: 'oauth', wireApi: 'anthropic-messages', tokenSource: 'claude-file', oauthFlow: 'claude-pkce', keyRequired: false },
  { id: 'grok-oauth', label: 'Grok (OAuth)', baseUrl: 'https://api.x.ai/v1', model: 'grok-4.6', authMode: 'oauth', wireApi: 'chat', tokenSource: 'hermes-xai', oauthFlow: 'xai-device', keyRequired: false },
  { id: 'opencode-go', label: 'OpenCode Go', baseUrl: envValue('OPENCODE_GO_BASE_URL') || 'https://opencode.ai/zen/go/v1', model: 'deepseek-v4.1-flash', authMode: 'env', wireApi: 'chat', tokenSource: 'env', keyRequired: false, session: true },
  { id: 'opencodezen', label: 'OpenCode Zen', baseUrl: envValue('OPENCODE_ZEN_BASE_URL') || 'https://opencode.ai/zen/v1', model: 'deepseek-v4.1-flash-free', authMode: 'env', wireApi: 'chat', tokenSource: 'env', keyRequired: false },
  { id: 'ollama', label: 'Ollama (local)', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3.2', authMode: 'none', wireApi: 'chat', tokenSource: 'none', keyRequired: false },
  { id: 'custom', label: 'OpenAI-compatible', baseUrl: '', model: '', authMode: 'api_key', wireApi: 'chat', tokenSource: 'manual', keyRequired: false },
];

function readJson(file) {
  try { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null; }
  catch { return null; }
}

function tokenFromSource(provider) {
  const source = provider.token_source || 'manual';
  if (source === 'manual') return provider.api_key || '';
  if (source === 'none') return '';
  if (source === 'env') {
    return provider.preset === 'opencode-go'
      ? envValue('OPENCODE_GO_API_KEY')
      : envValue('OPENCODE_ZEN_API_KEY') || envValue('OPENCODE_GO_API_KEY');
  }
  if (source === 'pi-codex') {
    return readJson(path.join(process.env.HOME || process.env.USERPROFILE || 'C:/Users/theap', '.pi/agent/auth.json'))?.['openai-codex']?.access || '';
  }
  if (source === 'hermes-xai') {
    const home = process.env.HERMES_HOME || path.join(process.env.LOCALAPPDATA || 'C:/Users/theap/AppData/Local', 'hermes');
    const auth = readJson(path.join(home, 'auth.json')) || {};
    return auth.providers?.['xai-oauth']?.tokens?.access_token
      || auth.credential_pool?.['xai-oauth']?.[0]?.access_token
      || '';
  }
  if (source === 'claude-file') {
    const claude = readJson(path.join(process.env.HOME || process.env.USERPROFILE || 'C:/Users/theap', '.claude/.credentials.json'));
    return claude?.claudeAiOauth?.accessToken || provider.api_key || '';
  }
  return '';
}

function accountIdFromToken(token) {
  try {
    const payload = token.split('.')[1];
    const claim = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))['https://api.openai.com/auth'];
    return claim?.chatgpt_account_id || '';
  } catch { return ''; }
}

const redact = (provider) => ({
  id: provider.id,
  name: provider.name,
  preset: provider.preset,
  baseUrl: provider.base_url ?? provider.baseUrl,
  model: provider.model,
  authMode: provider.auth_mode || 'api_key',
  wireApi: provider.wire_api || 'chat',
  tokenSource: provider.token_source || 'manual',
  sessionId: provider.session_id || '',
  hasKey: Boolean(provider.api_key ?? provider.apiKey) || ['env', 'none'].includes(provider.auth_mode) || ['pi-codex', 'hermes-xai', 'claude-file'].includes(provider.token_source),
  connected: Boolean(provider.api_key ?? provider.apiKey) || ['env', 'none'].includes(provider.auth_mode) || Boolean(tokenFromSource(provider)),
  enabled: Boolean(provider.enabled),
  isDefault: Boolean(provider.is_default ?? provider.isDefault),
  createdAt: provider.created_at,
});

function normalizeUrl(baseUrl) {
  return String(baseUrl || '').trim().replace(/\/+$/, '');
}

function validateInput(input) {
  const preset = String(input.preset || 'custom');
  const baseUrl = normalizeUrl(input.baseUrl);
  const model = String(input.model || '').trim();
  const name = String(input.name || '').trim() || preset;
  const presetInfo = PROVIDER_PRESETS.find((item) => item.id === preset) || {};
  const authMode = String(input.authMode || presetInfo.authMode || 'api_key');
  const wireApi = String(input.wireApi || presetInfo.wireApi || 'chat');
  const tokenSource = String(input.tokenSource || presetInfo.tokenSource || 'manual');
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) throw new Error('Base URL must be an http or https endpoint');
  if (!model) throw new Error('Model is required');
  if (!name) throw new Error('Name is required');
  if (!['api_key', 'oauth', 'env', 'none'].includes(authMode)) throw new Error('Unknown auth mode');
  if (!['chat', 'anthropic-messages', 'codex-responses'].includes(wireApi)) throw new Error('Unknown wire API');
  if (!['manual', 'env', 'none', 'pi-codex', 'hermes-xai', 'claude-file'].includes(tokenSource)) throw new Error('Unknown token source');
  return { preset, baseUrl, model, name, authMode, wireApi, tokenSource };
}

export function listProviders() {
  return getDb().prepare('SELECT * FROM llm_providers ORDER BY is_default DESC, id DESC').all().map(redact);
}

export function saveProvider(input, id = null) {
  const fields = validateInput(input);
  const db = getDb();
  const existing = id ? db.prepare('SELECT * FROM llm_providers WHERE id = ?').get(Number(id)) : null;
  if (id && !existing) throw new Error('Provider not found');
  const apiKey = ['env', 'none'].includes(fields.authMode)
    ? ''
    : input.apiKey === undefined || input.apiKey === null
      ? (existing?.api_key || '')
      : String(input.apiKey).trim();
  const sessionId = fields.preset === 'opencode-go'
    ? (existing?.session_id || input.sessionId || crypto.randomUUID())
    : '';
  const enabled = input.enabled === undefined ? true : Boolean(input.enabled);
  const isDefault = Boolean(input.isDefault) || !db.prepare('SELECT id FROM llm_providers WHERE is_default = 1').get();
  if (isDefault) db.prepare('UPDATE llm_providers SET is_default = 0').run();
  if (existing) {
    db.prepare(`UPDATE llm_providers SET name = ?, preset = ?, base_url = ?, api_key = ?, model = ?, auth_mode = ?, session_id = ?, wire_api = ?, token_source = ?, enabled = ?, is_default = ? WHERE id = ?`)
      .run(fields.name, fields.preset, fields.baseUrl, apiKey, fields.model, fields.authMode, sessionId, fields.wireApi, fields.tokenSource, Number(enabled), Number(isDefault), existing.id);
    return redact(db.prepare('SELECT * FROM llm_providers WHERE id = ?').get(existing.id));
  }
  const result = db.prepare(`INSERT INTO llm_providers (name, preset, base_url, api_key, model, auth_mode, session_id, wire_api, token_source, enabled, is_default, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(fields.name, fields.preset, fields.baseUrl, apiKey, fields.model, fields.authMode, sessionId, fields.wireApi, fields.tokenSource, Number(enabled), Number(isDefault), new Date().toISOString());
  return redact(db.prepare('SELECT * FROM llm_providers WHERE id = ?').get(Number(result.lastInsertRowid)));
}

export function deleteProvider(id) {
  const db = getDb();
  const removed = db.prepare('DELETE FROM llm_providers WHERE id = ?').run(Number(id));
  if (!removed.changes) throw new Error('Provider not found');
  if (!db.prepare('SELECT id FROM llm_providers WHERE is_default = 1').get()) {
    const next = db.prepare('SELECT id FROM llm_providers ORDER BY id DESC LIMIT 1').get();
    if (next) db.prepare('UPDATE llm_providers SET is_default = 1 WHERE id = ?').run(next.id);
  }
  return { ok: true };
}

const OPENAI_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const XAI_CLIENT_ID = 'b1a00492-073a-47ea-816f-4c329264a828';
const ANTHROPIC_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';

function providerById(id) {
  const provider = getDb().prepare('SELECT * FROM llm_providers WHERE id = ?').get(Number(id));
  if (!provider) throw new Error('Provider not found');
  return provider;
}

async function jsonPost(url, body, extra = {}) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0', ...extra },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
}

async function formPost(url, fields) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0' },
    body: new URLSearchParams(fields).toString(),
    signal: AbortSignal.timeout(30000),
  });
}

function saveOAuthState(providerId, state) {
  getDb().prepare('UPDATE llm_providers SET oauth_state = ? WHERE id = ?').run(JSON.stringify(state), providerId);
}

function storeToken(providerId, token, refresh, expiresIn) {
  getDb().prepare(`UPDATE llm_providers SET api_key = ?, refresh_token = ?, expires_at = ?, oauth_state = '', enabled = 1 WHERE id = ?`)
    .run(String(token || ''), String(refresh || ''), expiresIn ? new Date(Date.now() + Number(expiresIn) * 1000).toISOString() : null, providerId);
  return { status: 'connected', provider: redact(providerById(providerId)) };
}

export async function startOAuth(id) {
  const provider = providerById(id);
  if (provider.preset === 'codex-oauth') {
    const response = await jsonPost('https://auth.openai.com/api/accounts/deviceauth/usercode', { client_id: OPENAI_CLIENT_ID });
    if (!response.ok) throw new Error(`Codex login start failed with HTTP ${response.status}`);
    const data = await response.json();
    const userCode = data.user_code || data.usercode;
    const expiresIn = data.expires_at ? Math.max(1, Math.round((Date.parse(data.expires_at) - Date.now()) / 1000)) : Number(data.expires_in || data.interval || 600);
    saveOAuthState(provider.id, { flow: 'codex-device', deviceAuthId: data.device_auth_id, userCode, expiresAt: Date.now() + expiresIn * 1000 });
    return { flow: 'device', code: userCode, verificationUrl: 'https://auth.openai.com/codex/device', expiresIn, interval: Number(data.interval || 5) };
  }
  if (provider.preset === 'grok-oauth') {
    const response = await formPost('https://auth.x.ai/oauth2/device/code', {
      client_id: XAI_CLIENT_ID, scope: 'openid profile email offline_access grok-cli:access api:access',
    });
    if (!response.ok) throw new Error(`Grok login start failed with HTTP ${response.status}`);
    const data = await response.json();
    const expiresIn = Number(data.expires_in || 600);
    saveOAuthState(provider.id, { flow: 'xai-device', deviceCode: data.device_code, expiresAt: Date.now() + expiresIn * 1000, interval: Number(data.interval || 5) });
    return { flow: 'device', code: data.user_code, verificationUrl: data.verification_uri || 'https://accounts.x.ai/oauth2/device', expiresIn, interval: Number(data.interval || 5) };
  }
  if (provider.preset === 'claude-oauth') {
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const url = new URL('https://claude.ai/oauth/authorize');
    Object.entries({
      code: 'true', client_id: ANTHROPIC_CLIENT_ID, response_type: 'code',
      redirect_uri: 'https://console.anthropic.com/oauth/code/callback',
      scope: 'org:create_api_key user:profile user:inference',
      code_challenge: challenge, code_challenge_method: 'S256', state: verifier,
    }).forEach(([key, value]) => url.searchParams.set(key, value));
    saveOAuthState(provider.id, { flow: 'claude-pkce', verifier });
    return { flow: 'pkce', code: verifier, verificationUrl: url.toString(), expiresIn: 600 };
  }
  throw new Error('This provider does not use device login');
}

export async function pollOAuth(id) {
  const provider = providerById(id);
  let state;
  try { state = JSON.parse(provider.oauth_state || '{}'); } catch { state = {}; }
  if (!state.flow) throw new Error('Start device login first');
  if (Date.now() > (state.expiresAt || 0) && state.flow !== 'claude-pkce') throw new Error('Device code expired. Start login again');

  if (state.flow === 'codex-device') {
    const response = await jsonPost('https://auth.openai.com/api/accounts/deviceauth/token', {
      device_auth_id: state.deviceAuthId, user_code: state.userCode,
    });
    if (!response.ok) return { status: 'pending' };
    const grant = await response.json();
    const exchange = await formPost('https://auth.openai.com/oauth/token', {
      grant_type: 'authorization_code', code: grant.authorization_code,
      code_verifier: grant.code_verifier, redirect_uri: 'https://auth.openai.com/deviceauth/callback',
      client_id: OPENAI_CLIENT_ID,
    });
    if (!exchange.ok) throw new Error(`Codex token exchange failed with HTTP ${exchange.status}`);
    const token = await exchange.json();
    return storeToken(provider.id, token.access_token, token.refresh_token, token.expires_in);
  }

  if (state.flow === 'xai-device') {
    const response = await formPost('https://auth.x.ai/oauth2/token', {
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: state.deviceCode, client_id: XAI_CLIENT_ID,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      if (body.error === 'slow_down') return { status: 'pending', interval: Number(state.interval || 5) + 5 };
      if (body.error === 'authorization_pending' || response.status === 403 || response.status === 400) return { status: 'pending' };
      throw new Error(`Grok login failed: ${body.error || `HTTP ${response.status}`}`);
    }
    const token = await response.json();
    return storeToken(provider.id, token.access_token, token.refresh_token, token.expires_in);
  }
  throw new Error('This login uses a pasted code instead of polling');
}

export async function completeOAuth(id, pasted) {
  const provider = providerById(id);
  let state;
  try { state = JSON.parse(provider.oauth_state || '{}'); } catch { state = {}; }
  if (state.flow !== 'claude-pkce') throw new Error('Start Claude login first');
  const [code, returnedState] = String(pasted || '').trim().split('#');
  if (!code || !returnedState || returnedState !== state.verifier) throw new Error('The pasted code does not match this login');
  const response = await jsonPost('https://console.anthropic.com/v1/oauth/token', {
    grant_type: 'authorization_code', code, state: returnedState,
    client_id: ANTHROPIC_CLIENT_ID, redirect_uri: 'https://console.anthropic.com/oauth/code/callback',
    code_verifier: state.verifier,
  });
  if (!response.ok) throw new Error(`Claude token exchange failed with HTTP ${response.status}`);
  const token = await response.json();
  return storeToken(provider.id, token.access_token, token.refresh_token, token.expires_in);
}

function activeProvider(id = null) {
  const db = getDb();
  const provider = id
    ? db.prepare('SELECT * FROM llm_providers WHERE id = ?').get(Number(id))
    : db.prepare('SELECT * FROM llm_providers WHERE enabled = 1 AND is_default = 1 LIMIT 1').get()
      || db.prepare('SELECT * FROM llm_providers WHERE enabled = 1 ORDER BY id DESC LIMIT 1').get();
  if (!provider) throw new Error('Add an LLM provider in AI setup first');
  if (!provider.enabled) throw new Error('This provider is disabled');
  return provider;
}

async function post(provider, path, headers, body) {
  const response = await fetch(`${normalizeUrl(provider.base_url)}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'FoundryRadar/0.1', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Provider returned HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
  }
  return response;
}

async function chatWire(provider, messages, maxTokens, token) {
  const headers = { Authorization: `Bearer ${token}` };
  if (provider.preset === 'opencode-go') headers['x-opencode-session'] = provider.session_id || crypto.randomUUID();
  const response = await post(provider, '/chat/completions', headers, {
    model: provider.model, messages, temperature: 0.2, max_tokens: maxTokens,
  });
  const payload = await response.json();
  const message = payload?.choices?.[0]?.message || {};
  return message.content || message.reasoning || message.reasoning_content || '';
}

async function anthropicWire(provider, messages, maxTokens, token) {
  const system = messages.filter((item) => item.role === 'system').map((item) => item.content).join('\n');
  const user = messages.filter((item) => item.role !== 'system').map((item) => item.content).join('\n');
  const body = { model: provider.model, max_tokens: maxTokens, messages: [{ role: 'user', content: user }] };
  if (system) body.system = system;
  const response = await post(provider, '/v1/messages', {
    Authorization: `Bearer ${token}`,
    'anthropic-version': '2023-06-01',
    'anthropic-beta': 'oauth-2025-04-20',
  }, body);
  const payload = await response.json();
  return (payload.content || []).filter((item) => item.type === 'text').map((item) => item.text).join('\n');
}

async function codexWire(provider, messages, maxTokens, token) {
  const headers = {
    Authorization: `Bearer ${token}`,
    originator: 'codex_cli_rs',
    'OpenAI-Beta': 'responses=experimental',
    'User-Agent': 'Mozilla/5.0',
  };
  const accountId = accountIdFromToken(token);
  if (accountId) headers['chatgpt-account-id'] = accountId;
  const input = messages.map((item) => ({ role: item.role, content: item.content }));
  const response = await post(provider, '/responses', headers, {
    model: provider.model, input, stream: true, store: false, max_output_tokens: maxTokens,
  });
  const text = await response.text();
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    const payload = JSON.parse(trimmed);
    if (typeof payload.output_text === 'string') return payload.output_text;
    return (payload.output || []).flatMap((item) => item.content || []).map((item) => item.text || '').join('');
  }
  let result = '';
  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const raw = line.slice(5).trim();
    if (!raw || raw === '[DONE]') continue;
    try {
      const event = JSON.parse(raw);
      if (event.type === 'response.output_text.delta') result += event.delta || '';
      if (event.type === 'response.completed' && !result) {
        result = (event.response?.output || []).flatMap((item) => item.content || []).map((item) => item.text || '').join('');
      }
    } catch { /* skip a malformed frame */ }
  }
  return result;
}

async function chat(provider, messages, maxTokens) {
  const token = tokenFromSource(provider);
  if (!token) {
    const hint = provider.token_source === 'pi-codex' ? 'No Codex OAuth token found in Pi auth.json'
      : provider.token_source === 'hermes-xai' ? 'No Grok OAuth token found in Hermes auth.json'
        : provider.token_source === 'claude-file' ? 'Set a Claude OAuth bearer token on the provider'
          : provider.auth_mode === 'env' ? `Set ${provider.preset === 'opencode-go' ? 'OPENCODE_GO_API_KEY' : 'OPENCODE_ZEN_API_KEY'} for the local service`
            : 'Set a credential for this provider';
    throw new Error(hint);
  }
  const wire = provider.wire_api || 'chat';
  const content = wire === 'anthropic-messages'
    ? await anthropicWire(provider, messages, maxTokens, token)
    : wire === 'codex-responses'
      ? await codexWire(provider, messages, maxTokens, token)
      : await chatWire(provider, messages, maxTokens, token);
  if (typeof content !== 'string' || !content.trim()) throw new Error('Provider returned no text');
  return content.trim();
}

export async function testProvider(id) {
  const provider = activeProvider(id);
  const text = await chat(provider, [
    { role: 'user', content: 'Reply with the single word OK.' },
  ], 64);
  return { ok: true, provider: redact(provider), reply: text.slice(0, 80) };
}

function evidenceFor(key) {
  const pkg = getPackage(key);
  if (!pkg) throw new Error('Package not found');
  const detail = getDetail(key) || {};
  const capability = detail.capability || (detail.description ? capabilityFromCatalog({ ...detail, labels: pkg.labels }) : null);
  if (capability) { capability.systems ||= []; capability.requires ||= []; }
  const systems = getModuleSystems(key).map((row) => row.system_id);
  const post = getDb().prepare('SELECT title, published_at, url FROM patreon_posts WHERE package_key = ? ORDER BY published_at DESC LIMIT 1').get(key) || null;
  const capabilityFacts = [];
  if (systems.length) capabilityFacts.push(`Declares support for: ${systems.join(', ')}`);
  if (capability?.core?.minimum) capabilityFacts.push(`Foundry ${capability.core.minimum}${capability.core.verified ? `, verified on ${capability.core.verified}` : ''}`);
  if (capability?.requires?.length) capabilityFacts.push(`Requires: ${capability.requires.map((entry) => entry.id || entry.type || 'dependency').join(', ')}`);
  if (capability?.protection && capability.protection !== 'free') capabilityFacts.push(`Access: ${capability.protection}`);
  if (pkg.installed) capabilityFacts.push('Installed in this Foundry catalog');

  return {
    name: pkg.name,
    type: pkg.type,
    author: pkg.author,
    version: pkg.version,
    generation: pkg.generation,
    sourceUrl: pkg.source_url,
    catalogDescription: detail.description || pkg.description || null,
    sourceDescription: null,
    capabilityFacts,
    patreonPost: post ? { title: post.title, publishedAt: post.published_at, url: post.url } : null,
  };
}

const PROMPT_VERSION = 2;
const SUMMARY_TTL_MS = 30 * 24 * 3600000;
const SYSTEM_PROMPT = `You write a concise product brief for a Foundry VTT package in plain language.
Output exactly this shape:
Line 1: one sentence under 180 characters saying what the package does and who it helps.
Lines 2-5: three to five short bullets. Start each bullet with GM:, Player:, Power user:, or Setup:.
Write about what a person can actually do with the package. Favor concrete capabilities for game masters, players and power users. Do not recite version numbers, dependencies, catalog labels or technical detail unless they change what someone can do. Use only the supplied facts. Never invent a feature. Omit anything unknown. No headings, no Markdown bold, no closing paragraph.`;

const SUMMARY_LANGUAGES = {
  original: 'the dominant language of the supplied source facts',
  en: 'English', ar: 'Arabic', bn: 'Bengali', bg: 'Bulgarian', 'zh-CN': 'Simplified Chinese', 'zh-TW': 'Traditional Chinese',
  cs: 'Czech', da: 'Danish', nl: 'Dutch', fi: 'Finnish', fr: 'French', de: 'German', el: 'Greek', he: 'Hebrew',
  hi: 'Hindi', hu: 'Hungarian', id: 'Indonesian', it: 'Italian', ja: 'Japanese', ko: 'Korean', no: 'Norwegian',
  pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', ru: 'Russian', es: 'Spanish', sv: 'Swedish', th: 'Thai',
  tr: 'Turkish', uk: 'Ukrainian', vi: 'Vietnamese',
};

function summaryLanguage(language) {
  return SUMMARY_LANGUAGES[language] || SUMMARY_LANGUAGES.en;
}

function formatSummary(text) {
  const lines = String(text || '').replace(/\*\*/g, '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) throw new Error('Provider returned no usable summary');
  const headline = lines[0].replace(/^[-•]\s*/, '');
  const bullets = lines.slice(1).map((line) => line.replace(/^[-•]\s*/, '')).slice(0, 5);
  return [headline, ...bullets].join('\n');
}

export async function listModels(providerId, force = false) {
  const provider = providerById(providerId);
  const db = getDb();
  const cached = db.prepare('SELECT payload, fetched_at FROM llm_model_cache WHERE provider_id = ?').get(provider.id);
  if (!force && cached && Date.now() - Date.parse(cached.fetched_at) < 24 * 3600000) {
    return { items: JSON.parse(cached.payload), cached: true, fetchedAt: cached.fetched_at };
  }
  const token = tokenFromSource(provider);
  const headers = { 'User-Agent': provider.preset === 'codex-oauth' ? 'Mozilla/5.0' : 'FoundryRadar/0.1' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let url = `${normalizeUrl(provider.base_url)}/models`;
  if (provider.preset === 'codex-oauth') {
    url = 'https://chatgpt.com/backend-api/codex/models?client_version=1.0.0';
    headers.originator = 'codex_cli_rs';
    headers['OpenAI-Beta'] = 'responses=experimental';
    const accountId = accountIdFromToken(token);
    if (accountId) headers['chatgpt-account-id'] = accountId;
  } else if (provider.preset === 'claude-oauth') {
    url = 'https://api.anthropic.com/v1/models?limit=100';
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-beta'] = 'oauth-2025-04-20';
  } else if (provider.preset === 'opencode-go') {
    headers['x-opencode-session'] = provider.session_id || crypto.randomUUID();
  }
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Model list returned HTTP ${response.status}`);
  const payload = await response.json();
  const rows = payload.models || payload.data || [];
  const items = rows.map((row) => {
    const id = typeof row === 'string' ? row : row.id || row.slug || row.name;
    return { id, label: (typeof row === 'string' ? row : row.display_name || row.name || row.id || row.slug) || id };
  }).filter((item) => item.id).slice(0, 200);
  if (!items.length) throw new Error('Provider returned no models');
  const fetchedAt = new Date().toISOString();
  db.prepare(`INSERT INTO llm_model_cache (provider_id, payload, fetched_at) VALUES (?, ?, ?)
    ON CONFLICT(provider_id) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`)
    .run(provider.id, JSON.stringify(items), fetchedAt);
  return { items, cached: false, fetchedAt };
}

export async function summarize(key, options = {}) {
  const pkg = getPackage(key);
  if (!pkg) throw new Error('Package not found');
  const provider = activeProvider(options.providerId);
  const evidence = evidenceFor(key);
  const preview = await getPreviewFor(key).catch(() => null);
  if (preview?.description) evidence.sourceDescription = preview.description;
  const language = String(getSettings().aiLanguage || 'en');
  const sourceHash = crypto.createHash('sha256').update(JSON.stringify({ promptVersion: PROMPT_VERSION, language, evidence })).digest('hex');
  const db = getDb();
  const cached = db.prepare('SELECT * FROM llm_summaries WHERE package_key = ? AND provider_id = ?').get(key, provider.id);
  if (!options.force && cached?.source_hash === sourceHash && cached?.summary
    && Date.now() - Date.parse(cached.generated_at) < SUMMARY_TTL_MS) {
    return { key, summary: cached.summary, provider: redact(provider), cached: true, generatedAt: cached.generated_at };
  }
  const summary = await chat(provider, [
    { role: 'system', content: `${SYSTEM_PROMPT}\nWrite the whole answer in ${summaryLanguage(language)}.` },
    { role: 'user', content: JSON.stringify(evidence) },
  ], 500).then((text) => formatSummary(text).slice(0, 1800));
  const generatedAt = new Date().toISOString();
  db.prepare(`INSERT INTO llm_summaries (package_key, provider_id, model, source_hash, summary, generated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(package_key, provider_id) DO UPDATE SET model = excluded.model, source_hash = excluded.source_hash, summary = excluded.summary, generated_at = excluded.generated_at`)
    .run(key, provider.id, provider.model, sourceHash, summary, generatedAt);
  return { key, summary, provider: redact(provider), cached: false, generatedAt };
}

function isCurrentSummaryFormat(text) {
  const lines = String(text || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length || /^[-•]/.test(lines[0]) || /[*_]/.test(lines[0])) return false;
  return lines.slice(1).every((line) => /^(GM|Player|Power user|Setup):/i.test(line));
}

export function summaryFor(key) {
  const rows = getDb().prepare(`SELECT s.summary, s.generated_at, s.model, p.name AS provider_name
    FROM llm_summaries s JOIN llm_providers p ON p.id = s.provider_id
    WHERE s.package_key = ? ORDER BY s.generated_at DESC`).all(key);
  const row = rows.find((item) => isCurrentSummaryFormat(item.summary));
  return row ? { summary: row.summary, generatedAt: row.generated_at, model: row.model, providerName: row.provider_name } : null;
}

export function aiAvailable() {
  return getDb().prepare('SELECT count(*) AS count FROM llm_providers WHERE enabled = 1').get().count > 0;
}

const REVIEW_PROMPT = `You write a plain-language \"what's new\" note for a Foundry VTT package update.
Use only the supplied release notes, changelog and commit messages. Describe what a game master or player can now do, fix, or set up. Group related points in short paragraphs. Do not list commit hashes, version numbers, file names, pull request numbers, or internal code terms. Do not invent features. If the material has no user-visible changes, reply with exactly NO USER-VISIBLE CHANGES.`;

function cleanReview(text) {
  return String(text || '').replace(/\*\*/g, '').trim().slice(0, 6000);
}

function inconclusiveReview(text) {
  const value = cleanReview(text);
  return !value || /^NO USER-VISIBLE CHANGES$/i.test(value)
    || /not enough information|no usable|no meaningful/i.test(value) || value.length < 30;
}

export async function summarizeReview(reviewKey, evidence, options = {}) {
  const provider = activeProvider(options.providerId);
  const sourceHash = crypto.createHash('sha256').update(JSON.stringify({ REVIEW_PROMPT, evidence })).digest('hex');
  const db = getDb();
  const cached = db.prepare('SELECT source_hash, summary, generated_at FROM llm_reviews WHERE review_key = ?').get(reviewKey);
  if (!options.force && cached?.summary && cached.source_hash === sourceHash
    && Date.now() - Date.parse(cached.generated_at) < SUMMARY_TTL_MS) {
    return { summary: cached.summary, inconclusive: false, cached: true, provider: redact(provider) };
  }
  const text = await chat(provider, [
    { role: 'system', content: REVIEW_PROMPT },
    { role: 'user', content: JSON.stringify(evidence) },
  ], 1200);
  const summary = cleanReview(text);
  const inconclusive = inconclusiveReview(summary);
  if (inconclusive) {
    db.prepare('DELETE FROM llm_reviews WHERE review_key = ?').run(reviewKey);
    return { summary: null, inconclusive: true, cached: false, provider: redact(provider) };
  }
  const generatedAt = new Date().toISOString();
  db.prepare(`INSERT INTO llm_reviews (review_key, provider_id, source_hash, summary, generated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(review_key) DO UPDATE SET provider_id = excluded.provider_id, source_hash = excluded.source_hash,
      summary = excluded.summary, generated_at = excluded.generated_at`)
    .run(reviewKey, provider.id, sourceHash, summary, generatedAt);
  return { summary, inconclusive: false, cached: false, provider: redact(provider) };
}

export function reviewSummaryFor(reviewKey) {
  const row = getDb().prepare(`SELECT r.summary, r.generated_at, r.source_hash, p.name AS provider_name
    FROM llm_reviews r JOIN llm_providers p ON p.id = r.provider_id
    WHERE r.review_key = ?`).get(reviewKey);
  return row || null;
}

const PATREON_CLASSIFY_PROMPT = `Decide whether a Patreon post announces a Foundry VTT system, module, map, token pack, adventure, audio pack, or other RPG content.
Return JSON only with these fields: relevant (true or false), contentType, contentName, version, summary.
Use short plain values. contentType should be a phrase like module, system, map pack, token pack, adventure, audio, or update. contentName should be the product name when stated. version should be the version string when stated. summary should be one plain sentence about the announcement. Set every unknown field to null.
The evidence includes an access field. public and unlocked posts include body text and may be judged from the body and title. locked posts include only the title because the body is protected. For locked posts, still try to discover a product from the title alone when it clearly names a product, product type, or version. Do not invent a product from a vague or personal title. Ignore personal updates, art posts, and posts with no product announcement.`;

function balancedJsonObjects(raw) {
  const objects = [];
  const starts = [];
  let inString = false;
  let escaped = false;
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') starts.push(index);
    else if (char === '}' && starts.length) objects.push(raw.slice(starts.pop(), index + 1));
  }
  return objects;
}

function parseJsonCandidate(candidate) {
  try { return JSON.parse(candidate); }
  catch { /* try a small repair below */ }
  const repaired = candidate.replace(/,\s*([}\]])/g, '$1');
  try { return JSON.parse(repaired); }
  catch { return null; }
}

function jsonObjectsFromReply(text) {
  const raw = String(text || '').replace(/^```json\s*/i, '').replace(/```$/, '').trim();
  return balancedJsonObjects(raw).map(parseJsonCandidate).filter((value) => value && typeof value === 'object');
}

function parsePatreonClassification(text) {
  const values = jsonObjectsFromReply(text);
  const value = values.find((item) => 'relevant' in item) || values[0];
  if (!value) throw new Error('Classification returned no JSON object');
  const textField = (field) => {
    const entry = value[field];
    if (entry === null || entry === undefined || entry === '') return null;
    return String(entry).slice(0, 200);
  };
  return {
    relevant: value.relevant === true,
    contentType: textField('contentType'),
    contentName: textField('contentName'),
    version: textField('version'),
    summary: textField('summary') ? String(value.summary).slice(0, 800) : null,
  };
}

const PRODUCT_DISCOVERY_PROMPT = `Read cached Patreon posts from one creator and discover distinct Foundry VTT or RPG products announced or repeatedly mentioned.
Return JSON only with this shape: {"products":[{"name":"...","type":"...","version":"...","lastMentionedPostId":"...","masterPostId":"...","reason":"..."}]}.
Use only the supplied post ids. lastMentionedPostId must be the newest supplied post that mentions the product. masterPostId must be the supplied post that best explains the product, preferring a clear announcement or authoritative update over a short teaser. If no post clearly describes the product, use the newest mention.
Keep name, type, version, and reason short and plain. type should be module, system, app, map pack, token pack, adventure, audio, or another short product phrase. version must be a version string from the posts, otherwise null. Never invent product names, versions, or links. Return an empty products array when the posts do not identify a product.`;

export function parsePatreonProductReply(text, validPostIds) {
  const values = jsonObjectsFromReply(text);
  const value = values.find((item) => Array.isArray(item.products)) || values[0];
  if (!value) throw new Error('Product discovery returned no JSON object');
  const valid = new Set(validPostIds);
  const products = [];
  const seen = new Set();
  const candidates = Array.isArray(value.products) ? value.products : (value.name ? [value] : []);
  for (const item of candidates) {
    const name = String(item?.name || '').trim().slice(0, 200);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const lastMentionedPostId = valid.has(item.lastMentionedPostId) ? item.lastMentionedPostId : validPostIds[0];
    const masterPostId = valid.has(item.masterPostId) ? item.masterPostId : lastMentionedPostId;
    const field = (entry, limit = 200) => entry === null || entry === undefined || entry === '' ? null : String(entry).slice(0, limit);
    products.push({
      name,
      type: field(item.type),
      version: field(item.version),
      lastMentionedPostId,
      masterPostId,
      reason: field(item.reason, 500),
    });
  }
  return products;
}

export async function discoverPatreonProducts(evidence, validPostIds) {
  const provider = activeProvider();
  const reply = await chat(provider, [
    { role: 'system', content: PRODUCT_DISCOVERY_PROMPT },
    { role: 'user', content: JSON.stringify(evidence) },
  ], 900);
  return parsePatreonProductReply(reply, validPostIds);
}

export async function identifyPatreonPosts(limit = 50, onProgress = null) {
  const rows = getUnclassifiedPatreonPosts(Math.max(1, Math.min(500, Number(limit) || 50)));
  if (!rows.length) return { processed: 0, relevant: 0, errors: [] };
  const provider = activeProvider();
  let processed = 0;
  let relevant = 0;
  const errors = [];
  for (const row of rows) {
    try {
      const access = row.min_cents_pledged_to_view === 0 || row.manifest_url || row.archive_url
        ? (row.min_cents_pledged_to_view === 0 ? 'public' : 'unlocked')
        : 'locked';
      const evidence = {
        access,
        title: row.title || null,
        url: row.url || null,
        publishedAt: row.published_at,
        ...(access === 'locked' ? {} : { content: String(row.content || '').slice(0, 4000) }),
      };
      const reply = await chat(provider, [
        { role: 'system', content: PATREON_CLASSIFY_PROMPT },
        { role: 'user', content: JSON.stringify(evidence) },
      ], 350);
      const classification = parsePatreonClassification(reply);
      savePatreonPostClassification(row.id, classification);
      if (classification.relevant) relevant += 1;
    } catch (error) {
      errors.push(`${row.id}: ${error.message}`);
    }
    processed += 1;
    if (onProgress) onProgress({ processed, total: rows.length });
  }
  return { processed, relevant, errors };
}
