import crypto from 'node:crypto';
import { PATREON, USER_AGENT } from './config.js';
import {
  clearPatreonAuth,
  getDb,
  getPatreonAuth,
  getPatreonCreators,
  getPatreonPosts,
  getPatreonSummary,
  getSettings,
  getUnclassifiedPatreonPosts,
  savePatreonAuth,
  savePatreonCampaign,
  savePatreonPost,
  savePatreonPostClassification,
  setSettings,
} from './db.js';
import { identifyPatreonPosts } from './llm.js';

const API = 'https://www.patreon.com/api/oauth2/v2';
const TOKEN_URL = 'https://www.patreon.com/api/oauth2/token';

function configured() {
  return Boolean(PATREON.clientId && PATREON.clientSecret);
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
  if (!configured()) throw new Error('Set PATREON_CLIENT_ID and PATREON_CLIENT_SECRET for the service, then restart it');
  const state = crypto.randomBytes(16).toString('hex');
  setSettings({ patreonState: state });
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: PATREON.clientId,
    redirect_uri: PATREON.redirectUri,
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

  const body = new URLSearchParams({
    code,
    grant_type: 'authorization_code',
    client_id: PATREON.clientId,
    client_secret: PATREON.clientSecret,
    redirect_uri: PATREON.redirectUri,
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

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: auth.refresh_token,
    client_id: PATREON.clientId,
    client_secret: PATREON.clientSecret,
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

export async function syncPatreon() {
  const token = await accessToken();
  const identityParams = new URLSearchParams({
    include: 'memberships.campaign',
    'fields[user]': 'full_name',
    'fields[campaign]': 'name,url,image_url,vanity',
  });
  const identity = await api(`/identity?${identityParams}`, token);
  const campaigns = (identity.included || []).filter((entry) => entry.type === 'campaign');
  const scannedAt = new Date().toISOString();
  let postsSeen = 0;
  let linksSeen = 0;
  const errors = [];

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
    savePatreonCampaign({
      id: campaign.id,
      name: campaign.attributes?.name || campaign.id,
      url: campaign.attributes?.url || (campaign.attributes?.vanity ? `https://www.patreon.com/${campaign.attributes.vanity}` : null),
      description: null,
      imageUrl: campaign.attributes?.image_url || null,
      lastScannedAt: scannedAt,
    });
    const maxPages = Math.max(1, Math.min(500, Number(getSettings().patreonPostPages) || 20));
    let cursor = '';
    for (let page = 0; page < maxPages; page += 1) {
      const postParams = new URLSearchParams({
        'fields[post]': 'title,content,published_at,url',
        'sort': '-published_at',
        'page[count]': '50',
      });
      if (cursor) postParams.set('page[cursor]', cursor);
      let posts;
      try { posts = await api(`/campaigns/${encodeURIComponent(campaign.id)}/posts?${postParams}`, token); }
      catch (error) { errors.push(`${campaign.attributes?.name || campaign.id} page ${page + 1}: ${error.message}`); break; }
      for (const post of posts.data || []) {
        const links = extractLinks({ ...post, included: posts.included || [] });
        if (links.manifestUrl || links.archiveUrl) linksSeen += 1;
        if (getSettings().cachePatreonMetadata !== false) {
          savePatreonPost({
            id: post.id,
            campaignId: campaign.id,
            title: post.attributes?.title || null,
            url: post.attributes?.url || null,
            content: typeof (post.attributes?.content ?? post.attributes?.body) === 'string' ? (post.attributes.content ?? post.attributes.body) : null,
            publishedAt: post.attributes?.published_at || scannedAt,
            manifestUrl: links.manifestUrl,
            archiveUrl: links.archiveUrl,
            packageKey: matchPackage([links.manifestUrl, links.archiveUrl].filter(Boolean)),
            discoveredAt: scannedAt,
          });
          postsSeen += 1;
        }
      }
      cursor = posts.meta?.pagination?.cursors?.next || '';
      if (!cursor) break;
    }
  }
  const result = { ...status(), campaignsSeen: campaigns.length, postsSeen, linksSeen, errors };
  if (getSettings().patreonAutoIdentify) {
    try {
      result.identified = await identifyPatreonPosts(getUnclassifiedPatreonPosts().length);
    } catch (error) {
      result.errors.push(`identify: ${error.message}`);
    }
  }
  return result;
}

export function posts(limit = 100) {
  return getPatreonPosts(limit);
}

export function creators(limit = 200) {
  return getPatreonCreators().slice(0, Math.max(1, Math.min(500, Number(limit) || 200)));
}

export async function identify(limit = 50) {
  return identifyPatreonPosts(limit);
}

export function disconnect() {
  clearPatreonAuth();
  return status();
}
