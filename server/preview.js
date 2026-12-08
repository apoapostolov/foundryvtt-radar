import { USER_AGENT } from './config.js';
import { getDb, getDetail, getPreview, savePreview } from './db.js';
import { textOf } from './parse.js';

const PREVIEW_VERSION = 4;
const SKIP = /icon|logo|avatar|emoji|badge|pixel|spacer|button|separator|data:|svg|img\.shields\.io|shields\.io|foundryshields\.com/i;
const BOILERPLATE = /^(sign up|log in|subscribe|support me on patreon|get more from|install this module|foundry virtual tabletop)/i;

function meta(html, name) {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${name}["']`, 'i'),
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) return textOf(match[1]) || null;
  }
  return null;
}

function absolute(value, base) {
  if (!value) return null;
  const clean = textOf(value);
  try { return new URL(clean, base).toString(); } catch { return null; }
}

function normalizeDescription(text, title) {
  if (!text) return null;
  const lines = String(text)
    .replace(/\r/g, '')
    .split(/\n+/)
    .map((line) => line
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/^\s*#+\s*/, '')
      .replace(/\s+/g, ' ')
      .trim())
    .filter((line) => line.length > 2 && !BOILERPLATE.test(line));

  const unique = [];
  for (const line of lines) {
    if (title && line.toLowerCase() === title.toLowerCase()) continue;
    if (unique.some((entry) => entry.toLowerCase() === line.toLowerCase())) continue;
    unique.push(line);
  }
  return unique.join(' ').slice(0, 900) || null;
}

function tinyImageTag(tag) {
  const dimension = (name) => {
    const match = tag.match(new RegExp(`${name}\\s*=\\s*["']?(\\d+)`, 'i'));
    return match ? Number(match[1]) : null;
  };
  const width = dimension('width');
  const height = dimension('height');
  return (width !== null && width < 96) || (height !== null && height < 96);
}

function imageDimensions(buffer) {
  if (buffer.length < 30) return null;
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.toString('ascii', 0, 3) === 'GIF') {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset < buffer.length - 9) {
      if (buffer[offset] !== 0xff) { offset += 1; continue; }
      const marker = buffer[offset + 1];
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) };
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const size = buffer.readUInt16BE(offset + 2);
      offset += size + 2;
    }
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buffer.toString('ascii', 12, 16);
    if (chunk === 'VP8X') return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
    if (chunk === 'VP8L') {
      const b1 = buffer[21], b2 = buffer[22], b3 = buffer[23], b4 = buffer[24];
      return { width: 1 + ((b2 & 0x3f) << 8) + b1, height: 1 + ((b4 & 0x0f) << 10) + (b3 << 2) + ((b2 & 0xc0) >> 6) };
    }
    if (chunk === 'VP8 ') return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
  }
  return null;
}

async function imageSize(url) {
  if (!/^https?:\/\//i.test(url)) return null;
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'image/*' }, signal: AbortSignal.timeout(8000) });
  if (!response.ok || !response.body) return null;
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  while (received < 65536) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
    received += value.length;
  }
  await reader.cancel().catch(() => {});
  return imageDimensions(Buffer.concat(chunks));
}

async function rankMedia(items) {
  const measured = await Promise.all(items.map(async (item) => {
    if (item.type !== 'image') return { ...item, area: 0 };
    const size = await imageSize(item.url).catch(() => null);
    return { ...item, width: size?.width, height: size?.height, area: size ? size.width * size.height : 0 };
  }));
  return measured.sort((a, b) => b.area - a.area).map(({ area, ...item }) => item);
}

function mediaFromHtml(html, base) {
  const items = [];
  const add = (value, type, caption) => {
    const url = absolute(value, base);
    if (!url || SKIP.test(url)) return;
    if (items.some((item) => item.url === url)) return;
    items.push({ url, type, caption });
  };
  const cover = meta(html, 'og:image');
  if (cover) add(cover, 'image', 'cover image');
  const article = (html.match(/<article\s+class="primary-content package-description">([\s\S]*?)<\/article>/i) || [])[1] || html;
  for (const match of article.matchAll(/<img\b[^>]+>/gi)) {
    const tag = match[0];
    if (tinyImageTag(tag)) continue;
    const src = (tag.match(/data-src\s*=\s*["']([^"']+)["']/i) || tag.match(/src\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (src) add(src, 'image', textOf((tag.match(/alt\s*=\s*["']([^"']*)["']/i) || [])[1] || '') || 'image');
  }
  for (const match of html.matchAll(/<video\b[^>]+src\s*=\s*["']([^"']+)["']/gi)) add(match[1], 'video', 'video');
  for (const match of html.matchAll(/<source\b[^>]+src\s*=\s*["']([^"']+)["']/gi)) add(match[1], 'video', 'video');
  return items;
}

function mediaFromMarkdown(markdown, base) {
  const items = [];
  for (const match of markdown.matchAll(/!\[([^\]]*)\]\(([^)\s]+)/g)) {
    const url = absolute(match[2], base);
    if (!url || SKIP.test(url) || !/\.(png|jpe?g|webp|gif|mp4|webm)(\?|$)/i.test(url)) continue;
    if (items.some((item) => item.url === url)) continue;
    items.push({ url, type: /\.(mp4|webm)/i.test(url) ? 'video' : 'image', caption: match[1] || 'image' });
  }
  return items;
}

function readmeText(markdown) {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .slice(0, 6000);
}

async function fetchText(url, accept = 'text/html,application/xhtml+xml') {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: accept },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

export async function getPreviewFor(key) {
  const cached = getPreview(key);
  if (cached && cached.previewVersion === PREVIEW_VERSION && Array.isArray(cached.media)
    && Date.now() - Date.parse(cached.fetchedAt) < 24 * 3600000) {
    return { ...cached, cached: true };
  }

  const pkg = getDb().prepare('SELECT name, slug, type, author, version, generation, source_url, description FROM packages WHERE key = ?').get(key);
  if (!pkg) return null;

  const detail = getDetail(key) || {};
  const catalogUrl = `https://foundryvtt.com/packages/${pkg.slug}`;
  const result = {
    key,
    sourceUrl: pkg.source_url || catalogUrl,
    sourceName: 'Foundry catalog',
    title: pkg.name,
    description: normalizeDescription(detail.description || pkg.description, pkg.name),
    imageUrl: null,
    media: [],
    facts: [],
    previewVersion: PREVIEW_VERSION,
  };

  let catalogHtml = '';
  try { catalogHtml = await fetchText(catalogUrl); } catch { /* catalog preview stays partial */ }
  result.media.push(...mediaFromHtml(catalogHtml, catalogUrl));

  const source = pkg.source_url;
  if (source && /^https?:\/\//i.test(source)) {
    try {
      const host = new URL(source).hostname.replace(/^www\./, '');
      result.sourceName = host;
      if (/github\.com/i.test(host)) {
        const match = source.match(/github\.com\/([^/\s]+)\/([^/\s?#]+)/i);
        if (match) {
          const readmeUrl = `https://github.com/${match[1]}/${match[2]}/raw/HEAD/README.md`;
          try {
            const markdown = await fetchText(readmeUrl, 'text/markdown,text/plain');
            const normalized = normalizeDescription(readmeText(markdown), pkg.name);
            if (normalized && normalized.length > (result.description?.length || 0)) result.description = normalized;
            result.media.push(...mediaFromMarkdown(markdown, readmeUrl));
          } catch { /* fall back to catalog description */ }
        }
        const repoHtml = await fetchText(source).catch(() => '');
        result.media.push(...mediaFromHtml(repoHtml, source));
        result.imageUrl = meta(repoHtml, 'og:image');
      } else {
        const html = await fetchText(source);
        result.title = meta(html, 'og:title') || textOf((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '') || pkg.name;
        const sourceDescription = normalizeDescription(meta(html, 'og:description') || meta(html, 'description'), result.title);
        if (sourceDescription && sourceDescription.length > (result.description?.length || 0)) result.description = sourceDescription;
        result.imageUrl = meta(html, 'og:image');
        result.media.push(...mediaFromHtml(html, source));
      }
    } catch (error) {
      result.facts.push(`Source preview unavailable: ${error.message}`);
    }
  }

  const uniqueMedia = [...new Map(result.media.map((item) => [item.url, item])).values()];
  result.media = (await rankMedia(uniqueMedia.slice(0, 12))).slice(0, 6);
  if (!result.media.length) {
    const thumb = getDb().prepare(`SELECT url FROM image_cache WHERE package_key = ? AND status = 'ok' AND url IS NOT NULL`).get(key);
    if (thumb) result.media.push({ url: `/api/thumbnail/${encodeURIComponent(key)}`, type: 'image', caption: 'catalog cover' });
  }
  if (pkg.author) result.facts.push(`Author: ${pkg.author}`);
  if (pkg.version) result.facts.push(`Version: ${pkg.version}`);
  if (pkg.generation) result.facts.push(`Foundry v${pkg.generation}`);
  savePreview(key, result);
  return { ...result, fetchedAt: new Date().toISOString(), cached: false };
}
