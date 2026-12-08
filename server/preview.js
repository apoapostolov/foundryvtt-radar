import { USER_AGENT } from './config.js';
import { getDb, getDetail, getPreview, savePreview } from './db.js';
import { textOf } from './parse.js';

const PREVIEW_VERSION = 3;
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

  result.media = [...new Map(result.media.map((item) => [item.url, item])).values()].slice(0, 6);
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
