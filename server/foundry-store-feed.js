import {
  listStoreProducts,
  saveStoreProduct,
  setStoreProductDetails,
  storeProductExists,
  storeProductStats,
  storeProductsNeedingDetails,
} from './db.js';

const CATALOG_URL = 'https://www.foundryvtt.store/api/v1/static/catalog';
const PRODUCT_LIMIT = Math.min(Number(process.env.RADAR_STORE_PRODUCT_LIMIT) || 100000, 100000);
const DETAIL_BATCH = Math.min(Number(process.env.RADAR_STORE_DETAIL_BATCH) || 500, 5000);
const CONCURRENCY = Math.min(Number(process.env.RADAR_STORE_CONCURRENCY) || 8, 24);
const METADATA_TTL_DAYS = Math.min(Math.max(Number(process.env.RADAR_STORE_METADATA_TTL_DAYS) || 30, 1), 3650);
const DETAIL_RETRY_MS = 60 * 60 * 1000;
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

function decodeEntities(value) {
  return value.replace(/&quot;/g, '"').replace(/&#39;|&#x27;/gi, "'").replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
}

function stringField(html, key) {
  const match = html.match(new RegExp(`"${key}":"(?:\\$D)?([^"\\\\]+)"`));
  const value = match?.[1];
  return value && !value.startsWith('$') ? decodeEntities(value) : null;
}

function numberField(html, key) {
  const match = html.match(new RegExp(`"${key}":(-?\\d+(?:\\.\\d+)?)`));
  return match ? Number(match[1]) : null;
}

function parsePrice(html) {
  const offer = html.match(/"offers"\s*:\s*\{[\s\S]{0,300}?"price"\s*:\s*"([0-9.]+)"\s*,\s*"priceCurrency"\s*:\s*"([A-Z]{3})"/);
  if (offer) return { price: Number(offer[1]), currency: offer[2] };
  const cents = html.match(/"price"\s*:\s*(\d+)\s*,\s*"price_eu"/);
  if (cents) return { price: Number(cents[1]) / 100, currency: 'USD' };
  return null;
}

function parseScreenshots(html) {
  const matches = html.match(/https:\/\/cdn\.foundryvtt\.store\/images\/assets\/[^"\\<>\s]+/g) || [];
  const seen = new Set();
  const screenshots = [];
  for (const raw of matches) {
    const url = raw.replace(/\\\//g, '/').replace(/&amp;/g, '&');
    if (/FoundryCover|Thumbnail/i.test(url) || seen.has(url)) continue;
    seen.add(url);
    screenshots.push(url);
    if (screenshots.length === 12) break;
  }
  return screenshots;
}

function parseProductDetails(sourceHtml) {
  const html = sourceHtml.replace(/\\"/g, '"').replace(/\\\//g, '/');
  const meta = html.match(/<meta name="description" content="([^"]+)"/);
  const description = stringField(html, 'override_description') || (meta ? decodeEntities(meta[1]) : null);
  const summary = stringField(html, 'summary');
  const details = {
    ...(parsePrice(html) || {}),
    priceFetchedAt: new Date().toISOString(),
    updatedAt: stringField(html, 'mds_last_updated'),
    publishedAt: stringField(html, 'initial_publish_date'),
    descriptionFull: description,
    screenshots: parseScreenshots(html),
    summary: summary && summary.length < 500 ? summary : null,
    rating: numberField(html, 'rating'),
    ratingCount: numberField(html, 'rating_count'),
    headerImageUrl: stringField(html, 'header_img'),
  };
  return details;
}

export function products(limit = 300, sort = 'updated', offset = 0) {
  return {
    items: listStoreProducts(Math.min(limit, 5000), sort, Math.max(0, offset)),
    stats: storeProductStats(),
  };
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
        verifiedVersion: product.verified_version || null,
        minimumVersion: product.minimum_version || null,
        maximumVersion: product.maximum_version || null,
      });
      if (!existed) newCount += 1;
    }

    const metadataCutoff = new Date(Date.now() - METADATA_TTL_DAYS * 86400000).toISOString();
    let detailedCount = 0;
    let pricedCount = 0;
    let batches = 0;
    let batch;
    while ((batch = storeProductsNeedingDetails(DETAIL_BATCH, metadataCutoff)) && batch.length) {
      batches += 1;
      const results = await mapLimit(batch, CONCURRENCY, async (product) => {
        try {
          const details = parseProductDetails(await fetchText(product.url));
          setStoreProductDetails(product.key, details);
          return details;
        } catch {
          setStoreProductDetails(product.key, { detailsFetchedAt: new Date(Date.now() + DETAIL_RETRY_MS).toISOString() });
          return null;
        }
      });
      detailedCount += results.filter(Boolean).length;
      pricedCount += results.filter((item) => item?.price !== undefined && item.price !== null).length;
    }
    return {
      started: true,
      discovered: source.length,
      stored: Math.min(source.length, PRODUCT_LIMIT),
      new: newCount,
      detailed: detailedCount,
      priced: pricedCount,
      detailBatches: batches,
      metadataTtlDays: METADATA_TTL_DAYS,
      metadataCutoff,
      stats: storeProductStats(),
    };
  } finally {
    syncing = false;
  }
}
