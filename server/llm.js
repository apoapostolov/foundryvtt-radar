import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, getDetail, getModuleSystems, getPackage } from './db.js';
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
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', authMode: 'api_key', keyRequired: true },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', authMode: 'api_key', keyRequired: true },
  { id: 'oauth', label: 'OAuth bearer token', baseUrl: '', model: '', authMode: 'oauth', keyRequired: true },
  { id: 'opencode-go', label: 'OpenCode Go', baseUrl: envValue('OPENCODE_GO_BASE_URL') || 'https://opencode.ai/zen/go/v1', model: 'deepseek-v4.1-flash', authMode: 'env', keyRequired: false, session: true },
  { id: 'opencodezen', label: 'OpenCode Zen', baseUrl: envValue('OPENCODE_ZEN_BASE_URL') || 'https://opencode.ai/zen/v1', model: 'deepseek-v4.1-flash-free', authMode: 'env', keyRequired: false },
  { id: 'ollama', label: 'Ollama (local)', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3.2', authMode: 'none', keyRequired: false },
  { id: 'custom', label: 'OpenAI-compatible', baseUrl: '', model: '', authMode: 'api_key', keyRequired: false },
];

const redact = (provider) => ({
  id: provider.id,
  name: provider.name,
  preset: provider.preset,
  baseUrl: provider.base_url ?? provider.baseUrl,
  model: provider.model,
  authMode: provider.auth_mode || 'api_key',
  sessionId: provider.session_id || '',
  hasKey: Boolean(provider.api_key ?? provider.apiKey) || ['env', 'none'].includes(provider.auth_mode),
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
  const authMode = String(input.authMode || PROVIDER_PRESETS.find((item) => item.id === preset)?.authMode || 'api_key');
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) throw new Error('Base URL must be an http or https endpoint');
  if (!model) throw new Error('Model is required');
  if (!name) throw new Error('Name is required');
  if (!['api_key', 'oauth', 'env', 'none'].includes(authMode)) throw new Error('Unknown auth mode');
  return { preset, baseUrl, model, name, authMode };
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
    db.prepare(`UPDATE llm_providers SET name = ?, preset = ?, base_url = ?, api_key = ?, model = ?, auth_mode = ?, session_id = ?, enabled = ?, is_default = ? WHERE id = ?`)
      .run(fields.name, fields.preset, fields.baseUrl, apiKey, fields.model, fields.authMode, sessionId, Number(enabled), Number(isDefault), existing.id);
    return redact(db.prepare('SELECT * FROM llm_providers WHERE id = ?').get(existing.id));
  }
  const result = db.prepare(`INSERT INTO llm_providers (name, preset, base_url, api_key, model, auth_mode, session_id, enabled, is_default, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(fields.name, fields.preset, fields.baseUrl, apiKey, fields.model, fields.authMode, sessionId, Number(enabled), Number(isDefault), new Date().toISOString());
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

async function chat(provider, messages, maxTokens) {
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'FoundryRadar/0.1',
  };
  let apiKey = provider.api_key || '';
  if (provider.auth_mode === 'env') {
    apiKey = provider.preset === 'opencode-go'
      ? envValue('OPENCODE_GO_API_KEY')
      : envValue('OPENCODE_ZEN_API_KEY') || envValue('OPENCODE_GO_API_KEY');
    if (!apiKey) throw new Error(`Set ${provider.preset === 'opencode-go' ? 'OPENCODE_GO_API_KEY' : 'OPENCODE_ZEN_API_KEY'} for the local service`);
  }
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (provider.preset === 'opencode-go') headers['x-opencode-session'] = provider.session_id || crypto.randomUUID();
  const response = await fetch(`${normalizeUrl(provider.base_url)}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: provider.model, messages, temperature: 0.2, max_tokens: maxTokens }),
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Provider returned HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
  }
  const payload = await response.json();
  const message = payload?.choices?.[0]?.message || {};
  const content = message.content || message.reasoning || message.reasoning_content;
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
  const systems = getModuleSystems(key).map((row) => row.system_id);
  const post = getDb().prepare('SELECT title, published_at, url FROM patreon_posts WHERE package_key = ? ORDER BY published_at DESC LIMIT 1').get(key) || null;
  return {
    name: pkg.name,
    type: pkg.type,
    author: pkg.author,
    version: pkg.version,
    generation: pkg.generation,
    catalogLabels: Array.isArray(pkg.labels) ? pkg.labels : JSON.parse(pkg.labels || '[]'),
    sourceUrl: pkg.source_url,
    description: detail.description || pkg.description || null,
    sourceDescription: null,
    capability,
    systems,
    patreonPost: post ? { title: post.title, publishedAt: post.published_at, url: post.url } : null,
    installed: Boolean(pkg.installed),
  };
}

const SYSTEM_PROMPT = `You summarize Foundry VTT packages for a local discovery console. Use only the supplied facts. Write four short sentences or bullets: what the package does, who would use it, what it needs to run, and what is uncertain. Never invent features, compatibility, or versions. If a fact is absent, say the catalog does not state it. Keep the answer under 140 words and use plain language.`;

export async function summarize(key, options = {}) {
  const pkg = getPackage(key);
  if (!pkg) throw new Error('Package not found');
  const provider = activeProvider(options.providerId);
  const evidence = evidenceFor(key);
  const preview = await getPreviewFor(key).catch(() => null);
  if (preview?.description) evidence.sourceDescription = preview.description;
  const sourceHash = crypto.createHash('sha256').update(JSON.stringify(evidence)).digest('hex');
  const db = getDb();
  const cached = db.prepare('SELECT * FROM llm_summaries WHERE package_key = ? AND provider_id = ?').get(key, provider.id);
  if (!options.force && cached?.source_hash === sourceHash && cached?.summary) {
    return { key, summary: cached.summary, provider: redact(provider), cached: true, generatedAt: cached.generated_at };
  }
  const summary = await chat(provider, [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(evidence) },
  ], 500).then((text) => text.replace(/\r/g, '').slice(0, 1800));
  const generatedAt = new Date().toISOString();
  db.prepare(`INSERT INTO llm_summaries (package_key, provider_id, model, source_hash, summary, generated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(package_key, provider_id) DO UPDATE SET model = excluded.model, source_hash = excluded.source_hash, summary = excluded.summary, generated_at = excluded.generated_at`)
    .run(key, provider.id, provider.model, sourceHash, summary, generatedAt);
  return { key, summary, provider: redact(provider), cached: false, generatedAt };
}

export function summaryFor(key) {
  const row = getDb().prepare(`SELECT s.summary, s.generated_at, s.model, p.name AS provider_name
    FROM llm_summaries s JOIN llm_providers p ON p.id = s.provider_id
    WHERE s.package_key = ? ORDER BY s.generated_at DESC LIMIT 1`).get(key);
  return row ? { summary: row.summary, generatedAt: row.generated_at, model: row.model, providerName: row.provider_name } : null;
}
