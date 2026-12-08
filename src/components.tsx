import React from 'react';
import { createPortal } from 'react-dom';
import { api } from './api';
import {
  Activity, ArrowUpRight, Bookmark, Clock, ExternalLink, Filter, GitBranch,
  Layers, List, Radio, RefreshCw, Search, Sparkles, Star, Tag, User, X,
  LayoutGrid, EyeOff, Globe2, Box, Images,
} from 'lucide-react';
import type { Detail, FeedEvent, GalleryItem, LocalSystem, Package, Preview, Stats } from './types';

export function relative(iso: string | null): string {
  if (!iso) return 'unknown';
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ${hours % 24}h ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

const TYPE_LABEL: Record<string, string> = { module: 'Module', system: 'System', world: 'World' };
const TYPE_ICON = { module: Box, system: Layers, world: Globe2 };

export function typeIcon(type: string) {
  return TYPE_ICON[type as keyof typeof TYPE_ICON] || Box;
}

function hash(value: string): number {
  let result = 0;
  for (let index = 0; index < value.length; index += 1) result = (result * 31 + value.charCodeAt(index)) >>> 0;
  return result;
}

export function Thumb({ pkg, size = 'card' }: { pkg: Package; size?: 'card' | 'row' }) {
  const [failed, setFailed] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [position, setPosition] = React.useState({ left: 0, top: 0 });
  const closeTimer = React.useRef<number | null>(null);
  const Icon = typeIcon(pkg.type);
  const hue = hash(pkg.slug) % 360;

  const open = (element: HTMLElement) => {
    if (size !== 'row') return;
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    const rect = element.getBoundingClientRect();
    setPosition({
      left: Math.max(12, Math.min(rect.left, window.innerWidth - 400)),
      top: rect.bottom + 10 + 320 > window.innerHeight ? Math.max(12, rect.top - 330) : rect.bottom + 10,
    });
    setPreviewLoading(true);
    api.preview(pkg.key)
      .then(setPreview)
      .catch(() => setPreview(null))
      .finally(() => setPreviewLoading(false));
  };

  const scheduleClose = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setPreview(null), 220);
  };

  React.useEffect(() => () => { if (closeTimer.current) window.clearTimeout(closeTimer.current); }, []);

  return (
    <>
      <div
        className={`thumb ${size}`}
        style={{ '--hue': hue } as React.CSSProperties}
        onMouseEnter={(event) => open(event.currentTarget)}
        onMouseLeave={scheduleClose}
      >
        <div className="thumb-fallback">
          <span>{pkg.name.slice(0, 1).toUpperCase()}</span>
          <Icon size={size === 'row' ? 13 : 22} strokeWidth={1.3} />
        </div>
        {!failed && (
          <img
            src={`/api/thumbnail/${encodeURIComponent(pkg.key)}`}
            alt=""
            loading="lazy"
            className={loaded ? 'shown' : ''}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        )}
      </div>
      {size === 'row' && (preview || previewLoading) && createPortal(
        <div
          className="hover-card"
          style={{ left: position.left, top: position.top }}
          onMouseEnter={() => { if (closeTimer.current) window.clearTimeout(closeTimer.current); }}
          onMouseLeave={scheduleClose}
        >
          {previewLoading && !preview && <p className="muted">Reading source page…</p>}
          {preview && (
            <>
              <div className="hover-head">
                <img src={`/api/thumbnail/${encodeURIComponent(pkg.key)}`} alt="" />
                <div>
                  <span className="hover-source">{preview.sourceName}</span>
                  <h4>{preview.title || pkg.name}</h4>
                </div>
              </div>
              {preview.description && <p>{preview.description}</p>}
              {!!preview.facts.length && <div className="hover-facts">{preview.facts.map((fact) => <span key={fact}>{fact}</span>)}</div>}
              <a href={preview.sourceUrl} target="_blank" rel="noreferrer">Open source page <ExternalLink size={12} /></a>
            </>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

export function Logo() {
  return (
    <div className="logo">
      <div className="logo-mark"><span /><span /><span /><i /></div>
      <div>
        <strong>Foundry Radar</strong>
        <small>package discovery console</small>
      </div>
    </div>
  );
}

export type ViewId = 'radar' | 'new' | 'updated' | 'watchlist' | 'activity' | 'hidden' | 'favorites' | 'updates' | 'local' | 'gallery';

const NAV: { id: ViewId; label: string; icon: typeof Radio }[] = [
  { id: 'radar', label: 'All packages', icon: Radio },
  { id: 'new', label: 'New arrivals', icon: Sparkles },
  { id: 'updated', label: 'Recently updated', icon: Clock },
  { id: 'watchlist', label: 'Watchlist', icon: Star },
  { id: 'favorites', label: 'Favorite systems', icon: Bookmark },
  { id: 'updates', label: 'Updates available', icon: RefreshCw },
  { id: 'local', label: 'Local installation', icon: Layers },
  { id: 'gallery', label: 'Product media', icon: Images },
  { id: 'activity', label: 'Activity feed', icon: Activity },
  { id: 'hidden', label: 'Muted', icon: EyeOff },
];

export function Sidebar({ view, setView, stats, syncing, localSystems, updateCount, galleryItems }: {
  view: ViewId;
  setView: (view: ViewId) => void;
  stats: Stats | null;
  syncing: boolean;
  localSystems: LocalSystem[];
  updateCount: number;
  galleryItems: GalleryItem[];
}) {
  const counts: Partial<Record<ViewId, number>> = {
    new: stats?.newWeek,
    updated: stats?.changedWeek,
    watchlist: stats?.watched,
    activity: stats?.newToday,
    hidden: stats?.muted,
    radar: stats?.total,
    updates: updateCount,
    favorites: localSystems.filter((system) => system.favorite).length,
    gallery: galleryItems.length,
  };
  return (
    <aside className="sidebar">
      <Logo />
      <div className="nav-label">Workspace</div>
      <nav>
        {NAV.map(({ id, label, icon: Icon }) => (
          <button key={id} className={`nav-item ${view === id ? 'active' : ''}`} onClick={() => setView(id)}>
            <Icon size={17} strokeWidth={1.8} />
            <span>{label}</span>
            {counts[id] !== undefined && <em>{counts[id] ?? 0}</em>}
          </button>
        ))}
      </nav>
      {!!localSystems.length && (
        <div className="sidebar-systems">
          <div className="nav-label">Your systems</div>
          {localSystems.filter((system) => system.favorite).map((system) => (
            <button key={system.id} className="system-shortcut" onClick={() => setView('favorites')} title={system.title || system.id}>
              <span className="system-dot" />
              <span>{system.title || system.id}</span>
            </button>
          ))}
        </div>
      )}
      {!!galleryItems.length && (
        <div className="sidebar-media">
          <div className="nav-label">Product media</div>
          <div className="sidebar-media-grid">
            {galleryItems.slice(0, 4).map((item) => (
              <button key={item.src} onClick={() => setView('gallery')} title={item.caption}>
                {item.type === 'video' ? <video src={item.src} muted /> : <img src={item.src} alt={item.caption} />}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="sidebar-foot">
        <div className={`live-dot ${syncing ? 'busy' : ''}`} />
        <span>{syncing ? 'Syncing catalog' : 'Local catalog'}</span>
      </div>
    </aside>
  );
}

export function Metric({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className={`metric ${tone || ''}`}>
      <span className="metric-value">{value.toLocaleString()}</span>
      <span className="metric-label">{label}</span>
    </div>
  );
}

export function FilterBar({ q, setQ, sort, setSort, type, setType, mode, setMode, generation, setGeneration, resultCount, compat, setCompat, system, setSystem }: {
  q: string; setQ: (q: string) => void;
  sort: string; setSort: (sort: string) => void;
  type: string; setType: (type: string) => void;
  mode: 'grid' | 'table'; setMode: (mode: 'grid' | 'table') => void;
  generation: string; setGeneration: (value: string) => void;
  resultCount: number;
  compat: boolean; setCompat: (value: boolean) => void;
  system: string; setSystem: (value: string) => void;
}) {
  return (
    <div className="filterbar">
      <div className="search-wrap">
        <Search size={17} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search packages, authors, descriptions" aria-label="Search packages" />
        <kbd>/</kbd>
      </div>
      <div className="filter-row">
        <div className="chips">
          {['', 'module', 'system', 'world'].map((value) => (
            <button key={value} className={`chip ${type === value ? 'on' : ''}`} onClick={() => setType(value)}>
              {value ? TYPE_LABEL[value] : 'All types'}
            </button>
          ))}
          <button className={`chip ${compat ? 'on' : ''}`} onClick={() => setCompat(!compat)}>Compatible with mine</button>
          {system && <button className="chip on" onClick={() => setSystem('')}>{system} <X size={11} /></button>}
        </div>
        <div className="filter-spacer" />
        <div className="generation">
          <Filter size={14} />
          <select value={generation} onChange={(e) => setGeneration(e.target.value)} aria-label="Foundry version">
            <option value="">All versions</option>
            <option value="14">v14</option>
            <option value="13">v13</option>
            <option value="12">v12</option>
          </select>
        </div>
        <div className="generation">
          <ArrowUpRight size={14} />
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort order">
            <option value="score">Discovery score</option>
            <option value="updated">Last updated</option>
            <option value="seen">First seen</option>
            <option value="changed">Version changed</option>
            <option value="name">Name</option>
            <option value="author">Author</option>
          </select>
        </div>
        <div className="segmented">
          <button className={mode === 'grid' ? 'on' : ''} onClick={() => setMode('grid')} aria-label="Card view"><LayoutGrid size={16} /></button>
          <button className={mode === 'table' ? 'on' : ''} onClick={() => setMode('table')} aria-label="Table view"><List size={16} /></button>
        </div>
      </div>
      <div className="result-count">{resultCount.toLocaleString()} packages in view</div>
    </div>
  );
}

export function PackageCard({ pkg, onOpen, onWatch }: {
  pkg: Package; onOpen: () => void; onWatch: () => void;
}) {
  const Icon = typeIcon(pkg.type);
  return (
    <article className={`pkg-card ${pkg.type} ${pkg.watch ? 'watched' : ''}`} onClick={onOpen}>
      <Thumb pkg={pkg} />
      <div className="card-head">
        <span className={`type-pill ${pkg.type}`}><Icon size={12} /> {TYPE_LABEL[pkg.type]}</span>
        <span className="badges">
          {pkg.isNew && <span className="badge new">NEW</span>}
          {pkg.isChanged && <span className="badge changed">BUMP</span>}
          {!!pkg.installed && <span className="badge installed">INSTALLED</span>}
          {!!pkg.favorite && <span className="badge favorite">FAV</span>}
        </span>
        <button className={`star ${pkg.watch ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); onWatch(); }} aria-label="Toggle watch">
          <Star size={17} fill={pkg.watch ? 'currentColor' : 'none'} />
        </button>
      </div>
      <h3>{pkg.name}</h3>
      <div className="card-author"><User size={13} /> {pkg.author || 'unknown author'}</div>
      <div className="card-tags">
        {pkg.generation && <span className="mini-tag">v{pkg.generation}</span>}
        {(pkg.labels || []).slice(0, 3).map((label) => <span className="mini-tag" key={label}>{label}</span>)}
        {(pkg.userLabels || []).slice(0, 2).map((label) => <span className="mini-tag mine" key={label}>{label}</span>)}
      </div>
      <div className="card-meta">
        <span><GitBranch size={13} /> {pkg.version || 'no version'}</span>
        <span className="fresh"><Clock size={13} /> {relative(pkg.updated_at)}</span>
      </div>
      <div className="score-meter" title="Discovery score"><span style={{ width: `${Math.min(100, pkg.score)}%` }} /></div>
      <div className="card-foot">
        <span>first seen {relative(pkg.first_seen_at)}</span>
        <span className="score-value">{pkg.score}</span>
      </div>
    </article>
  );
}

export function PackageTable({ items, onOpen, onWatch }: {
  items: Package[]; onOpen: (pkg: Package) => void; onWatch: (pkg: Package) => void;
}) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>
          <th>Package</th><th>Type</th><th>Author</th><th>Version</th><th>Updated</th><th>First seen</th><th>Score</th><th />
        </tr></thead>
        <tbody>
          {items.map((pkg) => {
            const Icon = typeIcon(pkg.type);
            return (
              <tr key={pkg.key} onClick={() => onOpen(pkg)}>
                <td className="name-cell"><Thumb pkg={pkg} size="row" /><Icon size={14} className={`row-icon ${pkg.type}`} /> <strong>{pkg.name}</strong>
                  {pkg.isNew && <span className="badge new">NEW</span>}
                  {pkg.isChanged && <span className="badge changed">BUMP</span>}
                  {!!pkg.installed && <span className="badge installed">INSTALLED</span>}
                  {!!pkg.favorite && <span className="badge favorite">FAV</span>}
                </td>
                <td>{TYPE_LABEL[pkg.type]}</td>
                <td>{pkg.author || '-'}</td>
                <td className="mono">{pkg.version || '-'}</td>
                <td className="fresh">{relative(pkg.updated_at)}</td>
                <td>{relative(pkg.first_seen_at)}</td>
                <td className="mono">{pkg.score}</td>
                <td><button className={`star ${pkg.watch ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); onWatch(pkg); }}><Star size={15} fill={pkg.watch ? 'currentColor' : 'none'} /></button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ActivityFeed({ events, onOpen }: { events: FeedEvent[]; onOpen: (key: string) => void }) {
  return (
    <div className="feed">
      {events.map((event) => (
        <button className="feed-row" key={event.id} onClick={() => onOpen(event.package_key)}>
          <span className={`feed-dot ${event.kind}`}>
            {event.kind === 'new' ? <Sparkles size={14} /> : <GitBranch size={14} />}
          </span>
          <span className="feed-body">
            <strong>{event.name || event.package_key}</strong>
            <span>{event.kind === 'new'
              ? `first appeared in the catalog at ${event.payload.version || 'unknown version'}`
              : `version ${event.payload.from || '?'} → ${event.payload.to || '?'}`}</span>
          </span>
          <time>{relative(event.at)}</time>
        </button>
      ))}
    </div>
  );
}

export function DetailDrawer({ pkg, detail, onClose, onPatch, onLoadDetail }: {
  pkg: Package;
  detail: Detail | null;
  onClose: () => void;
  onPatch: (patch: Partial<Package>) => void;
  onLoadDetail: () => void;
}) {
  const [draftLabel, setDraftLabel] = React.useState('');
  const [draftNote, setDraftNote] = React.useState(pkg.note || '');

  React.useEffect(() => {
    setDraftNote(pkg.note || '');
  }, [pkg.key, pkg.note]);

  const addLabel = () => {
    const label = draftLabel.trim().toLowerCase();
    if (label && !pkg.userLabels.includes(label)) onPatch({ userLabels: [...pkg.userLabels, label] });
    setDraftLabel('');
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <span className={`type-pill ${pkg.type}`}>{TYPE_LABEL[pkg.type]}</span>
            <h2>{pkg.name}</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close details"><X size={19} /></button>
        </header>
        <div className="drawer-scroll">
          <div className="drawer-badges">
            {pkg.isNew && <span className="badge new">NEW ARRIVAL</span>}
            {pkg.isChanged && <span className="badge changed">VERSION BUMP</span>}
            {pkg.watch ? <span className="badge watched">WATCHED</span> : null}
          </div>

          <div className="facts">
            <div><small>Version</small><strong className="mono">{pkg.version || '-'}</strong></div>
            <div><small>Updated</small><strong>{relative(pkg.updated_at)}</strong></div>
            <div><small>First seen</small><strong>{relative(pkg.first_seen_at)}</strong></div>
            <div><small>Author</small><strong>{pkg.author || '-'}</strong></div>
          </div>

          <div className="action-row">
            <button className={`action ${pkg.watch ? 'on' : ''}`} onClick={() => onPatch({ watch: pkg.watch ? 0 : 1 })}>
              <Star size={15} fill={pkg.watch ? 'currentColor' : 'none'} /> {pkg.watch ? 'Watching' : 'Watch'}
            </button>
            <button className={`action ${pkg.installed ? 'on' : ''}`} onClick={() => onPatch({ installed: pkg.installed ? 0 : 1 })}>
              <Bookmark size={15} /> {pkg.installed ? 'Installed' : 'Mark installed'}
            </button>
            <button className={`action ${pkg.muted ? 'on' : ''}`} onClick={() => onPatch({ muted: pkg.muted ? 0 : 1 })}>
              <EyeOff size={15} /> {pkg.muted ? 'Muted' : 'Mute'}
            </button>
            {pkg.type === 'system' && (
              <button className={`action ${pkg.favorite ? 'on' : ''}`} onClick={() => onPatch({ favorite: pkg.favorite ? 0 : 1 })}>
                <Bookmark size={15} /> {pkg.favorite ? 'Favorite' : 'Add favorite'}
              </button>
            )}
          </div>

          <section>
            <h4>Your labels</h4>
            <div className="label-row">
              {pkg.userLabels.map((label) => (
                <button key={label} className="mini-tag mine removable" onClick={() => onPatch({ userLabels: pkg.userLabels.filter((value) => value !== label) })}>
                  {label} <X size={11} />
                </button>
              ))}
              <input value={draftLabel} onChange={(e) => setDraftLabel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addLabel(); }} placeholder="add label" />
            </div>
          </section>

          <section>
            <h4>Note</h4>
            <textarea value={draftNote} onChange={(e) => setDraftNote(e.target.value)} onBlur={() => draftNote !== pkg.note && onPatch({ note: draftNote })} placeholder="Why does this package matter to you?" rows={3} />
          </section>

          <section>
            <h4>Links</h4>
            <div className="link-row">
              <a href={pkg.source_url || `https://foundryvtt.com/packages/${pkg.slug}`} target="_blank" rel="noreferrer">Catalog page <ExternalLink size={13} /></a>
              {pkg.manifest_url && <a href={pkg.manifest_url} target="_blank" rel="noreferrer">Manifest <ExternalLink size={13} /></a>}
            </div>
          </section>

          <section>
            <div className="section-head"><h4>Package detail</h4>{!detail && <button onClick={onLoadDetail}>Load from catalog</button>}</div>
            {detail ? (
              <>
                {detail.description && <p className="description">{detail.description}</p>}
                {!!detail.categories?.length && <div className="label-row">{detail.categories.map((category) => <span className="mini-tag" key={category}>{category}</span>)}</div>}
                {!!detail.versions?.length && (
                  <ol className="versions">
                    {detail.versions.slice(0, 8).map((version) => (
                      <li key={version.version}><span className="mono">{version.version}</span><span>{relative(version.createdAt)}</span></li>
                    ))}
                  </ol>
                )}
              </>
            ) : <p className="muted">Description and version history load on demand from the Foundry catalog.</p>}
          </section>
        </div>
      </aside>
    </div>
  );
}

export function EmptyState({ view, onSync }: { view: ViewId; onSync: () => void }) {
  const message: Record<ViewId, string> = {
    radar: 'No packages match this view. Try clearing the search or a filter.',
    new: 'No new packages in this window. Run a sync to refresh the catalog.',
    updated: 'No version changes in this window. Run a sync to refresh the catalog.',
    watchlist: 'Star a package to keep it here.',
    activity: 'No activity recorded yet.',
    hidden: 'Nothing is muted.',
    favorites: 'Favorite a system from its detail panel or from your local installation.',
    updates: 'No local module has a newer catalog version.',
    local: 'No local Foundry installation was detected at the configured data path.',
    gallery: 'No product media found in the repository assets folder or README.',
  };
  return (
    <div className="empty">
      <Radio size={38} strokeWidth={1.2} />
      <p>{message[view]}</p>
      <button onClick={onSync}><RefreshCw size={15} /> Sync now</button>
    </div>
  );
}

export function SyncToast({ syncing, counts }: { syncing: boolean; counts?: Record<string, number> }) {
  if (!syncing && !counts) return null;
  return (
    <div className={`sync-toast ${syncing ? 'busy' : ''}`}>
      <RefreshCw size={15} className={syncing ? 'spin' : ''} />
      <span>{syncing ? 'Scanning the Foundry catalog' : `Catalog refreshed: ${(counts?.total || 0).toLocaleString()} packages`}</span>
    </div>
  );
}

export function SettingsPanel({ settings, onSave, onClose }: {
  settings: Record<string, string | number>;
  onSave: (patch: Record<string, string | number>) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = React.useState(String(settings.sourceMode || 'folder'));
  const [folder, setFolder] = React.useState(String(settings.localDataPath || ''));
  const [remote, setRemote] = React.useState(String(settings.remoteUrl || ''));
  const [test, setTest] = React.useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = React.useState(false);

  const runTest = () => {
    setTesting(true);
    setTest(null);
    api.testLocal(remote)
      .then((result) => setTest({
        ok: result.ok,
        message: result.ok
          ? `Foundry answered on /game (HTTP ${result.status}). Manifest files ${result.manifestsReadable ? 'are readable' : 'were not confirmed'}.`
          : (result.error || 'Connection failed'),
      }))
      .catch((error) => setTest({ ok: false, message: error.message }))
      .finally(() => setTesting(false));
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer settings-drawer" onClick={(e) => e.stopPropagation()}>
        <header><div><h2>Radar settings</h2></div><button className="icon-btn" onClick={onClose}><X size={19} /></button></header>
        <div className="drawer-scroll">
          <p className="muted">The service polls the public Foundry package directory and stores each observed version locally.</p>

          <section>
            <h4>Install source</h4>
            <select value={mode} onChange={(event) => { setMode(event.target.value); onSave({ sourceMode: event.target.value }); }}>
              <option value="folder">Local folder</option>
              <option value="remote">Remote Foundry over HTTP</option>
              <option value="both">Folder and remote together</option>
            </select>
            <p className="muted small">Folder reads system.json and module.json directly. Remote reads the same manifests from a running Foundry server. Both merges the two sources.</p>
          </section>

          {(mode === 'folder' || mode === 'both') && (
            <section>
              <h4>Foundry data folders</h4>
              <input type="text" value={folder} onChange={(e) => setFolder(e.target.value)} onBlur={() => onSave({ localDataPath: folder })} placeholder="C:/FoundryData.14/Data" />
              <p className="muted small">Separate multiple paths with a semicolon or comma.</p>
            </section>
          )}

          {(mode === 'remote' || mode === 'both') && (
            <section>
              <h4>Remote Foundry URL</h4>
              <div className="settings-row">
                <input type="text" value={remote} onChange={(e) => setRemote(e.target.value)} onBlur={() => onSave({ remoteUrl: remote })} placeholder="http://192.168.1.10:30005" />
                <button className="ghost" onClick={runTest} disabled={testing || !remote}>{testing ? 'Testing' : 'Test'}</button>
              </div>
              {test && <p className={`settings-test ${test.ok ? 'ok' : 'bad'}`}>{test.message}</p>}
              <p className="muted small">Use the address and UI port of a constantly running Foundry server.</p>
            </section>
          )}

          {[
            { key: 'syncIntervalMinutes', label: 'Sync interval (minutes)', min: 5, max: 1440 },
            { key: 'newWindowHours', label: 'New arrival window (hours)', min: 1, max: 720 },
            { key: 'changedWindowHours', label: 'Version bump window (hours)', min: 1, max: 720 },
            { key: 'remoteProbeLimit', label: 'Remote probe limit per type', min: 100, max: 20000 },
          ].map((field) => (
            <section key={field.key}>
              <h4>{field.label}</h4>
              <input type="number" min={field.min} max={field.max} defaultValue={String(settings[field.key] ?? '')} onChange={(e) => onSave({ [field.key]: Number(e.target.value) })} />
            </section>
          ))}
          <section><h4>Data location</h4><code>.data/radar.sqlite</code></section>
        </div>
      </aside>
    </div>
  );
}

export function TopBar({ onSync, syncing, onSettings, lastSync }: {
  onSync: () => void; syncing: boolean; onSettings: () => void; lastSync: string | null;
}) {
  return (
    <header className="topbar">
      <div className="crumbs"><span>Catalog</span><span className="sep">/</span><strong>Live discovery</strong></div>
      <div className="top-actions">
        <span className="last-sync">synced {lastSync ? relative(lastSync) : 'never'}</span>
        <button className="ghost" onClick={onSettings}><Tag size={15} /> Settings</button>
        <button className="primary" onClick={onSync} disabled={syncing}><RefreshCw size={15} className={syncing ? 'spin' : ''} /> {syncing ? 'Syncing' : 'Sync now'}</button>
      </div>
    </header>
  );
}
