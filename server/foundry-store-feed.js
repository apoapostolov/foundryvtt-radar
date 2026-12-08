import {
  listStoreProducts,
  saveStoreProduct,
  setStoreProductPrice,
  storeProductExists,
  storeProductStats,
  storeProductsNeedingPrice,
} from './db.js';

const CATALOG_URL = 'https://www.foundryvtt.store/api/v1/static/catalog';
const PRODUCT_LIMIT = Math.min(Number(process.env.RADAR_STORE_PRODUCT_LIMIT) || 300, 1500);
const CONCURRENCY = Math.min(Number(process.env.RADAR_STORE_CONCURRENCY) || 5, 24);
const FETCH_HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36' };

async function mapLimit(items, limit, task) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      try { results[index] = await task(items[index]); }
      catch { results[index] = null; }
    }
  });
  await Promise.all(workers);
  return results;
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { ...FETCH_HEADERS, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: { ...FETCH_HEADERS, Accept: 'text/html' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

function parsePrice(html) {
  const offer = html.match(/"offers"\s*:\s*\{[\s\S]{0,300}?"price"\s*:\s*"([0-9.]+)"\s*,\s*"priceCurrency"\s*:\s*"([A-Z]{3})"/);
  if (offer) return { price: Number(offer[1]), currency: offer[2] };
  const cents = html.match(/"price"\s*:\s*(\d+)\s*,\s*"price_eu"/);
  if (cents) return { price: Number(cents[1]) / 100, currency: 'USD' };
  return null;
}

export function products(limit = 200) {
  return { items: listStoreProducts(Math.min(limit, 500)), stats: storeProductStats() };
}

let syncing = false;

export async function syncStoreFeed() {
  if (syncing) return { started: false, reason: 'already-running' };
  syncing = true;
  try {
    const payload = await fetchJson(CATALOG_URL);
    const catalog = payload.data || {};
    const source = Array.isArray(catalog.products?.data) ? catalog.products.data : [];
    const now = new Date().toISOString();
    let newCount = 0;
    for (const product of source.slice(0, PRODUCT_LIMIT)) {
      if (!product.url || !product.name) continue;
      const existed = storeProductExists(`store:${product.name}`);
      saveStoreProduct({
        key: `store:${product.name}`,
        slug: product.name,
        title: product.title || product.name,
        creator: product.creator_name || product.creator || null,
        creatorUrl: product.creator_url || null,
        url: product.url,
        imageUrl: product.cover_url || product.thumb_url || null,
        description: product.description || null,
        systems: JSON.stringify(Array.isArray(product.systems) ? product.systems : []),
        tags: JSON.stringify(Array.isArray(product.tags) ? product.tags : []),
        firstSeenAt: existed ? now : now,
        lastSeenAt: now,
      });
      if (!existed) newCount += 1;
    }

    const needingPrice = storeProductsNeedingPrice(PRODUCT_LIMIT);
    const priced = await mapLimit(needingPrice, CONCURRENCY, async (product) => {
      const html = await fetchText(product.url);
      const parsed = parsePrice(html);
      if (parsed) setStoreProductPrice(product.key, parsed.price, parsed.currency);
      return Boolean(parsed);
    });
    return {
      started: true,
      discovered: source.length,
      stored: Math.min(source.length, PRODUCT_LIMIT),
      new: newCount,
      priced: priced.filter(Boolean).length,
      stats: storeProductStats(),
    };
  } finally {
    syncing = false;
  }
}
