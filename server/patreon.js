import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, PATREON, USER_AGENT } from './config.js';
import {
  clearPatreonAuth,
  getDb,
  getPatreonAuth,
  getPatreonCreators,
  getPatreonLastPostAt,
  getPatreonPostCount,
  getPatreonPostIdsForCreator,
  getPatreonPosts,
  getPatreonProductsForCreator,
  getPatreonTiers,
  getPatreonSummary,
  getSettings,
  getUnclassifiedPatreonPosts,
  savePatreonAuth,
  savePatreonCampaign,
  savePatreonPost,
  savePatreonPostArtifacts,
  savePatreonPostClassification,
  savePatreonProducts,
  savePatreonTiers,
  setSettings,
} from './db.js';
import { collectArtifactCandidates, scanPatreonArtifacts } from './patreon-artifacts.js';
import { discoverPatreonProducts, identifyPatreonPosts } from './llm.js';
import { emit } from './sync.js';

const API = 'https://www.patreon.com/api/oauth2/v2';
const WEB_API = 'https://www.patreon.com/api';
const TOKEN_URL = 'https://www.patreon.com/api/oauth2/token';
const HERO_DIR = path.join(DATA_DIR, 'patreon-images');
const HERO_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'avif'];

function credentials() {
  const settings = getSettings();
  const managed = settings.patreonCredentialsManaged === true;
  return {
    clientId: managed ? String(settings.patreonClientId || '') : PATREON.clientId,
    clientSecret: managed ? String(settings.patreonClientSecret || '') : PATREON.clientSecret,
    redirectUri: managed ? String(settings.patreonRedirectUri || '') : PATREON.redirectUri,
  };
}

function configured() {
  const config = credentials();
  return Boolean(config.clientId && config.clientSecret);
}

export function config() {
  const current = credentials();
  return { clientId: current.clientId, redirectUri: current.redirectUri, hasSecret: Boolean(current.clientSecret) };
}

export function saveConfig(input = {}) {
  const current = credentials();
  const patch = { patreonCredentialsManaged: true, patreonClientSecret: current.clientSecret };
  if (typeof input.clientId === 'string') patch.patreonClientId = input.clientId.trim();
  if (typeof input.clientSecret === 'string' && input.clientSecret.trim()) patch.patreonClientSecret = input.clientSecret.trim();
  if (typeof input.redirectUri === 'string') patch.patreonRedirectUri = input.redirectUri.trim();
  setSettings(patch);
  return config();
}

export function clearConfig() {
  setSettings({ patreonCredentialsManaged: true, patreonClientId: '', patreonClientSecret: '', patreonRedirectUri: '' });
  clearPatreonAuth();
  return config();
}

export function status() {
  const auth = getPatreonAuth();
  const safe = auth ? {
    accountId: auth.account_id,
    accountName: auth.account_name,
    connectedAt: auth.connected_at,
    expiresAt: auth.expires_at,
  } : null;
  return { configured: configured(), connected: Boolean(auth), account: safe, ...getPatreonSummary() };
}

export function connectUrl() {
  if (!configured()) throw new Error('Set the Patreon client ID and secret in Connected accounts first');
  const creds = credentials();
  const state = crypto.randomBytes(16).toString('hex');
  setSettings({ patreonState: state });
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: creds.clientId,
    redirect_uri: creds.redirectUri,
    scope: 'identity identity.memberships campaigns campaigns.posts',
    state,
  });
  return `https://www.patreon.com/oauth2/authorize?${params}`;
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'User-Agent': USER_AGENT, ...(options.headers || {}) },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Patreon HTTP ${response.status}: ${body.slice(0, 160)}`);
  }
  return response.json();
}

export async function exchangeCode(code, state) {
  if (!configured()) throw new Error('Patreon OAuth is not configured');
  if (!code) throw new Error('Missing authorization code');
  const expected = String(getSettings().patreonState || '');
  if (expected && state !== expected) throw new Error('OAuth state did not match');

  const creds = credentials();
  const body = new URLSearchParams({
    code,
    grant_type: 'authorization_code',
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    redirect_uri: creds.redirectUri,
  });
  const token = await request(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  savePatreonAuth({
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000).toISOString() : null,
  });
  setSettings({ patreonState: '' });
  await syncPatreon();
  return status();
}

async function accessToken() {
  const auth = getPatreonAuth();
  if (!auth) throw new Error('Connect a Patreon account first');
  if (auth.expires_at && Date.parse(auth.expires_at) > Date.now() + 60000) return auth.access_token;
  if (!auth.refresh_token) return auth.access_token;

  const creds = credentials();
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: auth.refresh_token,
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
  });
  const token = await request(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  savePatreonAuth({
    accessToken: token.access_token,
    refreshToken: token.refresh_token || auth.refresh_token,
    expiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000).toISOString() : null,
    accountId: auth.account_id,
    accountName: auth.account_name,
  });
  return token.access_token;
}

async function api(path, token) {
  return request(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
}

function metaImage(html) {
  const patterns = [
    /(?:property|name)=["'](?:og|twitter):image["'][^>]*content=["']([^"']+)/i,
    /content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og|twitter):image["']/i,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return match[1];
  }
  return null;
}

function plainText(value) {
  return String(value || '')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\/\s*(?:p|li|ul|ol|h[1-6]|div)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line, index, lines) => line || (index > 0 && lines[index - 1]))
    .join('\n')
    .trim();
}

export function nextFlightBlob(html) {
  const chunks = [];
  for (const match of html.matchAll(/self\.__next_f\.push\(\[1,("(?:\\.|[^"\\])*")\]/g)) {
    try { chunks.push(JSON.parse(match[1])); } catch { /* ignore unrelated pushes */ }
  }
  return chunks.join('');
}

function resolveFlightRefs(text, blob) {
  return String(text || '').replace(/\$([A-Za-z0-9_]+)/g, (full, name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return blob.match(new RegExp(`(?:^|[^A-Za-z0-9_])${escaped}:T\\d+,([^\\n]+)`))?.[1] || '';
  });
}

function jsonObjectAt(blob, index) {
  const start = blob.lastIndexOf('{', index);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < blob.length; i += 1) {
    const char = blob[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return blob.slice(start, i + 1);
    }
  }
  return null;
}

export function pageTiers(html) {
  const blob = nextFlightBlob(html);
  const tiers = [];
  const seen = new Set();
  for (const match of blob.matchAll(/"type":"reward","attributes"/g)) {
    const json = jsonObjectAt(blob, match.index);
    if (!json) continue;
    let reward;
    try { reward = JSON.parse(json); } catch { continue; }
    const id = String(reward.id || '');
    if (!id || id === '-1' || seen.has(id)) continue;
    seen.add(id);
    const attributes = reward.attributes || {};
    const description = resolveFlightRefs(attributes.description, blob);
    tiers.push({
      id,
      name: attributes.title || `Tier ${id}`,
      amountCents: Number(attributes.amount_cents ?? attributes.patron_amount_cents ?? 0),
      currency: attributes.currency || attributes.patron_currency || '',
      description: plainText(description),
      imageUrl: attributes.image_url || null,
      benefits: plainText(description),
    });
  }
  return tiers;
}

async function fetchCreatorPage(campaign) {
  if (!campaign.url) return { tiers: [], lastPostAt: null, posts: [] };
  const response = await fetch(campaign.url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const html = await response.text();
  return { tiers: pageTiers(html), lastPostAt: pageLastPost(html), posts: pagePosts(html) };
}

export function pagePosts(html) {
  const blob = nextFlightBlob(html);
  const posts = [];
  const seen = new Set();
  for (const match of blob.matchAll(/"type":"post"/g)) {
    const json = jsonObjectAt(blob, match.index);
    if (!json) continue;
    let post;
    try { post = JSON.parse(json); } catch { continue; }
    const id = String(post.id || '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const content = post.contentTeaserText || post.cleanedTeaserText || '';
    const url = post.url || post.patreonUrl || null;
    posts.push({
      id,
      title: post.title || null,
      url: url ? new URL(url, 'https://www.patreon.com').toString() : null,
      publishedAt: post.publishedAt || null,
      minCentsPledgedToView: Number.isFinite(post.minCentsPledgedToView) ? post.minCentsPledgedToView : null,
      content: String(content || ''),
    });
  }
  return posts;
}

export function pageLastPost(html) {
  const blob = nextFlightBlob(html);
  let newest = null;
  for (const match of blob.matchAll(/"type":"post"/g)) {
    const section = blob.slice(match.index, match.index + 6000);
    const published = section.match(/"publishedAt":"([^"]+)"/)?.[1];
    if (published && (!newest || Date.parse(published) > Date.parse(newest))) newest = published;
  }
  if (!newest) newest = html.match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)/i)?.[1] || null;
  return newest;
}

function pageDescription(html) {
  const scripts = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const script of scripts) {
    try {
      const data = JSON.parse(script[1]);
      const description = data?.about?.description;
      if (typeof description === 'string' && description.trim()) return description.trim();
    } catch { /* other JSON-LD blocks are unrelated */ }
  }
  const meta = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)/i);
  return meta?.[1] ? meta[1].trim() : null;
}

function heroExtension(url, contentType) {
  let candidate = '';
  try { candidate = path.extname(new URL(url).pathname).slice(1).toLowerCase(); } catch { candidate = ''; }
  if (HERO_EXTS.includes(candidate)) return candidate;
  const type = String(contentType || '').toLowerCase();
  if (type.includes('webp')) return 'webp';
  if (type.includes('avif')) return 'avif';
  if (type.includes('jpeg')) return 'jpg';
  return 'png';
}

function existingHero(id) {
  if (!fs.existsSync(HERO_DIR)) return null;
  const found = fs.readdirSync(HERO_DIR).find((name) => HERO_EXTS.some((ext) => name === `${id}.${ext}`));
  return found ? `/media/patreon/${found}` : null;
}

async function creatorHero(campaign) {
  const id = String(campaign.id);
  const name = campaign.attributes?.name || id;
  const existing = getDb().prepare('SELECT image_url, description, last_post_at FROM patreon_campaigns WHERE id = ?').get(id);
  let sourceUrl = campaign.attributes?.image_url || existing?.image_url || null;
  let description = existing?.description || null;
  let lastPostAt = existing?.last_post_at || null;
  let error = null;

  if (campaign.attributes?.url && (!sourceUrl || !description || !lastPostAt)) {
    try {
      const response = await fetch(campaign.attributes.url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const html = await response.text();
      if (!sourceUrl) sourceUrl = metaImage(html);
      description = pageDescription(html);
      lastPostAt = pageLastPost(html) || lastPostAt;
      if (!sourceUrl) error = `${name}: no og:image or twitter:image on creator page`;
      if (!description) error = `${error ? `${error}; ` : ''}${name}: no profile description on creator page`;
    } catch (pageError) {
      error = `${name}: creator page ${pageError.message}`;
    }
  }
  if (sourceUrl) {
    try { sourceUrl = new URL(sourceUrl, 'https://www.patreon.com').toString(); }
    catch { error = `${name}: invalid hero image URL`; sourceUrl = null; }
  }

  let imageFile = existingHero(id);
  if (sourceUrl && !imageFile && getSettings().cachePatreonImages !== false) {
    try {
      const response = await fetch(sourceUrl, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const ext = heroExtension(sourceUrl, response.headers.get('content-type'));
      fs.mkdirSync(HERO_DIR, { recursive: true });
      const file = path.join(HERO_DIR, `${id}.${ext}`);
      if (!fs.existsSync(file)) fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
      imageFile = `/media/patreon/${id}.${ext}`;
    } catch (imageError) {
      error = `${name}: hero image ${imageError.message}`;
    }
  }
  return { imageUrl: sourceUrl, imageFile, description, lastPostAt, error };
}

function extractLinks(post) {
  const attributes = post.attributes || {};
  const attachments = (post.relationships?.attachments?.data || []).map((entry) => entry.id);
  const included = (post.included || []).filter((entry) => attachments.includes(entry.id));
  const body = attributes.content ?? attributes.body;
  const text = [attributes.title || '', typeof body === 'string' ? body : JSON.stringify(body || ''),
    ...included.map((entry) => entry.attributes?.url || '')].join(' ');
  const urls = text.match(/https?:\/\/[^\s<>"')]+/g) || [];
  return {
    manifestUrl: urls.find((url) => /\/(?:module|system)\.json(?:\?|$)/i.test(url)) || null,
    archiveUrl: urls.find((url) => /\.zip(?:\?|$)/i.test(url)) || null,
  };
}

function extractAttachments(post, included = []) {
  const ids = new Set([
    ...(post.relationships?.attachments?.data || []).map((entry) => entry.id),
    ...(post.relationships?.attachments_media?.data || []).map((entry) => entry.id),
  ]);
  return included
    .filter((entry) => ids.has(entry.id))
    .map((entry) => {
      const attributes = entry.attributes || {};
      return {
        id: String(entry.id || ''),
        name: attributes.file_name || attributes.fileName || attributes.name || null,
        url: attributes.download_url || attributes.url || attributes.file_url || null,
      };
    })
    .filter((attachment) => attachment.id && attachment.url);
}

function matchPackage(urls) {
  if (!urls.length) return null;
  const candidates = getDb().prepare('SELECT key, slug FROM packages').all()
    .sort((a, b) => b.slug.length - a.slug.length);
  for (const url of urls) {
    const hit = candidates.find((candidate) => url.toLowerCase().includes(candidate.slug.toLowerCase()));
    if (hit) return hit.key;
  }
  return null;
}

const postJob = {
  running: false,
  startedAt: null,
  finishedAt: null,
  processed: 0,
  total: 0,
  postsSeen: 0,
  linksSeen: 0,
  tiersSeen: 0,
  errors: [],
  identified: null,
  discovered: null,
};

export function postSyncStatus() {
  return { ...postJob, errors: [...postJob.errors] };
}

const productJob = {
  running: false,
  startedAt: null,
  finishedAt: null,
  processed: 0,
  total: 0,
  productsSeen: 0,
  errors: [],
};

export function productDiscoveryStatus() {
  return { ...productJob, errors: [...productJob.errors] };
}

const identifyJob = {
  running: false,
  startedAt: null,
  finishedAt: null,
  processed: 0,
  total: 0,
  relevant: 0,
  errors: [],
};

export function identifyStatus() {
  return { ...identifyJob, errors: [...identifyJob.errors] };
}

export function startIdentify(limit = 50) {
  if (identifyJob.running) return false;
  Object.assign(identifyJob, {
    running: true,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    processed: 0,
    total: 0,
    relevant: 0,
    errors: [],
  });
  void identifyPatreonPosts(Math.max(1, Math.min(500, Number(limit) || 50)), (progress) => {
    identifyJob.processed = progress.processed;
    identifyJob.total = progress.total;
  }).then((result) => {
    identifyJob.relevant = result.relevant;
    identifyJob.processed = result.processed;
    identifyJob.total = Math.max(identifyJob.total, result.processed);
    identifyJob.errors.push(...result.errors);
    identifyJob.running = false;
    identifyJob.finishedAt = new Date().toISOString();
  }).catch((error) => {
    identifyJob.errors.push(error.message);
    identifyJob.running = false;
    identifyJob.finishedAt = new Date().toISOString();
  });
  return true;
}

export function startProductDiscovery(limit = 200) {
  if (productJob.running) return false;
  Object.assign(productJob, {
    running: true,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    processed: 0,
    total: 0,
    productsSeen: 0,
    errors: [],
  });
  void runProductDiscovery(Math.max(1, Math.min(500, Number(limit) || 200)));
  return true;
}

async function runProductDiscovery(limit) {
  const creators = getPatreonCreators().filter((creator) => creator.post_count > 0).slice(0, limit);
  productJob.total = creators.length;
  for (const creator of creators) {
    try {
      const posts = getPatreonPosts(500)
        .filter((post) => post.campaign_id === creator.id)
        .sort((a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')))
        .slice(0, 30);
      const validPostIds = posts.map((post) => post.id);
      const evidence = {
        creator: { id: creator.id, name: creator.name || null },
        posts: posts.map((post) => {
          const access = post.min_cents_pledged_to_view === 0 || post.manifest_url || post.archive_url
            ? (post.min_cents_pledged_to_view === 0 ? 'public' : 'unlocked')
            : 'locked';
          return {
            id: post.id,
            title: post.title || null,
            url: post.url || null,
            publishedAt: post.published_at,
            access,
            classification: post.classification,
            content: access === 'locked' ? null : String(post.content || '').slice(0, 1600),
          };
        }),
      };
      const discovered = await discoverPatreonProducts(evidence, validPostIds);
      const byId = new Map(posts.map((post) => [post.id, post]));
      const products = discovered.map((product) => {
        const lastPost = byId.get(product.lastMentionedPostId) || posts[0];
        const masterPost = byId.get(product.masterPostId) || lastPost;
        return {
          name: product.name,
          type: product.type,
          version: product.version,
          reason: product.reason,
          lastPostId: lastPost?.id || null,
          lastPostAt: lastPost?.published_at || null,
          masterPostId: masterPost?.id || null,
          masterPostUrl: masterPost?.url || lastPost?.url || null,
        };
      });
      savePatreonProducts(creator.id, products);
      productJob.productsSeen += products.length;
    } catch (error) {
      productJob.errors.push(`${creator.name || creator.id}: ${error.message}`);
    }
    productJob.processed += 1;
  }
  productJob.running = false;
  productJob.finishedAt = new Date().toISOString();
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function pacedApi(url, token) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await request(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    }
    catch (error) {
      const throttled = /HTTP 429/i.test(error.message);
      if (!throttled || attempt === 3) throw error;
      const retry = Number(error.message.match(/retry_after_seconds["':\s]*(\d+)/i)?.[1] || 2);
      await delay(Math.min(10000, Math.max(1000, retry * 1000)));
    }
  }
  throw new Error('Patretry unavailable');
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
}

async function syncPatreonPosts(campaignId = null) {
  if (postJob.running) return postSyncStatus();
  Object.assign(postJob, {
    running: true,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    processed: 0,
    total: 0,
    postsSeen: 0,
    linksSeen: 0,
    tiersSeen: 0,
    errors: [],
    identified: null,
    discovered: null,
    artifacts: null,
  });
  emit({ phase: 'patreon-posts-start' });
  try {
    const token = await accessToken();
    const campaigns = campaignId
      ? getPatreonCreators().filter((creator) => creator.id === String(campaignId))
      : getPatreonCreators();
    const scannedAt = new Date().toISOString();
    postJob.total = campaigns.length;
    const maxPages = Math.max(1, Math.min(10, Number(getSettings().patreonPostPages) || 3));
    const maxAgeDays = Number(getSettings().patreonMaxAgeDays ?? 365);
    const minPublishedAt = Number.isFinite(maxAgeDays) && maxAgeDays > 0 ? Date.now() - maxAgeDays * 86400000 : null;
    const withinMaxAge = (publishedAt) => {
      if (!minPublishedAt) return true;
      const timestamp = Date.parse(publishedAt || '');
      return !Number.isFinite(timestamp) || timestamp >= minPublishedAt;
    };

    await mapLimit(campaigns, 1, async (campaign) => {
      const postParams = new URLSearchParams({
        sort: '-published_at',
        include: 'attachments,attachments_media',
        'filter[is_by_creator]': 'true',
        'json-api-use': 'true',
        'json-api-version': '1.0',
      });
      let nextUrl = `${WEB_API}/campaigns/${encodeURIComponent(campaign.id)}/posts?${postParams}`;
      const cachedIds = getPatreonPostIdsForCreator(campaign.id);
      for (let page = 0; page < maxPages && nextUrl; page += 1) {
        let posts;
        try { posts = await pacedApi(nextUrl, token); }
        catch (error) { postJob.errors.push(`${campaign.name || campaign.id} page ${page + 1}: ${error.message}`); break; }
        let addedThisPage = 0;
        let reachedAgeLimit = false;
        for (const post of posts.data || []) {
          const publishedAt = post.attributes?.published_at || scannedAt;
          if (!withinMaxAge(publishedAt)) { reachedAgeLimit = true; break; }
          if (!cachedIds.has(String(post.id))) {
            cachedIds.add(String(post.id));
            addedThisPage += 1;
          }
          const links = extractLinks({ ...post, included: posts.included || [] });
          const attachments = extractAttachments(post, posts.included || []);
          if (links.manifestUrl || links.archiveUrl) postJob.linksSeen += 1;
          if (getSettings().cachePatreonMetadata !== false) {
            savePatreonPost({
              id: post.id,
              campaignId: campaign.id,
              title: post.attributes?.title || null,
              url: post.attributes?.url || null,
              content: typeof (post.attributes?.content ?? post.attributes?.body) === 'string' ? (post.attributes.content ?? post.attributes.body) : null,
              attachments,
              publishedAt,
              minCentsPledgedToView: post.attributes?.min_cents_pledged_to_view ?? post.minCentsPledgedToView ?? null,
              manifestUrl: links.manifestUrl,
              archiveUrl: links.archiveUrl,
              packageKey: matchPackage([links.manifestUrl, links.archiveUrl].filter(Boolean)),
              discoveredAt: scannedAt,
            });
            savePatreonPostArtifacts(post.id, collectArtifactCandidates(post, posts.included || []));
            postJob.postsSeen += 1;
          }
        }
        if (reachedAgeLimit) break;
        nextUrl = addedThisPage ? (posts.links?.next || '') : '';
      }
      try {
        const page = await fetchCreatorPage(campaign);
        if (getSettings().cachePatreonMetadata !== false) {
          const scanned = new Date().toISOString();
          savePatreonTiers(campaign.id, page.tiers, scanned);
          for (const post of page.posts) {
            const publishedAt = post.publishedAt || scanned;
            if (!withinMaxAge(publishedAt)) continue;
            const links = extractLinks({ attributes: { content: post.content } });
            savePatreonPost({
              id: post.id,
              campaignId: campaign.id,
              title: post.title,
              url: post.url,
              content: post.content || null,
              attachments: [],
              publishedAt,
              minCentsPledgedToView: post.minCentsPledgedToView,
              manifestUrl: links.manifestUrl,
              archiveUrl: links.archiveUrl,
              packageKey: matchPackage([links.manifestUrl, links.archiveUrl].filter(Boolean)),
              discoveredAt: scanned,
            });
            savePatreonPostArtifacts(post.id, collectArtifactCandidates({ attributes: { content: post.content } }));
            postJob.postsSeen += 1;
          }
          const cachedLastPostAt = getPatreonLastPostAt(campaign.id);
          const lastPostAt = page.lastPostAt && cachedLastPostAt
            ? (page.lastPostAt > cachedLastPostAt ? page.lastPostAt : cachedLastPostAt)
            : (page.lastPostAt || cachedLastPostAt);
          if (lastPostAt) savePatreonCampaign({
            id: campaign.id, name: campaign.name, url: campaign.url, lastPostAt, lastScannedAt: scanned,
          });
        }
        postJob.tiersSeen += page.tiers.length;
      } catch (error) {
        postJob.errors.push(`${campaign.name || campaign.id}: tiers ${error.message}`);
      }
      postJob.processed += 1;
      emit({ phase: 'patreon-posts-progress', processed: postJob.processed, total: postJob.total, postsSeen: postJob.postsSeen });
      await delay(900);
    });

    if (getSettings().patreonAutoIdentify) {
      try { postJob.identified = await identifyPatreonPosts(getUnclassifiedPatreonPosts().length); }
      catch (error) { postJob.errors.push(`identify: ${error.message}`); }
    }
    if (getSettings().patreonAutoDiscover) {
      try {
        if (!productJob.running) startProductDiscovery(500);
        while (productJob.running) await delay(500);
        postJob.discovered = productDiscoveryStatus();
      } catch (error) { postJob.errors.push(`discover: ${error.message}`); }
    }
    try { postJob.artifacts = await scanPatreonArtifacts(100); }
    catch (error) { postJob.errors.push(`artifacts: ${error.message}`); }
  } catch (error) {
    postJob.errors.push(error.message);
  } finally {
    postJob.running = false;
    postJob.finishedAt = new Date().toISOString();
    emit({ phase: 'patreon-posts-done', postsSeen: postJob.postsSeen, errors: postJob.errors.length });
  }
  return postSyncStatus();
}

export function startPatreonPosts(campaignId = null) {
  if (postJob.running) return false;
  void syncPatreonPosts(campaignId).catch((error) => {
    postJob.running = false;
    postJob.finishedAt = new Date().toISOString();
    postJob.errors.push(error.message);
    emit({ phase: 'patreon-posts-done', postsSeen: postJob.postsSeen, errors: postJob.errors.length });
  });
  return true;
}

const patreonSyncJob = {
  running: false,
  startedAt: null,
  finishedAt: null,
  processed: 0,
  total: 0,
  errors: [],
};

export function patreonSyncStatus() {
  return { ...patreonSyncJob, errors: [...patreonSyncJob.errors] };
}

export async function syncPatreon() {
  if (patreonSyncJob.running) return { skipped: true, ...patreonSyncStatus() };
  Object.assign(patreonSyncJob, { running: true, startedAt: new Date().toISOString(), finishedAt: null, processed: 0, total: 0, errors: [] });
  try {
  const token = await accessToken();
  const identityParams = new URLSearchParams({
    include: 'memberships.campaign',
    'fields[user]': 'full_name',
    'fields[campaign]': 'name,url,image_url,vanity',
  });
  const identity = await api(`/identity?${identityParams}`, token);
  const campaigns = (identity.included || []).filter((entry) => entry.type === 'campaign');
  patreonSyncJob.total = campaigns.length;
  const scannedAt = new Date().toISOString();
  const heroErrors = [];

  if (identity.data?.attributes?.full_name) {
    const auth = getPatreonAuth();
    savePatreonAuth({
      accessToken: auth.access_token,
      refreshToken: auth.refresh_token,
      expiresAt: auth.expires_at,
      accountId: identity.data.id,
      accountName: identity.data.attributes.full_name,
    });
  }

  for (const campaign of campaigns) {
    const hero = await creatorHero(campaign);
    if (hero.error) heroErrors.push(hero.error);
    let postTotal = null;
    try {
      const details = await pacedApi(`${WEB_API}/campaigns/${encodeURIComponent(campaign.id)}`, token);
      postTotal = Number(details.data?.attributes?.creation_count || 0) || null;
    } catch { /* keep the last known total when the campaign lookup fails */ }
    savePatreonCampaign({
      id: campaign.id,
      name: campaign.attributes?.name || campaign.id,
      url: campaign.attributes?.url || (campaign.attributes?.vanity ? `https://www.patreon.com/${campaign.attributes.vanity}` : null),
      description: hero.description,
      imageUrl: hero.imageUrl,
      imageFile: hero.imageFile,
      lastPostAt: hero.lastPostAt,
      postTotal,
      lastScannedAt: scannedAt,
    });
    patreonSyncJob.processed += 1;
    emit({ phase: 'patreon-metadata-progress', processed: patreonSyncJob.processed, total: patreonSyncJob.total });
    await delay(150);
  }

  const postsStarted = startPatreonPosts();
  const result = { ...status(), campaignsSeen: campaigns.length, heroErrors, postsSync: { started: postsStarted, ...postSyncStatus() } };
  patreonSyncJob.running = false;
  patreonSyncJob.finishedAt = new Date().toISOString();
  return result;
  } catch (error) {
    patreonSyncJob.errors.push(error.message);
    patreonSyncJob.running = false;
    patreonSyncJob.finishedAt = new Date().toISOString();
    throw error;
  }
}

export function posts(limit = 100, offset = 0) {
  return { items: getPatreonPosts(limit, offset), total: getPatreonPostCount() };
}

export function creators(limit = 200) {
  return getPatreonCreators().slice(0, Math.max(1, Math.min(500, Number(limit) || 200)));
}

export async function creatorDetail(id) {
  const creator = getPatreonCreators().find((row) => row.id === String(id));
  if (!creator) return null;
  let tiers = getPatreonTiers(creator.id);
  let tiersError = null;
  const fresh = tiers.length && tiers[0].updated_at && Date.now() - Date.parse(tiers[0].updated_at) < 24 * 3600000;
  if (!fresh && creator.url) {
    try {
      const page = await fetchCreatorPage(creator);
      tiers = page.tiers;
      if (getSettings().cachePatreonMetadata !== false) {
        const scanned = new Date().toISOString();
        savePatreonTiers(creator.id, tiers, scanned);
        const cachedLastPostAt = getPatreonLastPostAt(creator.id);
        const lastPostAt = page.lastPostAt && cachedLastPostAt
          ? (page.lastPostAt > cachedLastPostAt ? page.lastPostAt : cachedLastPostAt)
          : (page.lastPostAt || cachedLastPostAt);
        if (lastPostAt) savePatreonCampaign({ id: creator.id, name: creator.name, url: creator.url, lastPostAt, lastScannedAt: scanned });
      }
    } catch (error) {
      tiersError = error.message;
    }
  }
  const posts = getPatreonPosts(500)
    .filter((post) => post.campaign_id === creator.id)
    .sort((a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')))
    .map((post) => ({ id: post.id, title: post.title, url: post.url, publishedAt: post.published_at, attachments: post.attachments || [] }));
  const cachedLastPostAt = posts[0]?.publishedAt || null;
  const lastPostAt = creator.last_post_at && cachedLastPostAt
    ? (creator.last_post_at > cachedLastPostAt ? creator.last_post_at : cachedLastPostAt)
    : (creator.last_post_at || cachedLastPostAt);
  return {
    ...creator,
    last_post_at: lastPostAt,
    products: getPatreonProductsForCreator(creator.id),
    tiers: tiers.map((tier) => ({
      id: tier.id,
      name: tier.name,
      amountCents: tier.amount_cents,
      currency: tier.currency,
      description: tier.description,
      imageUrl: tier.image_url,
      benefits: tier.benefits,
    })),
    posts,
    tiersError,
  };
}

export function disconnect() {
  clearPatreonAuth();
  return status();
}
