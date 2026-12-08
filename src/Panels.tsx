import React from 'react';
import { ArrowRight, Check, ExternalLink, Link2, RefreshCw, RotateCcw, Star, Users } from 'lucide-react';
import { relative } from './components';
import type { GalleryItem, LocalSystem, PatreonPost, PatreonStatus, UpdateHistory, UpdateItem, UpdateResult } from './types';

export function UpdatesPanel({ items, history, selected, setSelected, onApply, onRollback, onScan, busy, results }: {
  items: UpdateItem[];
  history: UpdateHistory[];
  selected: Set<string>;
  setSelected: (keys: Set<string>) => void;
  onApply: (keys: string[], dryRun: boolean) => void;
  onRollback: (id: number) => void;
  onScan: () => void;
  busy: boolean;
  results: UpdateResult[];
}) {
  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key); else next.add(key);
    setSelected(next);
  };
  const keys = (all: boolean) => all ? items.filter((item) => !item.remote).map((item) => item.key) : [...selected];

  return (
    <div className="updates-panel">
      <div className="panel updates-head">
        <div>
          <h2>{items.length} local modules have a newer catalog version</h2>
          <span>Updates read the installed manifests under your Foundry data folder. Every applied update keeps a backup.</span>
        </div>
        <div className="update-actions">
          <button className="ghost" onClick={onScan} disabled={busy}><RefreshCw size={15} className={busy ? 'spin' : ''} /> Scan install</button>
          <button className="ghost" onClick={() => onApply(keys(false), true)} disabled={busy || !selected.size}>Preview</button>
          <button className="ghost" onClick={() => onApply(keys(false), false)} disabled={busy || !selected.size}>Update selected</button>
          <button className="primary" onClick={() => onApply(keys(true), false)} disabled={busy || !items.length}>Update all</button>
        </div>
      </div>

      {!!results.length && (
        <div className="panel result-panel">
          {results.map((result) => (
            <div className={`result-row ${result.status}`} key={result.key}>
              <span>{result.status === 'done' ? <Check size={14} /> : <ArrowRight size={14} />}</span>
              <strong>{result.key}</strong>
              <span>{result.fromVersion || '?'} → {result.toVersion || '?'}</span>
              <em>{result.error || result.status}</em>
            </div>
          ))}
        </div>
      )}

      <div className="panel updates-list">
        <div className="updates-columns"><span /><span>Module</span><span>Installed</span><span>Catalog</span><span>Catalog update</span><span /></div>
        {items.length === 0 && <div className="updates-empty">No updates found. Run a local install scan, then check again after a catalog sync.</div>}
        {items.map((item) => (
          <label className="updates-row" key={item.key}>
            <input type="checkbox" checked={selected.has(item.key)} disabled={item.remote} onChange={() => toggle(item.key)} />
            <span className="update-name">{item.name}<small>{item.localId}{item.remote ? ' · remote install' : ''}</small></span>
            <span className="mono old">{item.installedVersion}</span>
            <span className="mono new">{item.catalogVersion}</span>
            <span className="update-time">{relative(item.catalogUpdatedAt)}</span>
            <span className="update-link">{item.sourceUrl && <a href={item.sourceUrl} target="_blank" rel="noreferrer">source</a>}</span>
          </label>
        ))}
      </div>

      {!!history.length && (
        <div className="panel history-panel">
          <div className="panel-head"><h2>Update history</h2><span>Backups are kept so an update can be rolled back</span></div>
          {history.map((entry) => (
            <div className="history-row" key={entry.id}>
              <span className={`history-dot ${entry.status}`} />
              <strong>{entry.package_key}</strong>
              <span>{entry.from_version || '?'} → {entry.to_version || '?'}</span>
              <span>{entry.status}</span>
              <time>{relative(entry.at)}</time>
              {entry.status === 'done' && entry.backup_path && <button onClick={() => onRollback(entry.id)}><RotateCcw size={13} /> Restore</button>}
              {entry.error && <em title={entry.error}>{entry.error.slice(0, 60)}</em>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PatreonPanel({ status, posts, onConnect, onSync, onOpen }: {
  status: PatreonStatus | null;
  posts: PatreonPost[];
  onConnect: () => void;
  onSync: () => void;
  onOpen: (key: string) => void;
}) {
  return (
    <div className="patreon-panel">
      <div className="panel patreon-head">
        <div>
          <h2>{status?.connected ? `Connected as ${status.account?.accountName || 'Patreon account'}` : 'Connect Patreon'}</h2>
          <span>{status?.configured
            ? 'Posts from the creators you support are read on demand. Manifests and zip links become catalog entries with post timestamps.'
            : 'Set PATREON_CLIENT_ID and PATREON_CLIENT_SECRET for the local service, then restart it.'}</span>
        </div>
        <div className="update-actions">
          {!status?.connected && <button className="primary" onClick={onConnect} disabled={!status?.configured}>Connect</button>}
          {status?.connected && <button className="ghost" onClick={onSync}><RefreshCw size={15} /> Sync posts</button>}
        </div>
      </div>
      {!!status?.connected && (
        <div className="panel local-summary">
          <span><strong>{status.campaigns}</strong> creators</span>
          <span><strong>{status.posts}</strong> posts</span>
          <span><strong>{status.withLinks}</strong> with manifest or archive links</span>
        </div>
      )}
      <div className="panel">
        <div className="panel-head"><h2>Posts with package links</h2><span>Ordered by publication time</span></div>
        {!posts.length && <div className="updates-empty">No posts discovered yet. Connect Patreon and sync posts.</div>}
        {posts.map((post) => (
          <div className="patreon-row" key={post.id}>
            <span className="feed-dot"><Users size={14} /></span>
            <span className="feed-body">
              <strong>{post.title || 'Untitled post'}</strong>
              <span>{relative(post.published_at)}{!post.manifest_url && !post.archive_url ? ' · no direct package link' : ''}</span>
              <span className="patreon-links">
                {post.manifest_url && <a href={post.manifest_url} target="_blank" rel="noreferrer"><Link2 size={12} /> manifest</a>}
                {post.archive_url && <a href={post.archive_url} target="_blank" rel="noreferrer"><ExternalLink size={12} /> archive</a>}
                {post.url && <a href={post.url} target="_blank" rel="noreferrer">post</a>}
              </span>
            </span>
            {post.package_key && <button className="ghost" onClick={() => onOpen(post.package_key!)}>Open in catalog</button>}
          </div>
        ))}
      </div>
    </div>
  );
}

export function GalleryPanel({ items }: { items: GalleryItem[] }) {
  const [expanded, setExpanded] = React.useState(false);
  const visible = expanded ? items : items.slice(0, 4);
  const layout = visible.length === 1 ? 'one' : visible.length === 2 ? 'two' : visible.length === 3 ? 'three' : 'four';
  return (
    <div className="gallery-wrap">
      <div className="panel-head">
        <h2>Product media</h2>
        <span>Images and video shipped with the repository, arranged like a chat media group</span>
      </div>
      {!items.length && <div className="updates-empty">No product media found in the repository assets folder or README.</div>}
      <div className={`tg-grid ${layout}`}>
        {visible.map((item, index) => (
          <figure className={`tg-cell ${item.name.startsWith('hero') ? 'hero' : ''}`} key={item.src}>
            {item.type === 'video'
              ? <video src={item.src} controls preload="metadata" />
              : <img src={item.src} alt={item.caption} />}
            <figcaption>{item.caption}</figcaption>
            {index === 3 && items.length > 4 && !expanded && (
              <button className="tg-more" onClick={() => setExpanded(true)}>+{items.length - 4}</button>
            )}
          </figure>
        ))}
      </div>
      {expanded && items.length > 4 && <button className="ghost tg-collapse" onClick={() => setExpanded(false)}>Show first four</button>}
    </div>
  );
}

export function LocalPanel({ dataPath, systems, moduleCount, onFavorite, onScan, onSelect }: {
  dataPath: string;
  systems: LocalSystem[];
  moduleCount: number;
  onFavorite: (id: string, favorite: boolean) => void;
  onScan: () => void;
  onSelect: (id: string) => void;
}) {
  const favorites = systems.filter((system) => system.favorite).length;
  return (
    <div className="local-panel">
      <div className="panel">
        <div className="panel-head">
          <h2>Local Foundry installation</h2>
          <span>{dataPath}</span>
          <button className="ghost" onClick={onScan}><RefreshCw size={14} /> Rescan</button>
        </div>
        <div className="local-summary">
          <span><strong>{systems.length}</strong> systems detected</span>
          <span><strong>{moduleCount}</strong> modules detected</span>
          <span><strong>{favorites}</strong> favorite systems</span>
        </div>
        <div className="local-systems">
          {systems.map((system) => (
            <div className="local-system" key={system.id}>
              <button className={`star ${system.favorite ? 'on' : ''}`} onClick={() => onFavorite(system.id, !system.favorite)} aria-label="Toggle favorite system">
                <Star size={16} fill={system.favorite ? 'currentColor' : 'none'} />
              </button>
              <span className="local-system-title">{system.title || system.id}<small>{system.id} · v{system.version || '?'}</small></span>
              <span className={`local-match ${system.package_key ? '' : 'missing'}`}>{system.package_key ? 'in catalog' : 'not listed'}</span>
              <button className="ghost" onClick={() => onSelect(system.id)}>Show modules <ArrowRight size={13} /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
