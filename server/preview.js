import { USER_AGENT } from './config.js';
import { getDb, getPreview, savePreview } from './db.js';
import { textOf } from './parse.js';

const SKIP_DESCRIPTION = /^(sign up|log in|subscribe|support me on patreon)/i;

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

function pageTitle(html, fallback) {
  return meta(html, 'og:title') || textOf((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '') || fallback;
}

function readmeText(markdown) {
  const body = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^#+\s*/gm, '')
    .replace(/^\s*[-*]\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  return body.slice(0, 700) || null;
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
  if (cached && Date.now() - Date.parse(cached.fetchedAt) < 24 * 3600000) {
    return { ...cached, cached: true };
  }

  const pkg = getDb().prepare('SELECT name, slug, type, author, version, generation, source_url, description FROM packages WHERE key = ?').get(key);
  if (!pkg) return null;

  const result = {
    key,
    sourceUrl: pkg.source_url || `https://foundryvtt.com/packages/${pkg.slug}`,
    sourceName: 'Foundry catalog',
    title: pkg.name,
    description: pkg.description || null,
    imageUrl: null,
    facts: [],
  };

  const source = pkg.source_url;
  if (source && /^https?:\/\//i.test(source)) {
    try {
      const host = new URL(source).hostname.replace(/^www\./, '');
      result.sourceName = host;
      if (/github\.com/i.test(host)) {
        const match = source.match(/github\.com\/([^/\s]+)\/([^/\s?#]+)/i);
        if (match) {
          try {
            const markdown = await fetchText(`https://github.com/${match[1]}/${match[2]}/raw/HEAD/README.md`, 'text/markdown,text/plain');
            result.description = readmeText(markdown) || result.description;
          } catch { /* fall back to catalog description */ }
        }
      } else {
        const html = await fetchText(source);
        result.title = meta(html, 'og:title') || pageTitle(html, pkg.name);
        result.description = meta(html, 'og:description') || meta(html, 'description') || result.description;
        result.imageUrl = meta(html, 'og:image');
      }
      if (result.description && SKIP_DESCRIPTION.test(result.description)) result.description = null;
    } catch (error) {
      result.facts.push(`Source preview unavailable: ${error.message}`);
    }
  }

  if (pkg.author) result.facts.push(`Author: ${pkg.author}`);
  if (pkg.version) result.facts.push(`Version: ${pkg.version}`);
  if (pkg.generation) result.facts.push(`Foundry v${pkg.generation}`);
  result.description = result.description ? result.description.slice(0, 700) : null;
  savePreview(key, result);
  return { ...result, fetchedAt: new Date().toISOString(), cached: false };
}
