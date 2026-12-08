const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
};

export function textOf(fragment = '') {
  return fragment
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code) => {
      const key = code.toLowerCase();
      if (ENTITIES[key]) return ENTITIES[key];
      if (key.startsWith('#x')) return String.fromCodePoint(parseInt(key.slice(2), 16));
      if (key.startsWith('#')) return String.fromCodePoint(parseInt(key.slice(1), 10));
      return whole;
    })
    .replace(/[\u00a0\u202f\u2009]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tagBlocks(html) {
  return [...html.matchAll(/<span\s+class="tag([^"]*)"[^>]*>([\s\S]*?)<\/span>/g)].map((m) => ({
    classes: m[1].trim().split(/\s+/).filter(Boolean),
    html: m[2],
    text: textOf(m[2]),
  }));
}

const UNIT_SECONDS = {
  second: 1,
  minute: 60,
  hour: 3600,
  day: 86400,
  week: 604800,
  month: 2592000,
  year: 31536000,
};

export function parseRelativeTime(text, nowMs = Date.now()) {
  const value = textOf(text).toLowerCase();
  if (!value) return null;
  if (/just now|less than a minute|moments? ago/.test(value)) return new Date(nowMs).toISOString();

  let seconds = 0;
  let matched = false;
  const re = /(\d+)\s*(seconds?|minutes?|hours?|days?|weeks?|months?|years?)/g;
  for (const match of value.matchAll(re)) {
    const unit = match[2].replace(/s$/, '');
    seconds += Number(match[1]) * UNIT_SECONDS[unit];
    matched = true;
  }
  if (!matched) {
    if (/yesterday/.test(value)) seconds = 86400;
    else if (/a minute|an hour|a day|a week|a month|a year/.test(value)) {
      const word = value.match(/a (minute|hour|day|week|month|year)/)[1];
      seconds = UNIT_SECONDS[word];
    } else return null;
  }
  return new Date(nowMs - seconds * 1000).toISOString();
}

function firstHref(fragment) {
  const match = fragment.match(/href\s*=\s*["']?([^"'\s>]+)/i);
  return match ? match[1].trim() : null;
}

export function parseListing(html, type, nowMs = Date.now()) {
  const cards = [...html.matchAll(/<li\s+class="package">([\s\S]*?)<\/li>/g)];
  const items = [];

  for (const cardMatch of cards) {
    const card = cardMatch[1];
    const href = card.match(/href="\/packages\/([^"?#]+)"/);
    if (!href) continue;

    const slug = decodeURIComponent(href[1]);
    const titleMatch = card.match(/<h3\s+class="package-title">([\s\S]*?)<\/h3>/);
    const name = titleMatch ? textOf(titleMatch[1]) : slug;
    const blocks = tagBlocks(card);

    let author = null;
    let authorUrl = null;
    let sourceUrl = null;
    let version = null;
    let generation = null;
    let updatedText = '';
    const labels = [];

    for (const block of blocks) {
      if (block.classes.includes('author')) {
        author = block.text.replace(/^author:\s*/i, '') || null;
        authorUrl = firstHref(block.html);
      } else if (block.classes.includes('install')) {
        sourceUrl = firstHref(block.html);
      } else if (block.classes.includes('version')) {
        version = block.text || null;
      } else if (block.classes.includes('generation')) {
        generation = (block.text.match(/version\s*(\d+)/i) || [])[1] || null;
      } else if (block.classes.includes('updated')) {
        updatedText = block.text;
      } else if (block.classes.includes('zero-ai')) {
        labels.push('zero-ai');
      } else if (block.classes.includes('premium') || block.classes.includes('marketplace')) {
        labels.push('premium');
      }
    }

    items.push({
      key: `${type}:${slug}`,
      type,
      slug,
      name,
      author,
      authorUrl,
      sourceUrl,
      version,
      generation,
      labels,
      updatedText,
      updatedAt: parseRelativeTime(updatedText, nowMs),
      detailUrl: `https://foundryvtt.com/packages/${slug}`,
    });
  }

  return items;
}

export function parseLastPage(html) {
  const last = html.match(/class="button bright last"[^>]*href="\?page=(\d+)"/);
  return last ? Number(last[1]) : 1;
}

export function parseDetail(html, nowMs = Date.now()) {
  const manifest = html.match(/href="([^"]+)"\s+title="Manifest Installation URL"/i);
  const descriptionMatch = html.match(/<article\s+class="primary-content package-description">([\s\S]*?)<\/article>/i);
  let description = descriptionMatch ? textOf(descriptionMatch[1]) : null;
  if (description) description = description.slice(0, 4000);

  const categoryBlocks = [...html.matchAll(/<h2>Categories<\/h2>([\s\S]*?)<\/section>/gi)];
  const categories = categoryBlocks.length
    ? [...categoryBlocks[0][1].matchAll(/title="([^"]+)"/g)].map((m) => m[1])
    : [];

  const generationMatch = html.match(/class="tag generation"[^>]*>([\s\S]*?)<\/span>/i);
  const generationText = generationMatch ? textOf(generationMatch[1]) : null;
  const supportedMatch = html.match(/<h2>Supported Game Systems<\/h2>([\s\S]*?)<\/section>/i);
  const catalogSystems = supportedMatch
    ? [...supportedMatch[1].matchAll(/title="([^"]+)"/g)].map((match) => match[1])
    : [];
  const marketplaceMatch = html.match(/<a[^>]+class="[^"]*marketplace[^"]*"[^>]*>/i)
    || html.match(/<a[^>]+title="[^"]*Purchase[^"]*"[^>]*>/i);
  const purchaseRaw = marketplaceMatch ? (marketplaceMatch[0].match(/href="([^"]+)"/i) || [])[1] || null : null;
  const purchaseUrl = purchaseRaw && /^https?:\/\//i.test(purchaseRaw) ? purchaseRaw : null;

  const versionItems = [...html.matchAll(/<li\s+class="package-version flexrow">([\s\S]*?)<\/li>/g)];
  const versions = versionItems.map((m) => {
    const block = m[1];
    const version = textOf((block.match(/<h4\s+class="package-title">([\s\S]*?)<\/h4>/) || [])[1] || '');
    const createdText = textOf((block.match(/<span\s+class="package-created">([\s\S]*?)<\/span>/) || [])[1] || '');
    return { version: version.replace(/^version\s*/i, ''), createdAt: parseRelativeTime(createdText, nowMs), createdText };
  });

  return { manifestUrl: manifest ? manifest[1] : null, description, categories, versions, generationText, catalogSystems, purchaseUrl };
}

export function capabilityFromCatalog(detail = {}) {
  const text = String(detail.generationText || '');
  const verified = (text.match(/Verified\s+(\d+(?:\.\d+)?)/i) || [])[1] || null;
  const range = text.match(/Versions?\s+(\d+(?:\.\d+)?)\s+(?:to|-)\s+(\d+(?:\.\d+)?)/i);
  const numbers = text.match(/\d+(?:\.\d+)?/g) || [];
  return {
    core: {
      minimum: range ? range[1] : numbers[0] || null,
      maximum: range ? range[2] : null,
      verified,
      source: 'catalog',
    },
    systems: (detail.catalogSystems || []).map((id) => ({ id, source: 'catalog' })),
    requires: [],
    protection: (detail.labels || []).includes('premium') ? 'premium' : 'free',
    directInstall: null,
    purchaseUrl: detail.purchaseUrl || null,
  };
}
