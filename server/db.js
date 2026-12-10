import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, DB_PATH, DEFAULT_SETTINGS } from './config.js';

let db;

export function openDb() {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS packages (
      key TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      author TEXT,
      author_url TEXT,
      source_url TEXT,
      manifest_url TEXT,
      version TEXT,
      previous_version TEXT,
      generation TEXT,
      labels TEXT NOT NULL DEFAULT '[]',
      description TEXT,
      updated_at TEXT,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      changed_at TEXT,
      absent_since TEXT,
      UNIQUE(type, slug)
    );

    CREATE TABLE IF NOT EXISTS snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      status TEXT NOT NULL DEFAULT 'running',
      counts TEXT,
      errors TEXT
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      package_key TEXT NOT NULL,
      kind TEXT NOT NULL,
      payload TEXT NOT NULL DEFAULT '{}',
      at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_state (
      package_key TEXT PRIMARY KEY,
      watch INTEGER NOT NULL DEFAULT 0,
      muted INTEGER NOT NULL DEFAULT 0,
      installed INTEGER NOT NULL DEFAULT 0,
      favorite INTEGER NOT NULL DEFAULT 0,
      labels TEXT NOT NULL DEFAULT '[]',
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS local_systems (
      id TEXT PRIMARY KEY,
      title TEXT,
      version TEXT,
      package_key TEXT,
      favorite INTEGER NOT NULL DEFAULT 0,
      scanned_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS module_systems (
      package_key TEXT NOT NULL,
      system_id TEXT NOT NULL,
      source TEXT NOT NULL,
      PRIMARY KEY (package_key, system_id)
    );

    CREATE TABLE IF NOT EXISTS local_modules (
      id TEXT PRIMARY KEY,
      title TEXT,
      version TEXT,
      folder TEXT NOT NULL,
      package_key TEXT,
      source TEXT NOT NULL DEFAULT 'folder',
      scanned_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS update_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      package_key TEXT NOT NULL,
      from_version TEXT,
      to_version TEXT,
      manifest_url TEXT,
      download_url TEXT,
      backup_path TEXT,
      status TEXT NOT NULL,
      error TEXT,
      at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS detail_cache (
      package_key TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS patreon_auth (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      access_token TEXT NOT NULL,
      refresh_token TEXT,
      expires_at TEXT,
      account_id TEXT,
      account_name TEXT,
      connected_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS patreon_campaigns (
      id TEXT PRIMARY KEY,
      name TEXT,
      url TEXT,
      description TEXT,
      image_url TEXT,
      image_file TEXT,
      last_post_at TEXT,
      post_total INTEGER,
      last_scanned_at TEXT
    );

    CREATE TABLE IF NOT EXISTS patreon_tiers (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      name TEXT,
      amount_cents INTEGER,
      currency TEXT,
      description TEXT,
      image_url TEXT,
      benefits TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS patreon_posts (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      title TEXT,
      url TEXT,
      published_at TEXT NOT NULL,
      manifest_url TEXT,
      archive_url TEXT,
      package_key TEXT,
      content TEXT,
      attachments TEXT,
      min_cents_pledged_to_view INTEGER,
      classification TEXT,
      classified_at TEXT,
      content_type TEXT,
      content_name TEXT,
      version TEXT,
      is_announcement INTEGER,
      discovered_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS patreon_post_artifacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id TEXT NOT NULL,
      url TEXT NOT NULL,
      name TEXT,
      kind TEXT NOT NULL,
      package_key TEXT,
      package_name TEXT,
      version TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      error TEXT,
      discovered_at TEXT,
      UNIQUE(post_id, url)
    );

    CREATE TABLE IF NOT EXISTS patreon_products (
      id TEXT PRIMARY KEY,
      creator_id TEXT NOT NULL,
      name TEXT NOT NULL,
      product_type TEXT,
      version TEXT,
      last_post_id TEXT,
      last_post_at TEXT,
      master_post_id TEXT,
      master_post_url TEXT,
      payload TEXT,
      discovered_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS preview_cache (
      package_key TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS image_cache (
      package_key TEXT PRIMARY KEY,
      url TEXT,
      file TEXT,
      content_type TEXT,
      status TEXT NOT NULL,
      error TEXT,
      fetched_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      query TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS llm_providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      preset TEXT NOT NULL DEFAULT 'custom',
      base_url TEXT NOT NULL,
      api_key TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS llm_model_cache (
      provider_id INTEGER PRIMARY KEY,
      payload TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS store_products (
      key TEXT PRIMARY KEY,
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      creator TEXT,
      creator_url TEXT,
      url TEXT NOT NULL,
      price REAL,
      currency TEXT,
      image_url TEXT,
      description TEXT,
      systems TEXT,
      tags TEXT,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      price_fetched_at TEXT,
      updated_at TEXT,
      published_at TEXT,
      description_full TEXT,
      screenshots TEXT NOT NULL DEFAULT '[]',
      summary TEXT,
      rating REAL,
      rating_count INTEGER,
      verified_version TEXT,
      minimum_version TEXT,
      maximum_version TEXT,
      header_image_url TEXT,
      details_fetched_at TEXT
    );

    CREATE TABLE IF NOT EXISTS llm_summaries (
      package_key TEXT NOT NULL,
      provider_id INTEGER NOT NULL,
      model TEXT,
      source_hash TEXT NOT NULL,
      summary TEXT NOT NULL,
      generated_at TEXT NOT NULL,
      PRIMARY KEY (package_key, provider_id),
      FOREIGN KEY (provider_id) REFERENCES llm_providers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS llm_reviews (
      review_key TEXT PRIMARY KEY,
      provider_id INTEGER NOT NULL,
      source_hash TEXT NOT NULL,
      summary TEXT NOT NULL,
      generated_at TEXT NOT NULL,
      FOREIGN KEY (provider_id) REFERENCES llm_providers(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_packages_updated ON packages(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_packages_seen ON packages(first_seen_at DESC);
    CREATE INDEX IF NOT EXISTS idx_packages_type ON packages(type);
    CREATE INDEX IF NOT EXISTS idx_events_at ON events(at DESC);
    CREATE INDEX IF NOT EXISTS idx_patreon_posts_published ON patreon_posts(published_at DESC);
  `);

  const stateColumns = db.prepare('PRAGMA table_info(user_state)').all();
  if (!stateColumns.some((column) => column.name === 'favorite')) {
    db.exec('ALTER TABLE user_state ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0');
  }
  const moduleColumns = db.prepare('PRAGMA table_info(local_modules)').all();
  if (!moduleColumns.some((column) => column.name === 'source')) {
    db.exec("ALTER TABLE local_modules ADD COLUMN source TEXT NOT NULL DEFAULT 'folder'");
  }
  const stateColumns2 = db.prepare('PRAGMA table_info(user_state)').all();
  if (!stateColumns2.some((column) => column.name === 'ignore_updates')) {
    db.exec('ALTER TABLE user_state ADD COLUMN ignore_updates INTEGER NOT NULL DEFAULT 0');
  }
  const reviewColumns = db.prepare('PRAGMA table_info(llm_reviews)').all();
  if (reviewColumns.length && !reviewColumns.some((column) => column.name === 'source_hash')) {
    db.exec("ALTER TABLE llm_reviews ADD COLUMN source_hash TEXT NOT NULL DEFAULT ''");
  }
  const llmColumns = db.prepare('PRAGMA table_info(llm_providers)').all();
  if (!llmColumns.some((column) => column.name === 'auth_mode')) {
    db.exec("ALTER TABLE llm_providers ADD COLUMN auth_mode TEXT NOT NULL DEFAULT 'api_key'");
  }
  if (!llmColumns.some((column) => column.name === 'session_id')) {
    db.exec("ALTER TABLE llm_providers ADD COLUMN session_id TEXT NOT NULL DEFAULT ''");
  }
  if (!llmColumns.some((column) => column.name === 'wire_api')) {
    db.exec("ALTER TABLE llm_providers ADD COLUMN wire_api TEXT NOT NULL DEFAULT 'chat'");
  }
  if (!llmColumns.some((column) => column.name === 'token_source')) {
    db.exec("ALTER TABLE llm_providers ADD COLUMN token_source TEXT NOT NULL DEFAULT ''");
  }
  if (!llmColumns.some((column) => column.name === 'oauth_state')) {
    db.exec("ALTER TABLE llm_providers ADD COLUMN oauth_state TEXT NOT NULL DEFAULT ''");
  }
  if (!llmColumns.some((column) => column.name === 'refresh_token')) {
    db.exec("ALTER TABLE llm_providers ADD COLUMN refresh_token TEXT NOT NULL DEFAULT ''");
  }
  if (!llmColumns.some((column) => column.name === 'expires_at')) {
    db.exec("ALTER TABLE llm_providers ADD COLUMN expires_at TEXT");
  }
  const patreonCampaignColumns = db.prepare('PRAGMA table_info(patreon_campaigns)').all();
  for (const [name, type] of Object.entries({ description: 'TEXT', image_url: 'TEXT', image_file: 'TEXT', last_post_at: 'TEXT', post_total: 'INTEGER' })) {
    if (!patreonCampaignColumns.some((column) => column.name === name)) {
      db.exec(`ALTER TABLE patreon_campaigns ADD COLUMN ${name} ${type}`);
    }
  }
  const patreonPostColumns = db.prepare('PRAGMA table_info(patreon_posts)').all();
  const patreonPostMigrations = {
    content: 'TEXT', attachments: 'TEXT', min_cents_pledged_to_view: 'INTEGER', classification: 'TEXT', classified_at: 'TEXT',
    content_type: 'TEXT', content_name: 'TEXT', version: 'TEXT', is_announcement: 'INTEGER',
  };
  for (const [name, type] of Object.entries(patreonPostMigrations)) {
    if (!patreonPostColumns.some((column) => column.name === name)) {
      db.exec(`ALTER TABLE patreon_posts ADD COLUMN ${name} ${type}`);
    }
  }
  const storeColumns = db.prepare('PRAGMA table_info(store_products)').all();
  const storeMigrations = {
    updated_at: 'TEXT', published_at: 'TEXT', description_full: 'TEXT', summary: 'TEXT',
    rating: 'REAL', rating_count: 'INTEGER', verified_version: 'TEXT', minimum_version: 'TEXT',
    maximum_version: 'TEXT', header_image_url: 'TEXT', details_fetched_at: 'TEXT',
  };
  for (const [name, type] of Object.entries(storeMigrations)) {
    if (!storeColumns.some((column) => column.name === name)) {
      db.exec(`ALTER TABLE store_products ADD COLUMN ${name} ${type}`);
    }
  }
  if (!storeColumns.some((column) => column.name === 'screenshots')) {
    db.exec("ALTER TABLE store_products ADD COLUMN screenshots TEXT NOT NULL DEFAULT '[]'");
  }
  db.exec(`UPDATE store_products SET details_fetched_at = COALESCE(details_fetched_at, price_fetched_at)
    WHERE details_fetched_at IS NULL AND (price IS NOT NULL OR updated_at IS NOT NULL)`);

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));
  }
  return db;
}

export function getDb() {
  if (!db) openDb();
  return db;
}

const normalizeKey = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const asJson = (value, fallback) => {
  if (value === null || value === undefined || value === '') return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

export function getSettings() {
  const rows = getDb().prepare('SELECT key, value FROM settings').all();
  return Object.fromEntries(rows.map((r) => [r.key, asJson(r.value, r.value)]));
}

export function setSettings(patch) {
  const stmt = getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [key, value] of Object.entries(patch)) stmt.run(key, JSON.stringify(value));
  return getSettings();
}

export function createSnapshot() {
  const at = new Date().toISOString();
  const info = getDb().prepare('INSERT INTO snapshots (started_at, status) VALUES (?, ?)').run(at, 'running');
  return Number(info.lastInsertRowid);
}

export function finishSnapshot(id, counts, errors, status = 'done') {
  getDb()
    .prepare('UPDATE snapshots SET finished_at = ?, status = ?, counts = ?, errors = ? WHERE id = ?')
    .run(new Date().toISOString(), status, JSON.stringify(counts), JSON.stringify(errors), id);
}

export function listSnapshots(limit = 10) {
  return getDb()
    .prepare('SELECT * FROM snapshots ORDER BY id DESC LIMIT ?')
    .all(limit)
    .map((row) => ({ ...row, counts: asJson(row.counts, {}), errors: asJson(row.errors, []) }));
}

export function upsertPackage(item, now, baseline = false) {
  const db = getDb();
  const existing = db.prepare('SELECT version FROM packages WHERE key = ?').get(item.key);
  const labels = JSON.stringify(item.labels || []);

  if (!existing) {
    const seededAt = baseline ? (item.updatedAt || now) : now;
    db.prepare(`
      INSERT INTO packages (
        key, type, slug, name, author, author_url, source_url, manifest_url,
        version, generation, labels, updated_at, first_seen_at, last_seen_at, changed_at, absent_since
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
    `).run(
      item.key, item.type, item.slug, item.name, item.author, item.authorUrl, item.sourceUrl,
      item.manifest_url || null, item.version, item.generation, labels, item.updatedAt, seededAt, now,
    );
    if (!baseline) {
      db.prepare('INSERT INTO events (package_key, kind, payload, at) VALUES (?, ?, ?, ?)').run(
        item.key, 'new', JSON.stringify({ version: item.version, source: item.sourceUrl }), now,
      );
    }
    return { isNew: !baseline, versionChanged: false, previousVersion: null };
  }

  const versionChanged = existing.version && item.version && existing.version !== item.version;
  db.prepare(`
    UPDATE packages SET
      name = ?, author = ?, author_url = ?, source_url = ?, generation = ?, labels = ?,
      version = ?, previous_version = CASE WHEN ? THEN ? ELSE previous_version END,
      updated_at = ?, last_seen_at = ?, changed_at = CASE WHEN ? THEN ? ELSE changed_at END,
      absent_since = NULL
    WHERE key = ?
  `).run(
    item.name, item.author, item.authorUrl, item.sourceUrl, item.generation, labels,
    item.version, versionChanged ? 1 : 0, versionChanged ? existing.version : null,
    item.updatedAt, now, versionChanged ? 1 : 0, versionChanged ? now : null, item.key,
  );

  if (versionChanged) {
    db.prepare('INSERT INTO events (package_key, kind, payload, at) VALUES (?, ?, ?, ?)').run(
      item.key, 'version', JSON.stringify({ from: existing.version, to: item.version, source: item.sourceUrl }), now,
    );
  }
  return { isNew: false, versionChanged, previousVersion: existing.version };
}

export function markAbsent(keys, now) {
  if (!keys.length) return;
  const stmt = getDb().prepare('UPDATE packages SET absent_since = COALESCE(absent_since, ?) WHERE key = ?');
  for (const key of keys) stmt.run(now, key);
}

export function getPackage(key) {
  const row = getDb().prepare('SELECT * FROM packages WHERE key = ?').get(key);
  if (!row) return null;
  const state = getDb().prepare('SELECT * FROM user_state WHERE package_key = ?').get(key);
  const local = getDb().prepare('SELECT favorite FROM local_systems WHERE package_key = ?').get(key);
  const { updated_at: stateUpdatedAt, ...userState } = state || {};
  return hydrate({ ...row, ...userState, favorite: row.type === 'system' ? (local?.favorite ?? state?.favorite ?? 0) : (state?.favorite ?? 0), user_labels: state?.labels ?? null });
}

function hydrate(row) {
  return {
    ...row,
    labels: asJson(row.labels, []),
    userLabels: asJson(row.user_labels, []),
    watch: row.watch ?? 0,
    muted: row.muted ?? 0,
    installed: row.installed ?? 0,
    favorite: row.favorite ?? 0,
    ignoreUpdates: row.ignore_updates ?? 0,
    note: row.note || '',
  };
}

export function allPackages() {
  return getDb()
    .prepare(`
      SELECT p.*, u.watch, u.muted, u.installed,
        CASE WHEN p.type = 'system' THEN COALESCE((SELECT ls.favorite FROM local_systems ls WHERE ls.package_key = p.key LIMIT 1), u.favorite, 0) ELSE COALESCE(u.favorite, 0) END AS favorite,
        u.ignore_updates, u.labels AS user_labels, u.note
      FROM packages p LEFT JOIN user_state u ON u.package_key = p.key
    `)
    .all()
    .map(hydrate);
}

export function filterPackages(filters = {}) {
  const where = [];
  const params = [];

  if (filters.types?.length) {
    where.push(`p.type IN (${filters.types.map(() => '?').join(',')})`);
    params.push(...filters.types);
  }
  if (filters.q) {
    const like = `%${filters.q.replace(/[%_]/g, '\\$&')}%`;
    where.push('(p.name LIKE ? ESCAPE \'\\\' OR p.author LIKE ? ESCAPE \'\\\' OR p.description LIKE ? ESCAPE \'\\\')');
    params.push(like, like, like);
  }
  if (filters.generation) {
    where.push('p.generation = ?');
    params.push(String(filters.generation));
  }
  if (filters.label) {
    where.push('EXISTS (SELECT 1 FROM json_each(p.labels) WHERE json_each.value = ?)');
    params.push(filters.label);
  }
  if (filters.userLabel) {
    where.push('EXISTS (SELECT 1 FROM json_each(COALESCE(u.labels, \'[]\')) WHERE json_each.value = ?)');
    params.push(filters.userLabel);
  }
  if (filters.watch) where.push('COALESCE(u.watch, 0) = 1');
  if (filters.favorite) where.push("p.type = 'system' AND COALESCE((SELECT ls.favorite FROM local_systems ls WHERE ls.package_key = p.key LIMIT 1), u.favorite, 0) = 1");
  if (filters.compatible) {
    where.push("p.type = 'module' AND EXISTS (SELECT 1 FROM module_systems ms JOIN local_systems ls ON ls.id = ms.system_id WHERE ms.package_key = p.key AND ls.favorite = 1)");
  }
  if (filters.system) {
    where.push("p.type = 'module' AND EXISTS (SELECT 1 FROM module_systems ms WHERE ms.package_key = p.key AND ms.system_id = ?)");
    params.push(filters.system);
  }
  if (filters.muted === true) where.push('COALESCE(u.muted, 0) = 1');
  if (filters.muted === false) where.push('COALESCE(u.muted, 0) = 0');
  if (filters.includeAbsent !== true) where.push('p.absent_since IS NULL');
  if (filters.ignoredUpdates === true) where.push('COALESCE(u.ignore_updates, 0) = 1');
  if (filters.installed === true) where.push('COALESCE(u.installed, 0) = 1');
  if (filters.installed === false) where.push('COALESCE(u.installed, 0) = 0');

  const sql = `
    SELECT p.*, u.watch, u.muted, u.installed,
      CASE WHEN p.type = 'system' THEN COALESCE((SELECT ls.favorite FROM local_systems ls WHERE ls.package_key = p.key LIMIT 1), u.favorite, 0) ELSE COALESCE(u.favorite, 0) END AS favorite,
      u.ignore_updates, u.labels AS user_labels, u.note
    FROM packages p
    LEFT JOIN user_state u ON u.package_key = p.key
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
  `;
  return getDb().prepare(sql).all(...params).map(hydrate);
}

function hydrateEvent(row) {
  const payload = asJson(row.payload, {});
  const reviewable = `${payload.source || ''} ${row.source_url || ''}`;
  return {
    ...row,
    payload,
    hasReview: /github\.com/i.test(reviewable) || Boolean(row.has_post),
  };
}

export function getEvents({ limit = 60, since = null, key = null } = {}) {
  const where = [];
  const params = [];
  if (since) { where.push('e.at > ?'); params.push(since); }
  if (key) { where.push('e.package_key = ?'); params.push(key); }
  const sql = `
    SELECT e.*, p.name, p.type, p.slug, p.source_url,
      EXISTS(SELECT 1 FROM patreon_posts pp WHERE pp.package_key = e.package_key) AS has_post
    FROM events e LEFT JOIN packages p ON p.key = e.package_key
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY e.at DESC, e.id DESC LIMIT ?
  `;
  return getDb().prepare(sql).all(...params, limit).map(hydrateEvent);
}

export function getEventById(id) {
  const row = getDb().prepare(`
    SELECT e.*, p.name, p.type, p.slug, p.source_url,
      EXISTS(SELECT 1 FROM patreon_posts pp WHERE pp.package_key = e.package_key) AS has_post
    FROM events e LEFT JOIN packages p ON p.key = e.package_key
    WHERE e.id = ?
  `).get(id);
  return row ? hydrateEvent(row) : null;
}

function syncLocalSystemFavorite(key, favorite) {
  const db = getDb();
  const target = db.prepare('SELECT * FROM local_systems WHERE package_key = ?').get(key);
  if (!target) return;
  const title = normalizeKey(target.title || target.id);
  const related = db.prepare('SELECT id, package_key FROM local_systems').all().filter((row) => (
    row.package_key === target.package_key || normalizeKey(row.id) === title || row.id === target.id
  ));
  const update = db.prepare('UPDATE local_systems SET favorite = ? WHERE id = ?');
  for (const row of related) update.run(favorite, row.id);
}

export function saveUserState(key, patch) {
  const current = getDb().prepare('SELECT * FROM user_state WHERE package_key = ?').get(key) || {};
  const next = {
    watch: patch.watch === undefined ? (current.watch || 0) : Number(Boolean(patch.watch)),
    muted: patch.muted === undefined ? (current.muted || 0) : Number(Boolean(patch.muted)),
    installed: patch.installed === undefined ? (current.installed || 0) : Number(Boolean(patch.installed)),
    favorite: patch.favorite === undefined ? (current.favorite || 0) : Number(Boolean(patch.favorite)),
    ignoreUpdates: patch.ignoreUpdates === undefined ? (current.ignore_updates || 0) : Number(Boolean(patch.ignoreUpdates)),
    labels: JSON.stringify(patch.labels === undefined
      ? (patch.userLabels === undefined ? asJson(current.labels, []) : patch.userLabels)
      : patch.labels),
    note: patch.note === undefined ? (current.note || '') : String(patch.note),
  };
  getDb()
    .prepare(`
      INSERT INTO user_state (package_key, watch, muted, installed, favorite, ignore_updates, labels, note, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(package_key) DO UPDATE SET
        watch = excluded.watch, muted = excluded.muted, installed = excluded.installed,
        favorite = excluded.favorite, ignore_updates = excluded.ignore_updates,
        labels = excluded.labels, note = excluded.note, updated_at = excluded.updated_at
    `)
    .run(key, next.watch, next.muted, next.installed, next.favorite, next.ignoreUpdates, next.labels, next.note, new Date().toISOString());
  if (patch.favorite !== undefined) {
    const pkg = getDb().prepare('SELECT type FROM packages WHERE key = ?').get(key);
    if (pkg?.type === 'system') syncLocalSystemFavorite(key, next.favorite);
  }
  return getPackage(key);
}

export function getDetail(key) {
  const row = getDb().prepare('SELECT payload, fetched_at FROM detail_cache WHERE package_key = ?').get(key);
  return row ? { ...asJson(row.payload, {}), fetchedAt: row.fetched_at } : null;
}

export function saveDetail(key, payload) {
  getDb()
    .prepare('INSERT INTO detail_cache (package_key, payload, fetched_at) VALUES (?, ?, ?) ON CONFLICT(package_key) DO UPDATE SET payload = json_patch(payload, excluded.payload), fetched_at = excluded.fetched_at')
    .run(key, JSON.stringify(payload), new Date().toISOString());
}

export function listPresets() {
  return getDb().prepare('SELECT * FROM presets ORDER BY id DESC').all();
}

export function addPreset(name, query) {
  const info = getDb()
    .prepare('INSERT INTO presets (name, query, created_at) VALUES (?, ?, ?)')
    .run(name, query, new Date().toISOString());
  return getDb().prepare('SELECT * FROM presets WHERE id = ?').get(Number(info.lastInsertRowid));
}

export function deletePreset(id) {
  getDb().prepare('DELETE FROM presets WHERE id = ?').run(id);
}

export function getPatreonAuth() {
  return getDb().prepare('SELECT * FROM patreon_auth WHERE id = 1').get();
}

export function savePatreonAuth(row) {
  getDb()
    .prepare(`
      INSERT INTO patreon_auth (id, access_token, refresh_token, expires_at, account_id, account_name, connected_at)
      VALUES (1, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        access_token = excluded.access_token, refresh_token = excluded.refresh_token,
        expires_at = excluded.expires_at, account_id = excluded.account_id,
        account_name = excluded.account_name, connected_at = excluded.connected_at
    `)
    .run(row.accessToken, row.refreshToken || null, row.expiresAt || null, row.accountId || null, row.accountName || null, new Date().toISOString());
}

export function clearPatreonAuth() {
  getDb().exec('DELETE FROM patreon_auth');
}

export function savePatreonCampaign(row) {
  getDb()
    .prepare(`
      INSERT INTO patreon_campaigns (id, name, url, description, image_url, image_file, last_post_at, post_total, last_scanned_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name, url = excluded.url,
        description = COALESCE(excluded.description, patreon_campaigns.description),
        image_url = COALESCE(excluded.image_url, patreon_campaigns.image_url),
        image_file = COALESCE(excluded.image_file, patreon_campaigns.image_file),
        last_post_at = COALESCE(excluded.last_post_at, patreon_campaigns.last_post_at),
        post_total = COALESCE(excluded.post_total, patreon_campaigns.post_total),
        last_scanned_at = excluded.last_scanned_at
    `)
    .run(row.id, row.name, row.url, row.description || null, row.imageUrl || null, row.imageFile || null, row.lastPostAt || null, row.postTotal ?? null, row.lastScannedAt);
}

export function getPatreonTiers(campaignId) {
  return getDb().prepare('SELECT * FROM patreon_tiers WHERE campaign_id = ? ORDER BY amount_cents ASC, name COLLATE NOCASE').all(campaignId);
}

export function savePatreonTiers(campaignId, tiers, updatedAt) {
  const db = getDb();
  db.prepare('DELETE FROM patreon_tiers WHERE campaign_id = ?').run(campaignId);
  const insert = db.prepare(`
    INSERT INTO patreon_tiers (id, campaign_id, name, amount_cents, currency, description, image_url, benefits, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const tier of tiers) {
    insert.run(tier.id, campaignId, tier.name, tier.amountCents, tier.currency, tier.description, tier.imageUrl, tier.benefits, updatedAt);
  }
}

export function savePatreonPost(row) {
  getDb()
    .prepare(`
      INSERT INTO patreon_posts (id, campaign_id, title, url, published_at, manifest_url, archive_url, package_key, content, attachments, min_cents_pledged_to_view, discovered_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title, url = excluded.url, published_at = excluded.published_at,
        manifest_url = COALESCE(excluded.manifest_url, patreon_posts.manifest_url),
        archive_url = COALESCE(excluded.archive_url, patreon_posts.archive_url),
        package_key = COALESCE(excluded.package_key, patreon_posts.package_key),
        content = COALESCE(excluded.content, patreon_posts.content),
        attachments = COALESCE(excluded.attachments, patreon_posts.attachments),
        min_cents_pledged_to_view = COALESCE(excluded.min_cents_pledged_to_view, patreon_posts.min_cents_pledged_to_view)
    `)
    .run(row.id, row.campaignId, row.title, row.url, row.publishedAt, row.manifestUrl, row.archiveUrl, row.packageKey, row.content || null, row.attachments ? JSON.stringify(row.attachments) : null, row.minCentsPledgedToView ?? null, row.discoveredAt);
}

export function savePatreonPostArtifacts(postId, artifacts = []) {
  const db = getDb();
  const insert = db.prepare(`
    INSERT INTO patreon_post_artifacts (post_id, url, name, kind, status, discovered_at)
    VALUES (?, ?, ?, ?, 'pending', ?)
    ON CONFLICT(post_id, url) DO UPDATE SET name = COALESCE(excluded.name, patreon_post_artifacts.name)
  `);
  for (const artifact of artifacts) {
    if (!artifact?.url) continue;
    insert.run(postId, artifact.url, artifact.name || null, artifact.kind || 'link', new Date().toISOString());
  }
}

export function getPatreonPostArtifacts(postIds = []) {
  const ids = [...new Set(postIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const placeholders = ids.map(() => '?').join(',');
  const rows = getDb().prepare(`SELECT * FROM patreon_post_artifacts WHERE post_id IN (${placeholders}) ORDER BY id`).all(...ids);
  const byPost = new Map();
  for (const row of rows) {
    if (!byPost.has(row.post_id)) byPost.set(row.post_id, []);
    byPost.get(row.post_id).push(row);
  }
  return byPost;
}

export function getPatreonPostsForArtifactBackfill(limit = 500) {
  return getDb().prepare(`
    SELECT p.* FROM patreon_posts p
    WHERE NOT EXISTS (SELECT 1 FROM patreon_post_artifacts a WHERE a.post_id = p.id)
      AND (p.content IS NOT NULL OR (p.attachments IS NOT NULL AND p.attachments != '[]'))
    ORDER BY p.published_at DESC LIMIT ?
  `).all(Math.max(1, Math.min(1000, Number(limit) || 500)));
}

export function getPendingPatreonArtifacts(limit = 50) {
  return getDb().prepare(`SELECT * FROM patreon_post_artifacts WHERE status = 'pending' ORDER BY id LIMIT ?`).all(Math.max(1, Math.min(500, Number(limit) || 50)));
}

export function updatePatreonPostArtifact(id, patch) {
  const allowed = ['name', 'kind', 'package_key', 'package_name', 'version', 'status', 'error', 'discovered_at'];
  const entries = Object.entries(patch || {}).filter(([key]) => allowed.includes(key));
  if (!entries.length) return;
  const assignments = entries.map(([key]) => `${key} = ?`).join(', ');
  getDb().prepare(`UPDATE patreon_post_artifacts SET ${assignments} WHERE id = ?`).run(...entries.map(([, value]) => value ?? null), id);
}

export function savePatreonPostClassification(id, payload) {
  getDb().prepare(`
    UPDATE patreon_posts SET
      classification = ?, classified_at = ?, content_type = ?, content_name = ?, version = ?, is_announcement = ?
    WHERE id = ?
  `).run(
    JSON.stringify(payload), new Date().toISOString(),
    payload.contentType || null, payload.contentName || null, payload.version || null,
    payload.relevant ? 1 : 0, id,
  );
}

export function getPatreonCreators() {
  return getDb().prepare(`
    SELECT c.*, count(p.id) AS post_count,
      CASE
        WHEN c.last_post_at IS NULL THEN max(p.published_at)
        WHEN max(p.published_at) IS NULL THEN c.last_post_at
        WHEN c.last_post_at > max(p.published_at) THEN c.last_post_at
        ELSE max(p.published_at)
      END AS last_post_at
    FROM patreon_campaigns c
    LEFT JOIN patreon_posts p ON p.campaign_id = c.id
    GROUP BY c.id
    ORDER BY post_count DESC, c.name COLLATE NOCASE
  `).all();
}

export function getPatreonLastPostAt(campaignId) {
  return getDb().prepare('SELECT max(published_at) AS last_post_at FROM patreon_posts WHERE campaign_id = ?').get(campaignId).last_post_at || null;
}

const productId = (creatorId, product, index) => `${creatorId}:${String(product.name || 'product').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `product-${index}`}`;

export function savePatreonProducts(creatorId, products, discoveredAt = new Date().toISOString()) {
  const db = getDb();
  db.prepare('DELETE FROM patreon_products WHERE creator_id = ?').run(creatorId);
  const insert = db.prepare(`
    INSERT INTO patreon_products (id, creator_id, name, product_type, version, last_post_id, last_post_at, master_post_id, master_post_url, payload, discovered_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const [index, product] of products.entries()) {
    insert.run(
      productId(creatorId, product, index), creatorId, product.name,
      product.type || null, product.version || null,
      product.lastPostId || null, product.lastPostAt || null,
      product.masterPostId || null, product.masterPostUrl || null,
      JSON.stringify(product), discoveredAt,
    );
  }
  return getPatreonProductsForCreator(creatorId);
}

export function getPatreonProductsForCreator(creatorId) {
  return getDb().prepare('SELECT * FROM patreon_products WHERE creator_id = ? ORDER BY name COLLATE NOCASE').all(creatorId)
    .map((row) => ({ ...row, payload: asJson(row.payload, null) }));
}

export function getPatreonPostIdsForCreator(campaignId) {
  return new Set(getDb().prepare('SELECT id FROM patreon_posts WHERE campaign_id = ?').all(campaignId).map((row) => row.id));
}

export function getPatreonPostCount() {
  return getDb().prepare('SELECT count(*) c FROM patreon_posts').get().c;
}

export function getPatreonPosts(limit = 100, offset = 0) {
  const rows = getDb().prepare(`
    SELECT p.*, c.name AS campaign_name, c.image_url AS campaign_image_url
    FROM patreon_posts p LEFT JOIN patreon_campaigns c ON c.id = p.campaign_id
    ORDER BY p.published_at DESC LIMIT ? OFFSET ?
  `).all(limit, Math.max(0, Number(offset) || 0));
  const artifacts = getPatreonPostArtifacts(rows.map((row) => row.id));
  return rows.map((row) => ({
    ...row,
    classification: asJson(row.classification, null),
    attachments: asJson(row.attachments, []),
    artifacts: artifacts.get(row.id) || [],
  }));
}

export function getUnclassifiedPatreonPosts(limit = 50) {
  return getDb().prepare('SELECT * FROM patreon_posts WHERE classification IS NULL ORDER BY published_at DESC LIMIT ?').all(limit);
}

export function getPatreonSummary() {
  return {
    campaigns: getDb().prepare('SELECT count(*) c FROM patreon_campaigns').get().c,
    posts: getDb().prepare('SELECT count(*) c FROM patreon_posts').get().c,
    withLinks: getDb().prepare('SELECT count(*) c FROM patreon_posts WHERE manifest_url IS NOT NULL OR archive_url IS NOT NULL').get().c,
    artifacts: getDb().prepare('SELECT count(*) c FROM patreon_post_artifacts').get().c,
  };
}

export function getPreview(key) {
  const row = getDb().prepare('SELECT payload, fetched_at FROM preview_cache WHERE package_key = ?').get(key);
  return row ? { ...asJson(row.payload, {}), fetchedAt: row.fetched_at } : null;
}

export function savePreview(key, payload) {
  getDb()
    .prepare('INSERT INTO preview_cache (package_key, payload, fetched_at) VALUES (?, ?, ?) ON CONFLICT(package_key) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at')
    .run(key, JSON.stringify(payload), new Date().toISOString());
}

export function getLocalSystems() {
  const rows = getDb().prepare('SELECT * FROM local_systems').all();
  const catalog = new Set(getDb().prepare('SELECT key FROM packages').all().map((row) => row.key));
  rows.sort((a, b) => (
    (b.favorite || 0) - (a.favorite || 0)
    || String(a.title || a.id).localeCompare(String(b.title || b.id))
    || Number(catalog.has(b.package_key)) - Number(catalog.has(a.package_key))
    || String(a.id).length - String(b.id).length
  ));
  const titles = new Set();
  const keys = new Set();
  return rows.filter((row) => {
    const title = normalizeKey(row.title || row.id);
    const key = row.package_key ? `pkg:${row.package_key}` : `id:${row.id}`;
    if (titles.has(title) || keys.has(key)) return false;
    titles.add(title);
    keys.add(key);
    return true;
  });
}

export function saveLocalSystem(row) {
  getDb()
    .prepare(`
      INSERT INTO local_systems (id, title, version, package_key, favorite, scanned_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title, version = excluded.version, package_key = excluded.package_key,
        scanned_at = excluded.scanned_at
    `)
    .run(row.id, row.title, row.version, row.packageKey, row.favorite ?? 0, row.scannedAt);
}

export function setLocalSystemFavorite(id, favorite) {
  const db = getDb();
  const target = db.prepare('SELECT * FROM local_systems WHERE id = ?').get(id);
  if (!target) return getLocalSystems();
  const title = normalizeKey(target.title || target.id);
  const related = db.prepare('SELECT id, package_key FROM local_systems').all().filter((row) => (
    row.package_key === target.package_key || normalizeKey(row.id) === title || row.id === id
  ));
  const update = db.prepare('UPDATE local_systems SET favorite = ? WHERE id = ?');
  for (const row of related) update.run(favorite ? 1 : 0, row.id);
  const packageKeys = [...new Set(related.map((row) => row.package_key).filter(Boolean))];
  for (const key of packageKeys) saveUserState(key, { favorite: key === target.package_key && favorite ? 1 : 0 });
  return getLocalSystems();
}

export function setModuleSystems(key, systemIds, source) {
  getDb().prepare('DELETE FROM module_systems WHERE package_key = ?').run(key);
  const statement = getDb().prepare('INSERT OR REPLACE INTO module_systems (package_key, system_id, source) VALUES (?, ?, ?)');
  for (const id of systemIds) statement.run(key, id, source);
}

export function getModuleSystems(key) {
  return getDb().prepare('SELECT system_id, source FROM module_systems WHERE package_key = ?').all(key);
}

export function getLocalSystemViews() {
  const rows = getLocalSystems();
  const packages = new Map(getDb().prepare('SELECT key, name, version, updated_at FROM packages').all().map((row) => [row.key, row]));
  const counts = new Map(getDb().prepare('SELECT system_id, COUNT(*) AS total FROM module_systems GROUP BY system_id').all().map((row) => [row.system_id, row.total]));
  return rows.map((row) => {
    const catalog = row.package_key ? packages.get(row.package_key) : null;
    return {
      ...row,
      catalogName: catalog?.name || null,
      availableVersion: catalog?.version || null,
      availableUpdatedAt: catalog?.updated_at || null,
      moduleCount: counts.get(row.id) || (row.package_key ? counts.get(row.package_key) : 0) || 0,
    };
  });
}

export function getLocalModules() {
  return getDb().prepare('SELECT * FROM local_modules ORDER BY title COLLATE NOCASE').all();
}

export function saveLocalModule(row) {
  getDb()
    .prepare(`
      INSERT INTO local_modules (id, title, version, folder, package_key, source, scanned_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title, version = excluded.version, folder = excluded.folder,
        package_key = excluded.package_key, source = excluded.source, scanned_at = excluded.scanned_at
    `)
    .run(row.id, row.title, row.version, row.folder, row.packageKey, row.source || 'folder', row.scannedAt);
}

export function recordUpdate(row) {
  const db = getDb();
  const at = new Date().toISOString();
  if (row.status === 'done' || row.status === 'installed') {
    const recent = db.prepare(`
      SELECT id FROM update_history
      WHERE package_key = ? AND from_version IS ? AND to_version IS ? AND status = ? AND at >= ?
      ORDER BY id DESC LIMIT 1
    `).get(row.packageKey, row.fromVersion || null, row.toVersion || null, row.status, new Date(Date.now() - 120000).toISOString());
    if (recent) {
      db.prepare('UPDATE update_history SET at = ?, backup_path = COALESCE(?, backup_path) WHERE id = ?')
        .run(at, row.backupPath || null, recent.id);
      return Number(recent.id);
    }
  }
  const info = db.prepare(`
    INSERT INTO update_history (package_key, from_version, to_version, manifest_url, download_url, backup_path, status, error, at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(row.packageKey, row.fromVersion, row.toVersion, row.manifestUrl, row.downloadUrl, row.backupPath, row.status, row.error || null, at);
  return Number(info.lastInsertRowid);
}

export function listUpdateHistory(limit = 30) {
  return getDb().prepare('SELECT * FROM update_history ORDER BY id DESC LIMIT ?').all(limit);
}

export function saveStoreProduct(row) {
  getDb().prepare(`
    INSERT INTO store_products (
      key, slug, title, creator, creator_url, url, image_url, description, systems, tags,
      first_seen_at, last_seen_at, verified_version, minimum_version, maximum_version
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      title = excluded.title, creator = excluded.creator, creator_url = excluded.creator_url,
      url = excluded.url, image_url = COALESCE(excluded.image_url, store_products.image_url),
      description = COALESCE(excluded.description, store_products.description),
      systems = excluded.systems, tags = excluded.tags, last_seen_at = excluded.last_seen_at,
      verified_version = COALESCE(excluded.verified_version, store_products.verified_version),
      minimum_version = COALESCE(excluded.minimum_version, store_products.minimum_version),
      maximum_version = excluded.maximum_version
  `).run(
    row.key, row.slug, row.title, row.creator, row.creatorUrl, row.url, row.imageUrl, row.description,
    row.systems, row.tags, row.firstSeenAt, row.lastSeenAt, row.verifiedVersion || null,
    row.minimumVersion || null, row.maximumVersion || null,
  );
}

export function storeProductExists(key) {
  return Boolean(getDb().prepare('SELECT 1 FROM store_products WHERE key = ?').get(key));
}

export function setStoreProductPrice(key, price, currency) {
  getDb().prepare('UPDATE store_products SET price = ?, currency = ?, price_fetched_at = ? WHERE key = ?')
    .run(price, currency, new Date().toISOString(), key);
}

export function storeProductsNeedingDetails(limit = 200, before = null) {
  const sql = `SELECT key, url FROM store_products
    WHERE details_fetched_at IS NULL OR details_fetched_at < ?
    ORDER BY first_seen_at DESC LIMIT ?`;
  return getDb().prepare(sql).all(before || new Date(0).toISOString(), limit);
}

export function setStoreProductDetails(key, details) {
  const fetchedAt = details.detailsFetchedAt || details.priceFetchedAt || new Date().toISOString();
  getDb().prepare(`
    UPDATE store_products SET
      price = COALESCE(?, price), currency = COALESCE(?, currency), price_fetched_at = COALESCE(?, price_fetched_at),
      updated_at = COALESCE(?, updated_at), published_at = COALESCE(?, published_at),
      description_full = COALESCE(?, description_full), screenshots = COALESCE(?, screenshots),
      summary = COALESCE(?, summary), rating = COALESCE(?, rating), rating_count = COALESCE(?, rating_count),
      header_image_url = COALESCE(?, header_image_url), details_fetched_at = ?
    WHERE key = ?
  `).run(
    details.price ?? null, details.currency ?? null, details.priceFetchedAt ?? null,
    details.updatedAt ?? null, details.publishedAt ?? null, details.descriptionFull ?? null,
    details.screenshots ? JSON.stringify(details.screenshots) : null, details.summary ?? null,
    details.rating ?? null, details.ratingCount ?? null, details.headerImageUrl ?? null,
    fetchedAt, key,
  );
}

export function listStoreProducts(limit = 200, sort = 'updated', offset = 0) {
  const order = sort === 'seen' ? 'first_seen_at DESC'
    : sort === 'price' ? 'price IS NULL, price DESC'
      : 'CASE WHEN updated_at IS NULL THEN 1 ELSE 0 END, COALESCE(updated_at, published_at, last_seen_at) DESC';
  return getDb().prepare(`SELECT * FROM store_products ORDER BY ${order} LIMIT ? OFFSET ?`).all(limit, offset).map((row) => ({
    ...row,
    systems: asJson(row.systems, []),
    tags: asJson(row.tags, []),
    screenshots: asJson(row.screenshots, []),
  }));
}

export function storeProductStats() {
  const row = getDb().prepare('SELECT COUNT(*) AS total, SUM(CASE WHEN price IS NOT NULL THEN 1 ELSE 0 END) AS priced FROM store_products').get();
  return { total: row.total || 0, priced: row.priced || 0 };
}

export function closeDb() {
  if (db) { db.close(); db = undefined; }
}
