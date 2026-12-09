import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, USER_AGENT } from './config.js';
import { getDb, getSettings } from './db.js';
import { textOf } from './parse.js';

const IMAGE_DIR = path.join(DATA_DIR, 'images');
const MAX_BYTES = 8 * 1024 * 1024;
const SKIP = /icon|logo|avatar|emoji|badge|pixel|spacer|button|separator|data:|svg/i;
const inFlight = new Map();

function attribute(tag, name) {
  return (tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, 'i')) || [])[1] || null;
}

function absolute(value, base) {
  if (!value) return null;
  const clean = textOf(value);
  if (!/^https?:\/\//i.test(clean)) {
    if (!base || !/^https?:\/\//i.test(base)) return null;
    try { return new URL(clean, base).toString(); } catch { return null; }
  }
  return clean;
}

function ogImage(html, base) {
  const patterns = [
    /<meta[^>]+(?:property|name)=["']og:image["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:image["']/i,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) {
      const url = absolute(match[1], base);
      if (url && !SKIP.test(url)) return url;
    }
  }
  return null;
}

function contentImages(html, base) {
  const article = (html.match(/<article\s+class="primary-content package-description">([\s\S]*?)<\/article>/i) || [])[1] || html;
  const found = [];
  for (const match of article.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    const src = absolute(attribute(tag, 'src') || attribute(tag, 'data-src'), base);
    if (!src || SKIP.test(src)) continue;
    const width = Number(attribute(tag, 'width') || 0);
    const height = Number(attribute(tag, 'height') || 0);
    if ((width && width < 180) || (height && height < 120)) continue;
    if (!found.includes(src)) found.push(src);
  }
  return found;
}

function githubRepo(url) {
  const match = url.match(/github\.com\/([^/\s]+)\/([^/\s?#]+)/i);
  if (!match) return null;
  return { owner: match[1], repo: match[2] };
}

function markdownImages(markdown, base) {
  const found = [];
  const add = (value) => {
    let url = value;
    if (!/^https?:\/\//i.test(url)) {
      try { url = new URL(url, base).toString(); } catch { return; }
    }
    if (!SKIP.test(url) && /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url) && !found.includes(url)) found.push(url);
  };
  for (const match of markdown.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g)) add(match[1]);
  for (const match of markdown.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) add(match[1]);
  return found;
}

async function fetchHtml(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

async function discover(key) {
  const pkg = getDb().prepare('SELECT source_url FROM packages WHERE key = ?').get(key);
  if (!pkg) return [];

  const detailRow = getDb().prepare('SELECT payload FROM detail_cache WHERE package_key = ?').get(key);
  const detail = detailRow ? JSON.parse(detailRow.payload) : {};
  const candidates = detail.imageUrl ? [detail.imageUrl] : [];

  const slug = key.split(':').slice(1).join(':');
  const catalogUrl = `https://foundryvtt.com/packages/${slug}`;
  let catalogHtml = '';
  try { catalogHtml = await fetchHtml(catalogUrl); } catch { /* source fallback still applies */ }
  candidates.push(...contentImages(catalogHtml, catalogUrl), ogImage(catalogHtml, catalogUrl));

  const source = pkg.source_url;
  if (source) {
    const repo = githubRepo(source);
    if (repo) {
      const readmeUrl = `https://github.com/${repo.owner}/${repo.repo}/raw/HEAD/README.md`;
      try { candidates.push(...markdownImages(await fetchHtml(readmeUrl), readmeUrl)); } catch { /* no readable README */ }
      candidates.push(`https://opengraph.githubassets.com/1/${repo.owner}/${repo.repo}`);
    } else if (/^https?:\/\//i.test(source)) {
      try {
        const html = await fetchHtml(source);
        candidates.push(...contentImages(html, source), ogImage(html, source));
      } catch { /* no usable source page */ }
    }
  }
  return [...new Set(candidates.filter(Boolean))];
}

function dimensions(buffer, type) {
  if (type === 'image/png' && buffer.length >= 24) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (type === 'image/gif' && buffer.length >= 10) {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  }
  if (type === 'image/jpeg') {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) { offset += 1; continue; }
      const marker = buffer[offset + 1];
      const length = buffer.readUInt16BE(offset + 2);
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) };
      }
      offset += 2 + length;
    }
  }
  if (type === 'image/webp') {
    if (buffer.toString('ascii', 12, 16) === 'VP8X' && buffer.length >= 30) {
      return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
    }
    if (buffer.toString('ascii', 12, 16) === 'VP8 ' && buffer.length >= 30) {
      return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
    }
  }
  return null;
}

function cacheRow(key) {
  return getDb().prepare('SELECT * FROM image_cache WHERE package_key = ?').get(key);
}

function saveRow(values) {
  getDb()
    .prepare(`
      INSERT INTO image_cache (package_key, url, file, content_type, status, error, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(package_key) DO UPDATE SET
        url = excluded.url, file = excluded.file, content_type = excluded.content_type,
        status = excluded.status, error = excluded.error, fetched_at = excluded.fetched_at
    `)
    .run(...values);
}

function rememberUrl(key, url) {
  const row = getDb().prepare('SELECT payload FROM detail_cache WHERE package_key = ?').get(key);
  const detail = row ? JSON.parse(row.payload) : {};
  const merged = { ...detail, imageUrl: url };
  getDb()
    .prepare('INSERT INTO detail_cache (package_key, payload, fetched_at) VALUES (?, ?, ?) ON CONFLICT(package_key) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at')
    .run(key, JSON.stringify(merged), new Date().toISOString());
}

async function download(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif' },
    signal: AbortSignal.timeout(15000),
  });
  const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!response.ok || !/^image\/(png|jpeg|webp|gif|avif)$/.test(type)) return null;
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_BYTES) return null;
  const size = dimensions(buffer, type);
  if (size && (size.width < 300 || size.height < 150)) return null;
  return { buffer, type };
}

async function buildThumbnail(key) {
  const cached = cacheRow(key);
  if (cached?.status === 'ok' && cached.file && fs.existsSync(cached.file)) {
    return { file: cached.file, contentType: cached.content_type };
  }
  if (getSettings().cacheModsImages === false) return null;
  if (cached && Date.now() - Date.parse(cached.fetched_at) < 24 * 3600000) return null;

  let urls;
  try { urls = await discover(key); } catch (error) {
    saveRow([key, null, null, null, 'error', error.message, new Date().toISOString()]);
    return null;
  }
  if (!urls.length) {
    saveRow([key, null, null, null, 'none', null, new Date().toISOString()]);
    return null;
  }

  fs.mkdirSync(IMAGE_DIR, { recursive: true });
  let lastError = 'No usable image candidate';
  for (const url of urls) {
    try {
      const image = await download(url);
      if (!image) continue;
      const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' }[image.type];
      const file = path.join(IMAGE_DIR, `${crypto.createHash('sha256').update(key).digest('hex')}.${extension}`);
      fs.writeFileSync(file, image.buffer);
      rememberUrl(key, url);
      saveRow([key, url, file, image.type, 'ok', null, new Date().toISOString()]);
      return { file, contentType: image.type };
    } catch (error) { lastError = error.message; }
  }
  saveRow([key, urls[0], null, null, 'error', lastError, new Date().toISOString()]);
  return null;
}

export async function getThumbnail(key) {
  if (!inFlight.has(key)) {
    const promise = buildThumbnail(key).finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
  }
  return inFlight.get(key);
}
