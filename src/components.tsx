import React from 'react';
import { createPortal } from 'react-dom';
import { api } from './api';
import { useCardTitleRows } from './useCardTitleRows';
import {
  Activity, ArrowUpRight, Bookmark, Clock, ExternalLink, Filter, GitBranch, History, Package as PackageIcon,
  Download, Layers, Link2, List, Radio, RefreshCw, Search, Sparkles, Star, Tag, Upload, User, X,
  LayoutGrid, EyeOff, Globe2, Box, Users, Info, Ban, Github, FileText, ShoppingBag, DollarSign, Database,
} from 'lucide-react';
import type {
  BackupFile, CacheStats, CachedSummary, Detail, FeedEvent, GalleryItem, LlmSummary, LocalSystem, Package, PackageReview, Preset, Preview, Stats,
} from './types';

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

const uniqueLabels = (values: string[] | undefined) => [...new Set((values || []).map((value) => value.trim()).filter(Boolean))];
const displayName = (pkg: Package) => String(pkg.name || '').replace(/[\u200b\u200c\u200d\ufeff]/g, '').trim() || pkg.slug || pkg.key;
const genericMedia = (media: { url: string; caption: string }) => /opengraph\.githubassets\.com|github\.githubassets\.com|patreon\.com\/ig\/card-teaser|creator-hero-placeholder/i.test(media.url) || media.caption.toLowerCase() === 'cover image';
const plainSummary = (value: string) => value.replace(/\*\*/g, '').trim();
const summaryParts = (value: string) => {
  const lines = plainSummary(value).split(/\n+/).filter(Boolean);
  return { headline: lines[0] || '', bullets: lines.slice(1) };
};

function mediaTarget(mediaUrl: string, sourceUrl?: string | null): string {
  try {
    const url = new URL(mediaUrl);
    const parts = url.pathname.split('/').filter(Boolean);
    if (url.hostname === 'raw.githubusercontent.com' && parts.length >= 2) {
      return `https://github.com/${parts[0]}/${parts[1]}`;
    }
    if (url.hostname === 'github.com' && /\/(raw|blob)\//i.test(url.pathname)) {
      return `https://github.com/${parts[0]}/${parts[1]}`;
    }
    if (url.hostname === 'gitlab.com' && /\/-\/raw\//i.test(url.pathname)) {
      return `https://gitlab.com/${parts.slice(0, 2).join('/')}`;
    }
  } catch { /* use the source page */ }
  return sourceUrl || mediaUrl;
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

export function ImageLightbox({ imageUrl, sourceUrl, caption, hue = 220, onClose }: {
  imageUrl: string | null; sourceUrl: string; caption: string; hue?: number; onClose: () => void;
}) {
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="Image zoom" onClick={(event) => { event.stopPropagation(); onClose(); }}>
      <button className="lightbox-close icon-btn" onClick={(event) => { event.stopPropagation(); onClose(); }} aria-label="Close image zoom"><X size={20} /></button>
      <div className="lightbox-body" onClick={(event) => event.stopPropagation()}>
        {imageUrl ? <img src={imageUrl} alt={caption} /> : (
          <div className="lightbox-fallback" style={{ '--hue': hue } as React.CSSProperties}>
            <span>{caption.slice(0, 1).toUpperCase()}</span>
            <em>No source image · generated cover</em>
          </div>
        )}
        <div className="lightbox-foot">
          <span>{caption}</span>
          <a href={sourceUrl} target="_blank" rel="noreferrer">Open source page <ExternalLink size={13} /></a>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function Thumb({ pkg, size = 'card', onZoom }: { pkg: Package; size?: 'card' | 'row'; onZoom?: (imageUrl: string | null) => void }) {
  const [failed, setFailed] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const Icon = typeIcon(pkg.type);
  const hue = hash(pkg.slug) % 360;
  const image = pkg.source === 'store' && pkg.image_url ? pkg.image_url : `/api/thumbnail/${encodeURIComponent(pkg.key)}`;
  const canZoom = Boolean(onZoom) && loaded && !failed;
  return (
    <div
      className={`thumb ${size} ${canZoom ? 'zoomable' : ''}`}
      style={{ '--hue': hue } as React.CSSProperties}
      role={canZoom ? 'button' : undefined}
      tabIndex={canZoom ? 0 : undefined}
      aria-label={canZoom ? `Zoom ${displayName(pkg)} image` : undefined}
      onClickCapture={canZoom ? (event) => {
        event.stopPropagation();
        onZoom?.(image);
      } : undefined}
      onKeyDown={canZoom ? (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          onZoom?.(image);
        }
      } : undefined}
    >
      <div className="thumb-fallback">
        <span>{displayName(pkg).slice(0, 1).toUpperCase()}</span>
        <Icon size={size === 'row' ? 13 : 22} strokeWidth={1.3} />
      </div>
      {!failed && (
        <img
          src={image}
          alt=""
          loading="lazy"
          className={loaded ? 'shown' : ''}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          title={canZoom ? 'Open darkroom view' : undefined}
        />
      )}
    </div>
  );
}

export function RowHover({ pkg, position, onClose, onEnter }: {
  pkg: Package;
  position: { left: number; top: number };
  onClose: () => void;
  onEnter: () => void;
}) {
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [summary, setSummary] = React.useState<CachedSummary | null>(null);
  const [detail, setDetail] = React.useState<Detail | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    setLoading(true);
    setPreview(null);
    setSummary(null);
    setDetail(null);
    Promise.all([
      api.preview(pkg.key).catch(() => null),
      api.llmSummary(pkg.key).then((result) => result.summary).catch(() => null),
      api.detail(pkg.key).catch(() => null),
    ]).then(([nextPreview, nextSummary, nextDetail]) => {
      setPreview(nextPreview);
      setSummary(nextSummary);
      setDetail(nextDetail);
    }).finally(() => setLoading(false));
  }, [pkg.key]);
  const hero = preview?.media?.find((media) => media.type === 'image') || (preview?.imageUrl ? { url: preview.imageUrl, caption: 'Cover image', type: 'image' as const } : null);

  return createPortal(
    <div className="hover-card" style={position} onMouseEnter={onEnter} onMouseLeave={onClose}>
      <div className="hover-head">
        <Thumb pkg={pkg} size="row" />
        <div>
          <span className="hover-source">{preview?.sourceName || pkg.type}</span>
          <h4>{preview?.title || pkg.name}</h4>
          <span className="hover-version mono">v{pkg.version || '?'}</span>
        </div>
      </div>
      {loading && !preview && <p className="muted">Reading source page…</p>}
      {hero && <div className="hover-hero"><img src={hero.url} alt={hero.caption} loading="lazy" /></div>}
      {summary && (() => { const parts = summaryParts(summary.summary); return (
        <div className="hover-ai">
          <strong>Description · AI</strong>
          <p className="summary-headline">{parts.headline}</p>
          {!!parts.bullets.length && <ul className="summary-bullets">{parts.bullets.slice(0, 2).map((bullet, index) => <li key={index}>{bullet}</li>)}</ul>}
        </div>
      ); })()}
      {!!detail?.capability && (
        <div className="hover-facts">
          <span>Foundry {detail.capability.core.minimum || '?'}{detail.capability.core.maximum ? ` - ${detail.capability.core.maximum}` : '+'}</span>
          {detail.capability.core.verified && <span>verified {detail.capability.core.verified}</span>}
          {(detail.capability.systems || []).slice(0, 2).map((system) => <span key={system.id}>{system.id}</span>)}
        </div>
      )}
      {!summary && preview?.description && <p>{preview.description}</p>}
      {!!preview?.media?.length && (
        <div className="hover-media">
          {preview.media.map((media) => (
            <a href={mediaTarget(media.url, preview?.sourceUrl)} target="_blank" rel="noreferrer" key={media.url} title={media.caption}>
              {media.type === 'video' ? <video src={media.url} muted preload="metadata" /> : <img src={media.url} alt={media.caption} loading="lazy" />}
              <span>page</span>
            </a>
          ))}
        </div>
      )}
      {!!preview?.facts.length && <div className="hover-facts">{preview.facts.map((fact) => <span key={fact}>{fact}</span>)}</div>}
      <a href={preview?.sourceUrl || `https://foundryvtt.com/packages/${pkg.slug}`} target="_blank" rel="noreferrer">Open source page <ExternalLink size={12} /></a>
    </div>,
    document.body,
  );
}

export function Logo() {
  return (
    <div className="logo">
      <div className="logo-mark logo-with-art"><img src="/media/icon.png" alt="Foundry Sonar" /></div>
      <div>
        <strong>Foundry Sonar</strong>
        <small>package discovery</small>
      </div>
    </div>
  );
}

export type ViewId = 'radar' | 'new' | 'updated' | 'watchlist' | 'activity' | 'hidden' | 'ignored' | 'favorites' | 'updates' | 'history' | 'local' | 'installedModules' | 'gallery' | 'patreonCreators' | 'patreonPosts' | 'store' | 'services' | 'ai' | 'about';

const NAV_GROUPS: { label: string; hidden?: boolean; items: { id: ViewId; label: string; icon: typeof Radio }[] }[] = [
  { label: 'Discover', items: [
    { id: 'radar', label: 'All packages', icon: Radio },
    { id: 'new', label: 'New arrivals', icon: Sparkles },
    { id: 'updated', label: 'Recently updated', icon: Clock },
    { id: 'activity', label: 'Activity feed', icon: Activity },
  ] },
  { label: 'Your Foundry', items: [
    { id: 'watchlist', label: 'Watchlist', icon: Star },
    { id: 'local', label: 'Installed systems', icon: Bookmark },
    { id: 'installedModules', label: 'Installed modules', icon: PackageIcon },
    { id: 'updates', label: 'Updates available', icon: RefreshCw },
    { id: 'history', label: 'Update history', icon: History },
    { id: 'hidden', label: 'Muted packages', icon: EyeOff },
    { id: 'ignored', label: 'Ignored updates', icon: Ban },
  ] },
  { label: 'Sources', items: [
    { id: 'services', label: 'Services', icon: Link2 },
    { id: 'store', label: 'Store feed', icon: ShoppingBag },
    { id: 'patreonCreators', label: 'Patreon creators', icon: Users },
    { id: 'patreonPosts', label: 'Patreon posts', icon: FileText },
  ] },
  { label: 'Learn', hidden: true, items: [
    { id: 'about', label: 'About Sonar', icon: Info },
  ] },
];

export function Sidebar({ view, setView, stats, localSystems, localModuleCount, updateCount, galleryItems, patreonCreatorCount, patreonPostCount, onSelectSystem, onFavoriteSystem }: {
  view: ViewId;
  setView: (view: ViewId) => void;
  stats: Stats | null;
  localSystems: LocalSystem[];
  localModuleCount: number;
  updateCount: number;
  galleryItems: GalleryItem[];
  patreonCreatorCount: number;
  patreonPostCount: string;
  onSelectSystem: (id: string) => void;
  onFavoriteSystem: (id: string, favorite: boolean) => void;
}) {
  const [showSystems, setShowSystems] = React.useState(false);
  const counts: Partial<Record<ViewId, number | string>> = {
    new: stats?.newWeek,
    updated: stats?.changedWeek,
    watchlist: stats?.watched,
    activity: stats?.newToday,
    hidden: stats?.muted,
    ignored: stats?.ignored,
    radar: stats?.total,
    updates: updateCount,
    favorites: localSystems.length,
    local: localSystems.length,
    installedModules: localModuleCount,
    gallery: galleryItems.length,
    patreonCreators: patreonCreatorCount,
    patreonPosts: patreonPostCount,
    store: stats?.storeTotal,
  };
  return (
    <aside className="sidebar">
      <Logo />
      <nav>
        {NAV_GROUPS.filter((group) => !group.hidden).map((group) => (
          <div className="nav-group" key={group.label}>
            <div className="nav-label">{group.label}</div>
            {group.items.map(({ id, label, icon: Icon }) => (
              <button key={id} className={`nav-item ${view === id ? 'active' : ''}`} onClick={() => setView(id)} title={label}>
                <Icon size={17} strokeWidth={1.8} />
                <span>{label}</span>
                {counts[id] !== undefined && <em>{counts[id] ?? 0}</em>}
              </button>
            ))}
          </div>
        ))}
      </nav>
      {!!localSystems.length && (
        <div className="sidebar-systems">
          <button className="systems-toggle" onClick={() => setShowSystems((current) => !current)} aria-expanded={showSystems}>
            <span>Your systems</span><em>{localSystems.length}</em>
          </button>
          {showSystems && localSystems.map((system) => (
            <div className="system-shortcut-row" key={system.id}>
              <button className="system-shortcut" onClick={() => onSelectSystem(system.id)} title={system.title || system.id}>
                <span className={`system-dot ${system.favorite ? 'favorite' : ''}`} />
                <span>{system.title || system.id}</span>
              </button>
              <button
                className={`system-star ${system.favorite ? 'on' : ''}`}
                onClick={() => onFavoriteSystem(system.id, !system.favorite)}
                title={system.favorite ? 'Remove favorite' : 'Add favorite'}
                aria-label={system.favorite ? `Remove ${system.title || system.id} from favorites` : `Favorite ${system.title || system.id}`}
              >
                <Star size={13} fill={system.favorite ? 'currentColor' : 'none'} />
              </button>
            </div>
          ))}
        </div>
      )}
      <footer className="sidebar-footer">
        <span title="Foundry Sonar v0.1.0 · local catalog">{(stats?.total || 0).toLocaleString()} packages · synced {stats?.lastSync ? relative(stats.lastSync.started_at) : 'never'}</span>
        <a href="https://github.com/apoapostolov/foundryvtt-sonar" target="_blank" rel="noreferrer" title="Source repository" aria-label="Source repository"><Github size={14} /></a>
      </footer>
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

export function FilterBar({ q, setQ, sort, setSort, type, setType, source, setSource, mode, setMode, generation, setGeneration, installed, setInstalled, nw, setNw, showNewWindow, compat, setCompat, system, setSystem, presets, searchRef, onSavePreset, onApplyPreset, onDeletePreset }: {
  q: string; setQ: (q: string) => void;
  sort: string; setSort: (sort: string) => void;
  type: string; setType: (type: string) => void;
  source: string; setSource: (value: string) => void;
  mode: 'grid' | 'table'; setMode: (mode: 'grid' | 'table') => void;
  generation: string; setGeneration: (value: string) => void;
  installed: string; setInstalled: (value: string) => void;
  nw: string; setNw: (value: string) => void; showNewWindow: boolean;
  compat: boolean; setCompat: (value: boolean) => void;
  system: string; setSystem: (value: string) => void;
  presets: Preset[];
  searchRef: React.RefObject<HTMLInputElement | null>;
  onSavePreset: (name: string) => void;
  onApplyPreset: (preset: Preset) => void;
  onDeletePreset: (id: number) => void;
}) {
  const [presetName, setPresetName] = React.useState('');
  const [presetId, setPresetId] = React.useState('');
  const selectedPreset = presets.find((preset) => String(preset.id) === presetId) || null;
  return (
    <div className="filterbar">
      <div className="search-wrap">
        <Search size={17} />
        <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search packages, authors, descriptions" aria-label="Search packages" />
        <kbd>/</kbd>
      </div>
      <div className="filter-row">
        <div className="chips">
          {['', 'module', 'system', 'world'].map((value) => (
            <button key={value} className={`chip ${type === value ? 'on' : ''}`} onClick={() => setType(value)}>
              {value ? TYPE_LABEL[value] : 'All types'}
            </button>
          ))}
          <button className={`chip ${compat ? 'on' : ''}`} onClick={() => setCompat(!compat)}>Favorite Systems Only</button>
          {system && <button className="chip on" onClick={() => setSystem('')}>{system} <X size={11} /></button>}
        </div>
        <div className="filter-spacer" />
        <div className="generation">
          <Database size={14} />
          <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Feed source">
            <option value="all">All</option>
            <option value="public">Public Feed</option>
            <option value="store">Store Feed</option>
          </select>
        </div>
        <div className="generation">
          <Download size={14} />
          <select value={installed} onChange={(e) => setInstalled(e.target.value)} aria-label="Install state">
            <option value="">All</option>
            <option value="pending">Pending Update</option>
            <option value="installed">Installed</option>
            <option value="uninstalled">Not Installed</option>
          </select>
        </div>
        {showNewWindow && (
          <div className="generation">
            <Clock size={14} />
            <select value={nw} onChange={(e) => setNw(e.target.value)} aria-label="New arrival window">
              <option value="last">Since last update</option>
              <option value="3d">3d</option>
              <option value="7d">7d</option>
              <option value="14d">14d</option>
              <option value="30d">30days</option>
            </select>
          </div>
        )}
        <div className="generation">
          <Filter size={14} />
          <select value={generation} onChange={(e) => setGeneration(e.target.value)} aria-label="Foundry version">
            <option value="">All versions</option>
            <option value="14">v14</option>
            <option value="13">v13</option>
            <option value="12">v12</option>
            <option value="11">v11</option>
            <option value="15">v15</option>
          </select>
        </div>
        <div className="generation">
          <ArrowUpRight size={14} />
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort order">
            <option value="score">Discovery score</option>
            <option value="post">Patreon post time</option>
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
      <div className="preset-row">
        <input value={presetName} onChange={(event) => { setPresetName(event.target.value); setPresetId(''); }} placeholder="name this view" aria-label="Preset name" />
        <button className="ghost" disabled={!presetName.trim()} onClick={() => { onSavePreset(presetName.trim()); setPresetName(''); }}>Save view</button>
        <label className="preset-label" htmlFor="saved-views">Saved views</label>
        <select id="saved-views" value={presetId} onChange={(event) => setPresetId(event.target.value)} aria-label="Saved views">
          <option value="">Select view</option>
          {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
        </select>
        <button className="ghost" disabled={!selectedPreset} onClick={() => selectedPreset && onApplyPreset(selectedPreset)}>Apply</button>
        <button className="ghost" disabled={!selectedPreset} onClick={() => { if (selectedPreset) { onDeletePreset(selectedPreset.id); setPresetId(''); } }}>Delete</button>
      </div>
    </div>
  );
}

export function CardGrid({ children }: { children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null);
  useCardTitleRows(ref, '.pkg-card', 'h3');
  return <div className="card-grid" ref={ref}>{children}</div>;
}

export function PackageCard({ pkg, onOpen, onWatch, onFavorite }: {
  pkg: Package; onOpen: () => void; onWatch: () => void; onFavorite: () => void;
}) {
  const Icon = typeIcon(pkg.type);
  const starred = pkg.type === 'system' ? Boolean(pkg.favorite) : Boolean(pkg.watch);
  const toggleStar = pkg.type === 'system' ? onFavorite : onWatch;
  const premium = pkg.source === 'store';
  const hasPrice = premium && pkg.price !== null && pkg.price !== undefined;
  const priceLabel = hasPrice ? `${pkg.currency || 'USD'} ${pkg.price!.toFixed(2)}` : '';
  const [zoom, setZoom] = React.useState<{ url: string | null; hue: number } | null>(null);
  return (
    <article className={`pkg-card ${pkg.type} ${pkg.watch ? 'watched' : ''} ${premium ? 'premium' : ''}`} onClick={onOpen}>
      <Thumb pkg={pkg} onZoom={(url) => setZoom({ url, hue: hash(pkg.slug) % 360 })} />
      <div className="card-head">
        <span className={`type-pill ${pkg.type} ${premium ? 'premium' : ''}`}>{premium ? <DollarSign size={12} /> : <Icon size={12} />} {premium ? 'Store' : TYPE_LABEL[pkg.type]}</span>
        <span className="badges">
          {pkg.isNew && <span className="badge new">NEW</span>}
          {pkg.isChanged && <span className="badge changed">UPDATED</span>}
          {!!pkg.installed && <span className="badge installed">INSTALLED</span>}
          {!!pkg.recentPost && <span className="badge patreon">PATREON</span>}
          {!!pkg.ignoreUpdates && <span className="badge ignored">IGNORED</span>}
        </span>
        <button className={`star ${starred ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); toggleStar(); }} aria-label={pkg.type === 'system' ? (starred ? 'Remove from favorites' : 'Add to favorites') : 'Toggle watch'}>
          <Star size={17} fill={starred ? 'currentColor' : 'none'} />
        </button>
      </div>
      <h3 title={displayName(pkg)}>{displayName(pkg)}</h3>
      <div className="card-author"><User size={13} /> {pkg.author || 'unknown author'}</div>
      <div className="card-tags">
        {pkg.generation && <span className="mini-tag">v{pkg.generation}</span>}
        {(() => {
          const catalogLabels = uniqueLabels(pkg.labels).slice(0, 3);
          const mine = uniqueLabels(pkg.userLabels).filter((label) => !catalogLabels.some((value) => value.toLowerCase() === label.toLowerCase())).slice(0, 2);
          return <>
            {catalogLabels.map((label) => <span className="mini-tag" key={label}>{label}</span>)}
            {mine.map((label) => <span className="mini-tag mine" key={label}>{label}</span>)}
          </>;
        })()}
        {hasPrice && <span className="card-price"><DollarSign size={14} /> {priceLabel}</span>}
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
      {zoom && <ImageLightbox
        imageUrl={zoom.url}
        sourceUrl={pkg.source_url || `https://foundryvtt.com/packages/${pkg.slug}`}
        caption={pkg.name}
        hue={zoom.hue}
        onClose={() => setZoom(null)}
      />}
    </article>
  );
}

export function PackageTable({ items, onOpen, onWatch, onFavorite }: {
  items: Package[]; onOpen: (pkg: Package) => void; onWatch: (pkg: Package) => void; onFavorite: (pkg: Package) => void;
}) {
  const [hover, setHover] = React.useState<{ pkg: Package; left: number; top: number } | null>(null);
  const timer = React.useRef<number | null>(null);
  const last = React.useRef({ x: 0, y: 0 });

  React.useEffect(() => {
    const close = () => setHover(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', close);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', close);
    };
  }, []);

  const show = (pkg: Package, event: React.MouseEvent<HTMLElement>) => {
    if (timer.current) window.clearTimeout(timer.current);
    if (hover?.pkg.key === pkg.key && Math.abs(event.clientX - last.current.x) < 12 && Math.abs(event.clientY - last.current.y) < 12) return;
    last.current = { x: event.clientX, y: event.clientY };
    setHover({
      pkg,
      left: Math.max(12, Math.min(event.clientX + 16, window.innerWidth - 480)),
      top: Math.max(12, Math.min(event.clientY + 16, window.innerHeight - 560)),
    });
  };
  const hide = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setHover(null), 200);
  };
  const keep = () => { if (timer.current) window.clearTimeout(timer.current); };

  return (
    <div className="table-wrap">
      <table>
        <thead><tr>
          <th>Package</th><th>Author</th><th>Version</th><th>Updated</th><th>First seen</th><th>Score</th><th />
        </tr></thead>
        <tbody>
          {items.map((pkg) => {
            const Icon = typeIcon(pkg.type);
            const starred = pkg.type === 'system' ? Boolean(pkg.favorite) : Boolean(pkg.watch);
            const toggleStar = pkg.type === 'system' ? onFavorite : onWatch;
            const premium = pkg.source === 'store';
            const hasPrice = premium && pkg.price !== null && pkg.price !== undefined;
            const priceLabel = hasPrice ? `${pkg.currency || 'USD'} ${pkg.price!.toFixed(2)}` : '';
            return (
              <tr
                key={pkg.key}
                tabIndex={0}
                onClick={() => { setHover(null); onOpen(pkg); }}
                onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setHover(null); onOpen(pkg); } }}
              >
                <td className="name-cell" onMouseEnter={(event) => show(pkg, event)} onMouseLeave={hide}><Thumb pkg={pkg} size="row" /><Icon size={14} className={`row-icon ${pkg.type}`} /> <strong title={displayName(pkg)}>{displayName(pkg)}</strong>
                  {pkg.isNew && <span className="badge new">NEW</span>}
                  {pkg.isChanged && <span className="badge changed">UPDATED</span>}
                  {!!pkg.installed && <span className="badge installed">INSTALLED</span>}
                  {!!pkg.recentPost && <span className="badge patreon">PATREON</span>}
                  {!!pkg.ignoreUpdates && <span className="badge ignored">IGNORED</span>}
                  {uniqueLabels(pkg.userLabels).slice(0, 3).map((label) => <span className="mini-tag mine" key={label}>{label}</span>)}
                </td>
                <td>{pkg.author || '-'}</td>
                <td className="mono">{hasPrice ? <span className="row-price"><DollarSign size={11} /> {priceLabel}</span> : (pkg.version || '-')}</td>
                <td className="fresh">{relative(pkg.updated_at)}</td>
                <td>{relative(pkg.first_seen_at)}</td>
                <td className="mono">{pkg.score}</td>
                <td><button className={`star ${starred ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); toggleStar(pkg); }} aria-label={pkg.type === 'system' ? (starred ? 'Remove from favorites' : 'Add to favorites') : 'Toggle watch'}><Star size={15} fill={starred ? 'currentColor' : 'none'} /></button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {hover && (
        <RowHover
          pkg={hover.pkg}
          position={{ left: hover.left, top: hover.top }}
          onClose={() => setHover(null)}
          onEnter={keep}
        />
      )}
    </div>
  );
}

export function ActivityFeed({ events, packages, onOpen, onReview }: { events: FeedEvent[]; packages: Package[]; onOpen: (key: string) => void; onReview: (eventId: number) => void }) {
  const [hover, setHover] = React.useState<{ pkg: Package; left: number; top: number } | null>(null);
  const timer = React.useRef<number | null>(null);
  const last = React.useRef({ x: 0, y: 0 });

  React.useEffect(() => {
    const close = () => setHover(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', close);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', close);
    };
  }, []);

  const show = (event: FeedEvent, mouse: React.MouseEvent<HTMLElement>) => {
    if (timer.current) window.clearTimeout(timer.current);
    const pkg = packages.find((item) => item.key === event.package_key) || {
      key: event.package_key, name: event.name, type: event.type, slug: event.slug,
      version: event.payload.to || event.payload.version || '',
    } as Package;
    if (hover?.pkg.key === pkg.key && Math.abs(mouse.clientX - last.current.x) < 12 && Math.abs(mouse.clientY - last.current.y) < 12) return;
    last.current = { x: mouse.clientX, y: mouse.clientY };
    setHover({
      pkg,
      left: Math.max(12, Math.min(mouse.clientX + 16, window.innerWidth - 480)),
      top: Math.max(12, Math.min(mouse.clientY + 16, window.innerHeight - 560)),
    });
  };
  const hide = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setHover(null), 200);
  };
  const keep = () => { if (timer.current) window.clearTimeout(timer.current); };

  return (
    <div className="feed">
      {events.map((event) => (
        <div
          className="feed-row"
          key={event.id}
          role="button"
          tabIndex={0}
          onClick={() => onOpen(event.package_key)}
          onKeyDown={(keyEvent) => {
            if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
              keyEvent.preventDefault();
              onOpen(event.package_key);
            }
          }}
        >
          <span className={`feed-dot ${event.kind}`}>
            {event.kind === 'new' ? <Sparkles size={14} /> : <GitBranch size={14} />}
          </span>
          <span className="feed-body" onMouseEnter={(mouse) => show(event, mouse)} onMouseLeave={hide}>
            <strong>{event.name || event.package_key}</strong>
            <span>{event.kind === 'new'
              ? `first appeared in the catalog at ${event.payload.version || 'unknown version'}`
              : `version ${event.payload.from || '?'} → ${event.payload.to || '?'}`}</span>
          </span>
          <span className="feed-review-cell">
            {event.hasReview && (
              <button className="ghost feed-review" onClick={(buttonEvent) => { buttonEvent.stopPropagation(); onReview(event.id); }}>
                <FileText size={13} /> What's New
              </button>
            )}
          </span>
          <time>{relative(event.at)}</time>
        </div>
      ))}
      {hover && (
        <RowHover
          pkg={hover.pkg}
          position={{ left: hover.left, top: hover.top }}
          onClose={() => setHover(null)}
          onEnter={keep}
        />
      )}
    </div>
  );
}

function markdownInline(value: string): React.ReactNode[] {
  return value.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*)/g).map((part, index) => {
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) return <a key={index} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>;
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}

export function SimpleMarkdown({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  return (
    <div className="simple-markdown">
      {lines.map((line, index) => {
        const text = line.trim();
        if (!text) return <div className="md-space" key={index} />;
        const heading = text.match(/^(#{1,6})\s+(.*)$/);
        if (heading) return <div className={`md-heading md-h${heading[1].length}`} key={index}>{markdownInline(heading[2])}</div>;
        const bullet = text.match(/^[-*]\s+(.*)$/);
        if (bullet) return <p className="md-bullet" key={index}>• {markdownInline(bullet[1])}</p>;
        return <p key={index}>{markdownInline(text)}</p>;
      })}
    </div>
  );
}

type DrawerTab = 'description' | 'release' | 'changelog' | 'product' | 'patreon';

export function DetailDrawer({ pkg, detail, preview, summary, review, onSummarize, summaryBusy, onClose, onPatch, onLoadDetail, onIndexSystems, onInstall, onUninstall, notice, remoteUrl }: {
  pkg: Package;
  detail: Detail | null;
  preview: Preview | null;
  review: PackageReview | null;
  summary: LlmSummary | CachedSummary | null;
  onSummarize: (force: boolean) => void;
  summaryBusy: boolean;
  onClose: () => void;
  onPatch: (patch: Partial<Package>) => void;
  onLoadDetail: () => void;
  onIndexSystems: () => void;
  onInstall: () => void;
  onUninstall: () => void;
  notice: string | null;
  remoteUrl?: string;
}) {
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const premium = (pkg.labels || []).includes('premium');
  const remoteInstall = Boolean(pkg.installed && pkg.remote);
  const drawerMedia = (preview?.media || []).filter((media) => !genericMedia(media));
  const heroMedia = drawerMedia.find((media) => media.type === 'image') || null;
  const galleryMedia = drawerMedia.filter((media) => media !== heroMedia);
  const [heroFailed, setHeroFailed] = React.useState(false);
  React.useEffect(() => setHeroFailed(false), [pkg.key]);
  const heroHue = hash(pkg.slug) % 360;
  const heroUrl = heroMedia?.url || (heroFailed ? null : `/api/thumbnail/${encodeURIComponent(pkg.key)}`);
  const heroCaption = heroMedia?.caption || (heroFailed ? 'generated cover' : 'catalog cover');
  const protectionLabel = pkg.postAt ? 'PATREON' : 'STORE';
  React.useEffect(() => { closeRef.current?.focus(); }, []);
  const [draftLabel, setDraftLabel] = React.useState('');
  const [draftNote, setDraftNote] = React.useState(pkg.note || '');
  const [zoom, setZoom] = React.useState<{ url: string | null; source: string; caption: string; hue: number } | null>(null);
  const [drawerTab, setDrawerTab] = React.useState<DrawerTab>('description');
  const [descriptionMode, setDescriptionMode] = React.useState<'ai' | 'source'>('ai');
  React.useEffect(() => { setDrawerTab('description'); setDescriptionMode('ai'); }, [pkg.key]);
  const descriptionText = preview?.description || detail?.description || null;
  const descriptionBody = descriptionText
    ? descriptionText.replace(/\r\n/g, '\n').replace(/\n/g, '\n').replace(/<\s*br\s*\/?\s*>/gi, '\n')
    : null;
  const hasDescription = Boolean(summary || descriptionText);
  const gitSource = review?.source === 'github' || review?.source === 'gitlab';
  const tabs: { id: DrawerTab; label: string }[] = [];
  if (hasDescription) tabs.push({ id: 'description', label: 'Description' });
  if (gitSource) tabs.push({ id: 'release', label: 'Release Notes' }, { id: 'changelog', label: 'Changelog' });
  if (review?.source === 'store') tabs.push({ id: 'product', label: 'Product Update' });
  if (review?.source === 'patreon') tabs.push({ id: 'patreon', label: 'Patreon Post' });
  const activeTab = tabs.some((tab) => tab.id === drawerTab) ? drawerTab : tabs[0]?.id;
  const showAiDescription = Boolean(summary) && descriptionMode === 'ai';
  const links = React.useMemo(() => {
    const found: { label: string; url: string }[] = [];
    const add = (label: string, url: string | null | undefined) => {
      if (!url || !/^https?:\/\//i.test(url)) return;
      if (!found.some((item) => item.url === url)) found.push({ label, url });
    };
    add('Foundry catalog', `https://foundryvtt.com/packages/${pkg.slug}`);
    const source = pkg.source_url || '';
    if (/github\.com/i.test(source)) {
      const match = source.match(/github\.com\/([^/\s]+)\/([^/\s?#]+)/i);
      if (match) {
        const repo = `https://github.com/${match[1]}/${match[2].replace(/\.git$/i, '')}`;
        add('GitHub project', repo);
        add('README', `${repo}/blob/HEAD/README.md`);
        add('Releases', `${repo}/releases`);
        add('Issues', `${repo}/issues`);
      }
    } else {
      add(/patreon\.com/i.test(source) ? 'Patreon creator' : 'Source page', source);
    }
    add('Manifest', pkg.manifest_url || detail?.manifestUrl);
    add('Patreon post', detail?.post?.url);
    add('Purchase page', detail?.capability?.purchaseUrl);
    add('Author page', pkg.author_url);
    return found;
  }, [pkg.slug, pkg.source_url, pkg.manifest_url, pkg.author_url, detail?.manifestUrl, detail?.post?.url, detail?.capability?.purchaseUrl]);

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
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`${displayName(pkg)} details`} onClick={(e) => e.stopPropagation()}>
        <header>
          <div className="drawer-top-row">
            <span className={`type-pill ${pkg.type}`}>{TYPE_LABEL[pkg.type]}</span>
            <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label="Close details"><X size={19} /></button>
          </div>
          <div className="drawer-title-row">
            <h2 title={displayName(pkg)}>{displayName(pkg)}</h2>
            {remoteInstall ? (
              <a
                className="drawer-install primary"
                href={remoteUrl ? `${remoteUrl.replace(/\/+$/, '')}/game` : '#'}
                target="_blank"
                rel="noreferrer"
                title="Open the remote Foundry UI to manage this package"
              >Open in Foundry</a>
            ) : (
              <button
                className={`drawer-install ${pkg.installed ? 'uninstall' : 'primary'}`}
                onClick={pkg.installed ? onUninstall : onInstall}
                title={pkg.installed ? `Uninstall from configured Foundry: ${pkg.name}` : `Install into configured Foundry: ${pkg.name}`}
              >
                {pkg.installed ? 'Uninstall' : 'Install'}
              </button>
            )}
          </div>
        </header>
        <div className="drawer-scroll">
          {notice && <p className="notice" role="status">{notice}</p>}
          {remoteInstall && <p className="notice" role="status">This package is installed on a remote Foundry instance. Manage it in the Foundry UI.</p>}
          <div className="drawer-badges">
            {pkg.isNew && <span className="badge new">NEW ARRIVAL</span>}
            {pkg.isChanged && <span className="badge changed">VERSION UPDATED</span>}
            {pkg.watch ? <span className="badge watched">WATCHED</span> : null}
            {premium && <span className={`badge ${pkg.postAt ? 'patreon' : 'store'}`}>{protectionLabel}</span>}
          </div>

          <div className={`drawer-hero ${heroUrl ? '' : 'generated'}`} style={{ '--hue': heroHue } as React.CSSProperties}>
            {heroUrl ? (
              <img
                src={heroUrl}
                alt={heroCaption || pkg.name}
                loading="lazy"
                onError={() => setHeroFailed(true)}
                onClick={() => setZoom({ url: heroUrl, source: mediaTarget(heroUrl, preview?.sourceUrl || pkg.source_url), caption: heroCaption || pkg.name, hue: heroHue })}
              />
            ) : (
              <button
                className="drawer-hero-fallback"
                onClick={() => setZoom({ url: null, source: preview?.sourceUrl || pkg.source_url || `https://foundryvtt.com/packages/${pkg.slug}`, caption: pkg.name, hue: heroHue })}
                aria-label={`Zoom generated cover for ${displayName(pkg)}`}
              >
                <span>{displayName(pkg).slice(0, 1).toUpperCase()}</span>
              </button>
            )}
            <span>{preview?.sourceName || 'Catalog'} · {heroCaption}</span>
          </div>
          {!!galleryMedia.length && (
            <div className="drawer-gallery">
              {galleryMedia.map((media) => (
                <a
                  href={mediaTarget(media.url, preview?.sourceUrl)}
                  target="_blank"
                  rel="noreferrer"
                  key={media.url}
                  title={media.caption}
                  onClick={media.type === 'video' ? undefined : (event) => {
                    event.preventDefault();
                    setZoom({ url: media.url, source: mediaTarget(media.url, preview?.sourceUrl), caption: media.caption || pkg.name, hue: heroHue });
                  }}
                >
                  {media.type === 'video' ? <video src={media.url} muted preload="metadata" /> : <img src={media.url} alt={media.caption} loading="lazy" />}
                </a>
              ))}
            </div>
          )}

          <div className="facts">
            <div><small>Version</small><strong className="mono">{pkg.version || '-'}</strong></div>
            <div><small>Updated</small><strong>{relative(pkg.updated_at)}</strong></div>
            <div><small>First seen</small><strong>{relative(pkg.first_seen_at)}</strong></div>
            <div><small>Author</small><strong>{pkg.author || '-'}</strong></div>
          </div>

          {!!tabs.length && (
            <section className="ai-summary drawer-source-box">
              <div className="review-tabs source-tabs" role="tablist" aria-label="Package information">
                {tabs.map((tab) => (
                  <button key={tab.id} className={activeTab === tab.id ? 'active' : ''} role="tab" aria-selected={activeTab === tab.id} onClick={() => setDrawerTab(tab.id)}>{tab.label}</button>
                ))}
              </div>
              <div className="source-content">
                {activeTab === 'description' && (
                  <div className="review-summary">
                    <button
                      className="review-regenerate-glyph"
                      type="button"
                      disabled={summaryBusy}
                      title={summary ? 'Refresh description' : 'Generate description'}
                      aria-label={summary ? 'Refresh description' : 'Generate description'}
                      onClick={() => onSummarize(Boolean(summary))}
                    >
                      <RefreshCw size={14} className={summaryBusy ? 'spin' : undefined} />
                    </button>
                    <div className="description-heading">
                      <h4>Description{showAiDescription ? ' · AI' : ''}</h4>
                      {summary && (
                        <button
                          className="description-mode-glyph"
                          type="button"
                          disabled={!descriptionBody}
                          title={showAiDescription ? 'Show original description' : 'Show AI description'}
                          aria-label={showAiDescription ? 'Show original description' : 'Show AI description'}
                          onClick={() => setDescriptionMode(showAiDescription ? 'source' : 'ai')}
                        >{showAiDescription ? <FileText size={14} /> : <Sparkles size={14} />}</button>
                      )}
                    </div>
                    {summary && showAiDescription ? (
                      <>
                        <p className="summary-headline">{summaryParts(summary.summary).headline}</p>
                        <ul className="summary-bullets">{summaryParts(summary.summary).bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}</ul>
                        <small>{'providerName' in summary ? `${summary.providerName} · ${summary.model}` : summary.provider.name} · {relative(summary.generatedAt)}</small>
                      </>
                    ) : <SimpleMarkdown content={descriptionBody || ''} />}
                  </div>
                )}
                {activeTab === 'release' && (
                  <div className="source-tab">
                    {review?.releaseUrl && <div className="link-row"><a href={review.releaseUrl} target="_blank" rel="noreferrer">Open release <ExternalLink size={13} /></a></div>}
                    <SimpleMarkdown content={review?.releaseNotes || 'No release notes were found for this version.'} />
                  </div>
                )}
                {activeTab === 'changelog' && (
                  <div className="source-tab">
                    {review?.changelogUrl && <div className="link-row"><a href={review.changelogUrl} target="_blank" rel="noreferrer">Open changelog <ExternalLink size={13} /></a></div>}
                    <SimpleMarkdown content={review?.changelog || 'No changelog was found in the project repository.'} />
                  </div>
                )}
                {activeTab === 'product' && (
                  <div className="source-tab">
                    {review?.productUpdateAt && <small className="muted">Updated {relative(review.productUpdateAt)}</small>}
                    <div className="review-text">{review?.productUpdate || 'No product update description was found.'}</div>
                  </div>
                )}
                {activeTab === 'patreon' && review?.patreonPost && (
                  <div className="source-tab">
                    <div className="section-head">
                      <h4>{review.patreonPost.title}</h4>
                      {review.patreonPost.url && <a href={review.patreonPost.url} target="_blank" rel="noreferrer">Open post <ExternalLink size={13} /></a>}
                    </div>
                    <small className="muted">{relative(review.patreonPost.publishedAt)}</small>
                    {review.patreonPost.content
                      ? <SimpleMarkdown content={review.patreonPost.content} />
                      : <p className="muted">No post text was captured for this product.</p>}
                  </div>
                )}
              </div>
            </section>
          )}

          <div className="action-row">
            <button className={`action ${pkg.watch ? 'on' : ''}`} onClick={() => onPatch({ watch: pkg.watch ? 0 : 1 })}>
              <Star size={15} fill={pkg.watch ? 'currentColor' : 'none'} /> {pkg.watch ? 'Watching' : 'Watch'}
            </button>
            <button className={`action ${pkg.installed ? 'on' : ''}`} onClick={pkg.installed && !remoteInstall ? () => onPatch({ installed: 0 }) : !pkg.installed ? onInstall : undefined} disabled={remoteInstall} title={remoteInstall ? 'Remote installs are managed in the Foundry UI' : undefined}>
              <Bookmark size={15} /> {pkg.installed ? 'Installed' : 'Install'}
            </button>
            <button className={`action muted-action ${pkg.muted ? 'on' : ''}`} onClick={() => onPatch({ muted: pkg.muted ? 0 : 1 })}>
              <EyeOff size={15} /> {pkg.muted ? 'Muted' : 'Mute'}
            </button>
            <button className={`action ignored-action ${pkg.ignoreUpdates ? 'on' : ''}`} onClick={() => onPatch({ ignoreUpdates: pkg.ignoreUpdates ? 0 : 1 })}>
              <RefreshCw size={15} /> {pkg.ignoreUpdates ? 'Ignoring updates' : 'Ignore updates'}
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
              <input value={draftLabel} onChange={(e) => setDraftLabel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addLabel(); }} placeholder="add label" aria-label="Add label" />
              <button className="ghost" onClick={addLabel} disabled={!draftLabel.trim()}>Add</button>
            </div>
          </section>

          <section>
            <h4>Note</h4>
            <textarea value={draftNote} onChange={(e) => setDraftNote(e.target.value)} onBlur={() => draftNote !== pkg.note && onPatch({ note: draftNote })} placeholder="Why does this package matter to you?" rows={3} />
          </section>

          <section>
            <h4>Links</h4>
            <div className="link-grid">
              {links.map((link) => (
                <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
                  {/github\.com/i.test(link.url) ? <Github size={13} />
                    : /patreon\.com/i.test(link.url) ? <Users size={13} />
                      : /manifest|module\.json|system\.json/i.test(link.label) ? <FileText size={13} />
                        : /purchase/i.test(link.label) ? <ShoppingBag size={13} />
                          : <ExternalLink size={13} />}
                  {link.label}
                </a>
              ))}
            </div>
          </section>

          {detail?.capability && (
            <section>
              <h4>Capability</h4>
              <div className="facts compact">
                <div><small>Foundry versions</small><strong>{detail.capability.core.minimum || '?'}
                  {detail.capability.core.maximum ? ` - ${detail.capability.core.maximum}` : '+'}</strong></div>
                <div><small>Verified</small><strong>{detail.capability.core.verified || 'unknown'}</strong></div>
              </div>
              {!!detail.capability.requires.length && (
                <div className="label-row"><span className="mini-tag">requires</span>
                  {detail.capability.requires.map((entry) => <span className="mini-tag" key={entry.id || entry.manifest || ''}>{entry.id || entry.type || 'dependency'}</span>)}
                </div>
              )}
              {detail.capability.purchaseUrl && <div className="link-row"><a href={detail.capability.purchaseUrl} target="_blank" rel="noreferrer">Purchase page <ExternalLink size={13} /></a></div>}
            </section>
          )}

          {pkg.type === 'module' && (
            <section>
              <div className="section-head"><h4>Compatible systems</h4><button onClick={onIndexSystems}>Index from manifest</button></div>
              {!!detail?.systems?.length
                ? <div className="label-row">{detail.systems.map((system) => <span className="mini-tag" key={system.system_id}>{system.system_id}<small> {system.source}</small></span>)}</div>
                : <p className="muted">No system relation recorded yet. Index from the manifest to fill this from the package source.</p>}
            </section>
          )}

          <section>
            <div className="section-head"><h4>Package detail</h4>{!detail && <button onClick={onLoadDetail}>Load from catalog</button>}</div>
            {detail ? (
              <>
                {!summary && detail.description && <p className="description">{detail.description}</p>}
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
        {zoom && <ImageLightbox imageUrl={zoom.url} sourceUrl={zoom.source} caption={zoom.caption} hue={zoom.hue} onClose={() => setZoom(null)} />}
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
    ignored: 'No packages are ignored. Use Ignore in an updates row or the package drawer.',
    favorites: 'No installed systems were detected at the configured Foundry data path.',
    local: 'No installed systems were detected at the configured Foundry data path.',
    installedModules: 'No installed modules were detected at the configured Foundry data path.',
    updates: 'No local module has a newer catalog version.',
    history: 'No updates have been applied yet.',
    gallery: 'No product media found in the repository assets folder or README.',
    patreonCreators: 'Connect Patreon in settings, then sync creators.',
    patreonPosts: 'Connect Patreon in settings, then sync posts.',
    store: 'No store products were captured yet. Sync the public feed.',
    services: 'No service is connected yet.',
    ai: 'No LLM provider yet. Add one in AI setup.',
    about: 'No information is available.',
  };
  return (
    <div className="empty">
      <Radio size={38} strokeWidth={1.2} />
      <p>{message[view]}</p>
      <button onClick={onSync}><RefreshCw size={15} /> Sync now</button>
    </div>
  );
}

const SYNC_STAGES = [
  { key: 'public', label: 'Catalog' },
  { key: 'store', label: 'Store' },
  { key: 'patreon', label: 'Patreon' },
  { key: 'posts', label: 'Posts' },
];

function syncProgress(state: unknown): { width: number; label: string } {
  if (typeof state === 'string' && /^\d+\/\d+$/.test(state)) {
    const [done, total] = state.split('/').map(Number);
    return { width: total ? Math.max(4, Math.round((done / total) * 100)) : 4, label: 'running' };
  }
  if (state === 'done' || state === 'skipped') return { width: 100, label: state };
  if (state === 'error') return { width: 100, label: 'error' };
  if (state === 'running') return { width: 62, label: 'running' };
  if (state === 'queued') return { width: 12, label: 'queued' };
  return { width: 0, label: 'idle' };
}

export function SyncToast({ syncing, counts, onDone }: { syncing: boolean; counts?: Record<string, number | string>; onDone: () => void }) {
  const [leaving, setLeaving] = React.useState(false);
  React.useEffect(() => {
    if (syncing || !counts) return;
    const fade = window.setTimeout(() => setLeaving(true), 12000);
    const done = window.setTimeout(() => { setLeaving(false); onDone(); }, 12400);
    return () => { window.clearTimeout(fade); window.clearTimeout(done); };
  }, [syncing, counts, onDone]);
  if (!syncing && !counts) return null;
  return (
    <div className={`sync-toast ${syncing ? 'busy' : ''} ${leaving ? 'leaving' : ''}`}>
      <div className="sync-toast-head">
        <RefreshCw size={15} className={syncing ? 'spin' : ''} />
        <strong>{syncing ? 'Syncing feeds' : 'Feeds refreshed'}</strong>
      </div>
      <div className="sync-stages">
        {SYNC_STAGES.map((stage) => {
          const progress = syncProgress(counts?.[stage.key]);
          return (
            <div className={`sync-stage ${progress.label}`} key={stage.key}>
              <span>{stage.label}</span>
              <div className="sync-track"><i style={{ width: `${progress.width}%` }} /></div>
              <em>{progress.label}</em>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / (1024 ** index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export function SettingsPanel({ settings, cacheStats, backups, onSave, onImported, onClose }: {
  settings: Record<string, string | number | boolean>;
  cacheStats: CacheStats | null;
  backups: BackupFile[];
  onSave: (patch: Record<string, string | number | boolean>) => void;
  onImported: () => void;
  onClose: () => void;
}) {
  const [mode, setMode] = React.useState(String(settings.sourceMode || 'folder'));
  const [folder, setFolder] = React.useState(String(settings.localDataPath || ''));
  const [remote, setRemote] = React.useState(String(settings.remoteUrl || ''));
  const [test, setTest] = React.useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = React.useState(false);
  const [backupBusy, setBackupBusy] = React.useState(false);
  const [backupMessage, setBackupMessage] = React.useState<string | null>(null);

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

  const exportData = () => {
    setBackupBusy(true);
    setBackupMessage(null);
    api.exportBackup()
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `foundry-sonar-${new Date().toISOString().slice(0, 10)}.sqlite`;
        anchor.click();
        URL.revokeObjectURL(url);
        setBackupMessage('Export downloaded.');
      })
      .catch((error) => setBackupMessage(error.message))
      .finally(() => setBackupBusy(false));
  };

  const importData = (file: File | undefined) => {
    if (!file) return;
    setBackupBusy(true);
    setBackupMessage(null);
    api.importBackup(file)
      .then(() => { setBackupMessage('Import completed. A backup of the previous database was saved.'); onImported(); })
      .catch((error) => setBackupMessage(error.message))
      .finally(() => setBackupBusy(false));
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer settings-drawer" onClick={(e) => e.stopPropagation()}>
        <header><div><h2>Sonar settings</h2></div><button className="icon-btn" onClick={onClose}><X size={19} /></button></header>
        <div className="drawer-scroll">
          <section>
            <h4>Install source</h4>
            <select value={mode} onChange={(event) => { setMode(event.target.value); onSave({ sourceMode: event.target.value }); }}>
              <option value="folder">Local</option>
              <option value="remote">Remote</option>
              <option value="both">Both</option>
            </select>
            <p className="muted small">Local reads system.json and module.json directly. Remote reads the same manifests from a running Foundry server. Both merges the two sources.</p>
          </section>

          {(mode === 'folder' || mode === 'both') && (
            <section>
              <h4>Local</h4>
              <h5>Foundry data folder</h5>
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

          <section>
            <h4>Sync timing</h4>
            <div className="settings-grid">
              {[
                { key: 'syncIntervalMinutes', label: 'Sync interval (minutes)', min: 0, max: 1440 },
                { key: 'newWindowHours', label: 'New arrival window (hours)', min: 1, max: 720 },
                { key: 'changedWindowHours', label: 'Version update window (hours)', min: 1, max: 720 },
                { key: 'remoteProbeLimit', label: 'Remote probe limit per type', min: 100, max: 20000 },
                { key: 'patreonSyncIntervalDays', label: 'Patreon sync (days)', min: 0, max: 365, step: 0.5 },
              ].map((field) => (
                <div className="settings-field" key={field.key}>
                  <h5>{field.label}</h5>
                  <input type="number" min={field.min} max={field.max} step={'step' in field ? field.step : 1} defaultValue={String(settings[field.key] ?? (field.key === 'patreonSyncIntervalDays' ? 1 : ''))} onChange={(e) => onSave({ [field.key]: Number(e.target.value) })} />
                </div>
              ))}
            </div>
            <p className="muted small">Set catalog sync or Patreon sync to 0 to turn that schedule off. The window and probe fields need positive values.</p>
          </section>

          <section>
            <h4>Patreon post identification</h4>
            <div className="settings-grid">
              <div className="settings-field">
                <h5>Pages per creator</h5>
                <input type="number" min={1} max={500} defaultValue={String(settings.patreonPostPages ?? '')} onChange={(e) => onSave({ patreonPostPages: Number(e.target.value) })} />
              </div>
              <div className="settings-field">
                <h5>Max Patreon age</h5>
                <input type="number" min={0} max={3650} defaultValue={String(settings.patreonMaxAgeDays ?? 365)} onChange={(e) => onSave({ patreonMaxAgeDays: Math.max(0, Number(e.target.value) || 0) })} />
              </div>
              <label className="settings-check">
                <input type="checkbox" checked={Boolean(settings.patreonAutoIdentify)} onChange={(e) => onSave({ patreonAutoIdentify: e.target.checked })} />
                Identify new posts automatically after sync
              </label>
            </div>
            <p className="muted small">Uses the default AI provider to mark product announcements. Off by default. Max Patreon age skips old posts during new syncs; already cached posts stay and are still processed. Set 0 to keep all posts.</p>
          </section>

          <section>
            <h4>Cache</h4>
            <div className="settings-grid">
              <label className="settings-check">
                <input type="checkbox" checked={settings.cacheModsMetadata !== false} onChange={(e) => onSave({ cacheModsMetadata: e.target.checked })} />
                Cache mod metadata
              </label>
              <label className="settings-check">
                <input type="checkbox" checked={settings.cacheModsImages !== false} onChange={(e) => onSave({ cacheModsImages: e.target.checked })} />
                Cache mod images
              </label>
              <label className="settings-check">
                <input type="checkbox" checked={settings.cachePatreonMetadata !== false} onChange={(e) => onSave({ cachePatreonMetadata: e.target.checked })} />
                Cache Patreon metadata
              </label>
              <label className="settings-check">
                <input type="checkbox" checked={settings.cachePatreonImages !== false} onChange={(e) => onSave({ cachePatreonImages: e.target.checked })} />
                Cache Patreon images
              </label>
              <div className="settings-cache-period">
                <h5>Caching period</h5>
                <select value={String(settings.cachePeriodDays ?? 30)} onChange={(e) => onSave({ cachePeriodDays: Number(e.target.value) })}>
                  <option value="14">14 days</option>
                  <option value="30">30 days</option>
                  <option value="60">60 days</option>
                  <option value="90">90 days</option>
                  <option value="365">1 year</option>
                  <option value="0">Indefinitely</option>
                </select>
              </div>
              <div className="settings-cache-usage">
                <span>{cacheStats ? `${formatBytes(cacheStats.totalBytes)} cached` : 'Reading cache size'}</span>
                {cacheStats && <span>{formatBytes(cacheStats.metadataBytes)} metadata · {formatBytes(cacheStats.imageBytes)} images in {cacheStats.imageFiles} files</span>}
              </div>
            </div>
          </section>
          <section>
            <h4>Import and export</h4>
            <div className="settings-backup-row">
              <button className="ghost" disabled={backupBusy} onClick={exportData}><Download size={14} /> Export</button>
              <label className="settings-file-button">
                <Upload size={14} /> Import
                <input type="file" accept=".sqlite,.db,.sqlite3" disabled={backupBusy} onChange={(event) => importData(event.target.files?.[0])} />
              </label>
              <label className="settings-check">
                <span>Auto backup (days)</span>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={Number(settings.autoBackupDays ?? 7)}
                  onChange={(event) => onSave({ autoBackupDays: Math.max(0, Math.min(365, Number(event.target.value) || 0)) })}
                />
              </label>
            </div>
            {backupMessage && <p className="muted small">{backupMessage}</p>}
            <p className="muted small">Set auto backup to 0 to turn it off.</p>
            {!!backups.length && (
              <div className="backup-list">
                {backups.slice(0, 5).map((backup) => (
                  <div key={backup.path}><span>{backup.name}</span><em>{formatBytes(backup.size)} · {backup.modifiedAt.slice(0, 16).replace('T', ' ')}</em></div>
                ))}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}

export function TopBar({ onSync, syncing, syncPhase, onSettings, onAi, onServices }: {
  onSync: () => void; syncing: boolean; syncPhase: string; onSettings: () => void; onAi: () => void; onServices: () => void;
}) {
  return (
    <header className="topbar">
      <div className="crumbs"><span>Catalog</span><span className="sep">/</span><strong>Live discovery</strong></div>
      <div className="top-actions">
        <button className="ghost" onClick={onSettings}><Tag size={15} /> Settings</button>
        <button className="ghost" onClick={onAi}><Sparkles size={15} /> AI</button>
        <button className="ghost" onClick={onServices}><Link2 size={15} /> Services</button>
        <button className={`primary ${syncing ? 'syncing' : ''}`} onClick={onSync} disabled={syncing} aria-live="polite" aria-label={syncing ? `Syncing: ${syncPhase || 'working'}` : 'Sync now'}>
          <RefreshCw size={15} className={syncing ? 'spin' : ''} /> {syncing ? 'Syncing' : 'Sync now'}
        </button>
      </div>
    </header>
  );
}
