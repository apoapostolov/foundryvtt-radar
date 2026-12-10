import React from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Check, Copy, Download, ExternalLink, EyeOff, Globe2, KeyRound, LayoutGrid, Link2, List, Lock, LockOpen, Package, Paperclip, RefreshCw, Search, Sparkles, Star, Trash2, Users } from 'lucide-react';
import { api } from './api';
import { relative } from './components';
import type {
  FoundryStoreStatus, GalleryItem, LlmPreset, LlmProvider, LocalSystem, PatreonArtifactScanStatus, PatreonConfig, PatreonCreator, PatreonIdentifyStatus, PatreonMetadataSyncStatus, PatreonPost, PatreonPostArtifact, PatreonPostSyncStatus, PatreonProductDiscoveryStatus, PatreonStatus,
  UpdateItem, UpdateResult,
} from './types';

export function UpdatesPanel({ items, selected, setSelected, onApply, onScan, onIgnore, onUninstall, onUninstallMany, onOpen, busy, results }: {
  items: UpdateItem[];
  selected: Set<string>;
  setSelected: (keys: Set<string>) => void;
  onApply: (keys: string[], dryRun: boolean) => void;
  onScan: () => void;
  onIgnore: (key: string) => void;
  onUninstall: (key: string) => void;
  onUninstallMany: (keys: string[]) => void;
  onOpen: (key: string) => void;
  busy: boolean;
  results: UpdateResult[];
}) {
  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key); else next.add(key);
    setSelected(next);
  };
  const keys = (all: boolean) => all ? items.filter((item) => !item.remote).map((item) => item.key) : [...selected];
  const [pendingAction, setPendingAction] = React.useState<{ key: string; action: 'ignore' | 'uninstall' } | null>(null);

  React.useEffect(() => {
    const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape') setPendingAction(null); };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, []);

  const runAction = (item: UpdateItem, action: 'ignore' | 'uninstall') => {
    const pending = pendingAction?.key === item.key && pendingAction.action === action;
    if (!pending) { setPendingAction({ key: item.key, action }); return; }
    setPendingAction(null);
    if (action === 'ignore') onIgnore(item.key);
    else onUninstall(item.key);
  };

  const chip = (item: UpdateItem, action: 'ignore' | 'uninstall') => {
    const pending = pendingAction?.key === item.key && pendingAction.action === action;
    const verb = action === 'ignore' ? 'Ignore' : 'Uninstall';
    return (
      <button
        className={`action-chip ${pending ? 'confirm' : ''}`}
        title={pending ? `Click again to ${verb.toLowerCase()} ${item.name}` : `${verb} ${item.name}. Click twice to confirm.`}
        aria-label={pending ? `Confirm ${verb.toLowerCase()} for ${item.name}` : `${verb} ${item.name}`}
        disabled={busy}
        onBlur={() => setPendingAction((current) => (current?.key === item.key && current.action === action ? null : current))}
        onClick={() => runAction(item, action)}
      >
        {action === 'ignore' ? <EyeOff size={13} /> : <Trash2 size={13} />}
      </button>
    );
  };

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
          <button className="ghost danger" onClick={() => onUninstallMany(keys(false))} disabled={busy || !selected.size}>Uninstall selected</button>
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
        <div className="updates-columns"><span /><span>Module</span><span>Installed</span><span>Catalog</span><span>Catalog update</span><span>Actions</span></div>
        {items.length === 0 && <div className="updates-empty">No updates found. Run a local install scan, then check again after a catalog sync.</div>}
        {items.map((item) => (
          <div className="updates-row" key={item.key}>
            <input type="checkbox" checked={selected.has(item.key)} disabled={item.remote} onChange={() => toggle(item.key)} />
            <span className="update-name">
              <button
                className="update-name-link"
                type="button"
                title={`Open ${item.name}`}
                onClick={(e) => { e.stopPropagation(); onOpen(item.key); }}
              >{item.name}</button>
              {item.protected && (
                <span className="protected-chips">
                  <span className="mini-tag">PROTECTED</span>
                  {item.protectedSource && item.sourceUrl && (
                    <a
                      className={`mini-tag source-chip ${item.protectedSource}`}
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      title={`Open the ${item.protectedSource === 'patreon' ? 'Patreon creator page' : 'Foundry Store product page'}`}
                    >
                      {item.protectedSource === 'patreon' ? 'Patreon' : 'Foundry Store'} <ExternalLink size={10} />
                    </a>
                  )}
                </span>
              )}
              <small>{item.localId}{item.remote ? ' · remote install' : ''}</small>
            </span>
            <span className="mono old">{item.installedVersion}</span>
            <span className="mono new">{item.catalogVersion}</span>
            <span className="update-time">{relative(item.catalogUpdatedAt)}</span>
            <span className="update-row-actions">
              {chip(item, 'ignore')}
              {!item.remote && chip(item, 'uninstall')}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

type PatreonSection = 'creators' | 'posts';

function creatorAgeTag(lastPostAt: string | null | undefined): string | null {
  if (!lastPostAt) return null;
  const months = (Date.now() - Date.parse(lastPostAt)) / (1000 * 60 * 60 * 24 * 30);
  if (!Number.isFinite(months)) return null;
  if (months >= 12) return 'dead';
  if (months >= 3) return 'abandoned';
  if (months >= 1) return 'stale';
  return null;
}

function postAccess(post: PatreonPost): 'public' | 'unlocked' | 'locked' {
  if (post.min_cents_pledged_to_view === 0) return 'public';
  if (post.manifest_url || post.archive_url) return 'unlocked';
  return 'locked';
}

function AttachmentList({ post }: { post: PatreonPost }) {
  if (!post.attachments?.length) return null;
  const unlocked = postAccess(post) !== 'locked';
  return (
    <div className="attachment-list">
      {post.attachments.map((attachment) => (
        <div className="attachment-item" key={attachment.id}>
          <span>{attachment.name || attachment.id}</span>
          {unlocked && attachment.url
            ? <a className="attachment-download" href={attachment.url} target="_blank" rel="noreferrer" download title={`Download ${attachment.name || 'attachment'}`} aria-label={`Download ${attachment.name || 'attachment'}`}><Download size={12} /></a>
            : <span className="attachment-locked" title="Attachment locked" aria-label="Attachment locked"><Lock size={12} /></span>}
        </div>
      ))}
    </div>
  );
}

function ArtifactList({ post, onInstall }: { post: PatreonPost; onInstall: (artifact: PatreonPostArtifact) => void }) {
  if (!post.artifacts?.length) return null;
  return (
    <div className="artifact-list">
      {post.artifacts.map((artifact) => (
        <div className="artifact-item" key={artifact.id}>
          <span>{artifact.name || artifact.kind}{artifact.version ? ` · ${artifact.version}` : ''}</span>
          {artifact.status === 'installable' && artifact.package_key
            ? <button className="ghost" onClick={() => onInstall(artifact)} title={`Install ${artifact.name || artifact.kind}`}>Install</button>
            : <a className="attachment-download" href={artifact.url} target="_blank" rel="noreferrer" download title={`Download ${artifact.name || artifact.kind}`} aria-label={`Download ${artifact.name || artifact.kind}`}><Download size={12} /></a>}
        </div>
      ))}
    </div>
  );
}

function PatreonAttachmentHoverCard({ post, position, onClose, onEnter, onInstall }: {
  post: PatreonPost;
  position: { left: number; top: number };
  onClose: () => void;
  onEnter: () => void;
  onInstall: (artifact: PatreonPostArtifact) => void;
}) {
  return createPortal(
    <div className="hover-card attachment-hover-card" style={position} onMouseEnter={onEnter} onMouseLeave={onClose}>
      <strong className="attachment-head">Attachments</strong>
      <AttachmentList post={post} />
      {!!post.artifacts?.length && <strong className="attachment-head">Discovered files</strong>}
      <ArtifactList post={post} onInstall={onInstall} />
    </div>,
    document.body,
  );
}

function PatreonPostHoverCard({ creator, post, position, onClose, onEnter, onOpen, onInstall }: {
  creator: PatreonCreator;
  post: PatreonPost;
  position: { left: number; top: number };
  onClose: () => void;
  onEnter: () => void;
  onOpen: () => void;
  onInstall: (artifact: PatreonPostArtifact) => void;
}) {
  const tag = creatorAgeTag(creator.last_post_at);
  return createPortal(
    <div className="hover-card creator-hover-card" style={position} onMouseEnter={onEnter} onMouseLeave={onClose}>
      <div className="creator-hover-hero">
        {(creator.image_file || creator.image_url)
          ? <img src={creator.image_file || creator.image_url || ''} alt="" />
          : <span>{creator.name?.slice(0, 1).toUpperCase() || '?'}</span>}
      </div>
      <div className="creator-hover-body">
        <div className="creator-hover-head">
          <h4>{creator.name || creator.id}</h4>
          {tag && <span className={`creator-age-chip ${tag}`} title={creatorAgeTitle(tag)}>{tag}</span>}
        </div>
        <div className="creator-hover-stats">
          <div><small>Last post</small><strong>{creator.last_post_at ? relative(creator.last_post_at) : 'No cached posts'}</strong></div>
          <div><small>Cached posts</small><strong>{creator.post_count}</strong></div>
        </div>
        <div className="creator-hover-analysis">
          <strong>Post analysis</strong>
          <div className="hover-analysis-tags">
            <span className={`mini-tag ${post.classification?.relevant ? 'mine' : ''}`}>{post.classification?.relevant ? 'Announcement' : 'Not product news'}</span>
            {post.classification?.contentName && <span className="mini-tag">{post.classification.contentName}</span>}
            {post.classification?.version && <span className="mini-tag">{post.classification.version}</span>}
          </div>
          <p>{post.classification?.summary || 'This post has not been analysed yet.'}</p>
        </div>
        {!!post.attachments?.length && <div className="creator-hover-analysis"><strong>Attachments</strong><AttachmentList post={post} /></div>}
        {!!post.artifacts?.length && <div className="creator-hover-analysis"><strong>Discovered files</strong><ArtifactList post={post} onInstall={onInstall} /></div>}
        <button className="ghost" onClick={onOpen}>Open creator details</button>
      </div>
    </div>,
    document.body,
  );
}

function creatorAgeTitle(tag: string | null): string {
  if (tag === 'stale') return 'No posts for at least 1 month';
  if (tag === 'abandoned') return 'No posts for at least 3 months';
  if (tag === 'dead') return 'No posts for at least 12 months';
  return '';
}

export function PatreonPanel({ section, status, creators, posts, postsTotal, postsLoading, postSync, metadataSync, artifactScan, identify, productDiscovery, busy, onConnect, onSync, onScanArtifacts, onIdentify, onDiscoverProducts, onInstallArtifact, onLoadMorePosts, onOpen, onOpenCreator }: {
  section: PatreonSection;
  status: PatreonStatus | null;
  creators: PatreonCreator[];
  posts: PatreonPost[];
  postsTotal: number;
  postsLoading: boolean;
  postSync: PatreonPostSyncStatus | null;
  metadataSync: PatreonMetadataSyncStatus | null;
  artifactScan: PatreonArtifactScanStatus | null;
  identify: PatreonIdentifyStatus | null;
  productDiscovery: PatreonProductDiscoveryStatus | null;
  busy: boolean;
  onConnect: () => void;
  onSync: () => void;
  onScanArtifacts: () => void;
  onIdentify: () => void;
  onDiscoverProducts: () => void;
  onInstallArtifact: (artifact: PatreonPostArtifact) => void;
  onLoadMorePosts: () => void;
  onOpen: (key: string) => void;
  onOpenCreator: (id: string) => void;
}) {
  const [view, setView] = React.useState<'cards' | 'table'>('cards');
  const [creatorQuery, setCreatorQuery] = React.useState('');
  const [creatorSort, setCreatorSort] = React.useState<'name' | 'latest' | 'posts'>('name');
  const [postQuery, setPostQuery] = React.useState('');
  const [shownPosts, setShownPosts] = React.useState(50);
  const [creatorHover, setCreatorHover] = React.useState<{ creator: PatreonCreator; post: PatreonPost; left: number; top: number } | null>(null);
  const [attachmentHover, setAttachmentHover] = React.useState<{ post: PatreonPost; left: number; top: number } | null>(null);
  const hoverTimer = React.useRef<number | null>(null);
  const attachmentTimer = React.useRef<number | null>(null);
  const hoverLast = React.useRef({ x: 0, y: 0 });
  const matches = (value: unknown, query: string) => String(value || '').toLowerCase().includes(query);
  const creatorSearch = creatorQuery.trim().toLowerCase();
  const postSearch = postQuery.trim().toLowerCase();
  const filteredCreators = creatorSearch
    ? creators.filter((creator) => matches(creator.name, creatorSearch) || matches(creator.description, creatorSearch) || matches(creator.id, creatorSearch))
    : creators;
  const sortedCreators = [...filteredCreators].sort((a, b) => {
    if (creatorSort === 'posts') return b.post_count - a.post_count || String(a.name || '').localeCompare(String(b.name || ''));
    if (creatorSort === 'latest') return String(b.last_post_at || '').localeCompare(String(a.last_post_at || '')) || String(a.name || '').localeCompare(String(b.name || ''));
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
  const filteredPosts = postSearch
    ? posts.filter((post) => [
      post.title, post.campaign_name, post.classification?.contentType, post.classification?.contentName,
      post.classification?.version, post.classification?.relevant ? 'Announcement' : 'Not product news', post.classification?.summary,
    ].some((value) => matches(value, postSearch)))
    : posts;
  const identified = filteredPosts.filter((post) => post.classification).length;
  const showCreatorHover = (creator: PatreonCreator, post: PatreonPost, event: React.MouseEvent) => {
    if (creatorHover?.post.id === post.id && Math.abs(event.clientX - hoverLast.current.x) < 12 && Math.abs(event.clientY - hoverLast.current.y) < 12) return;
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    hoverLast.current = { x: event.clientX, y: event.clientY };
    setCreatorHover({
      creator,
      post,
      left: Math.max(12, Math.min(event.clientX + 16, window.innerWidth - 340)),
      top: Math.max(12, Math.min(event.clientY + 16, window.innerHeight - 360)),
    });
  };
  const hideCreatorHover = () => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setCreatorHover(null), 200);
  };
  const keepCreatorHover = () => { if (hoverTimer.current) window.clearTimeout(hoverTimer.current); };
  const showAttachmentHover = (post: PatreonPost, event: React.MouseEvent) => {
    if (attachmentTimer.current) window.clearTimeout(attachmentTimer.current);
    setAttachmentHover({
      post,
      left: Math.max(12, Math.min(event.clientX + 16, window.innerWidth - 320)),
      top: Math.max(12, Math.min(event.clientY + 16, window.innerHeight - 260)),
    });
  };
  const hideAttachmentHover = () => {
    if (attachmentTimer.current) window.clearTimeout(attachmentTimer.current);
    attachmentTimer.current = window.setTimeout(() => setAttachmentHover(null), 200);
  };
  const keepAttachmentHover = () => { if (attachmentTimer.current) window.clearTimeout(attachmentTimer.current); };
  const relevant = filteredPosts.filter((post) => post.classification?.relevant).length;
  React.useEffect(() => { setShownPosts(50); }, [postQuery]);
  const visiblePosts = filteredPosts.slice(0, shownPosts);

  return (
    <div className="patreon-panel">
      <div className="panel patreon-head">
        <div>
          <h2>{section === 'creators' ? 'Patreon creators' : 'Patreon posts'}</h2>
          <span>{status?.configured
            ? section === 'creators'
              ? `${status.account?.accountName || 'Patreon'} · ${filteredCreators.length} of ${creators.length} creators`
              : `${filteredPosts.length} of ${postsTotal || posts.length} cached posts · ${relevant} product announcements`
            : 'Set PATREON_CLIENT_ID and PATREON_CLIENT_SECRET for the local service, then restart it.'}</span>
        </div>
        <label className="patreon-search">
          <Search size={14} />
          <input
            value={section === 'creators' ? creatorQuery : postQuery}
            onChange={(event) => section === 'creators' ? setCreatorQuery(event.target.value) : setPostQuery(event.target.value)}
            placeholder={section === 'creators' ? 'Search creators' : 'Search posts, creators, types'}
            aria-label={section === 'creators' ? 'Search creators' : 'Search posts'}
          />
        </label>
        {section === 'creators' && (
          <label className="patreon-sort">
            <span>Sort</span>
            <select value={creatorSort} onChange={(event) => setCreatorSort(event.target.value as 'name' | 'latest' | 'posts')} aria-label="Sort creators">
              <option value="name">Alphabetical</option>
              <option value="latest">Latest post</option>
              <option value="posts">Post count</option>
            </select>
          </label>
        )}
        <div className="update-actions">
          {!status?.connected && <button className="primary" onClick={onConnect} disabled={busy || !status?.configured}>Connect</button>}
          {status?.connected && <button className="ghost" onClick={onSync} disabled={busy || postSync?.running}><RefreshCw size={15} className={(busy || postSync?.running) ? 'spin' : ''} /> Sync posts</button>}
          {status?.connected && <button className="ghost" onClick={onScanArtifacts} disabled={artifactScan?.running}><Paperclip size={15} className={artifactScan?.running ? 'spin' : ''} /> Scan files</button>}
          {status?.connected && section === 'posts' && <button className="ghost" onClick={onIdentify} disabled={identify?.running}><Sparkles size={15} className={identify?.running ? 'spin' : ''} /> Identify posts</button>}
          <button className="ghost" onClick={onDiscoverProducts} disabled={productDiscovery?.running}><Package size={15} className={productDiscovery?.running ? 'spin' : ''} /> Discover products</button>
          {section === 'creators' && (
            <span className="patreon-view-switch">
              <button className={view === 'cards' ? 'active' : ''} onClick={() => setView('cards')} aria-label="Creator cards"><LayoutGrid size={14} /></button>
              <button className={view === 'table' ? 'active' : ''} onClick={() => setView('table')} aria-label="Creator table"><List size={14} /></button>
            </span>
          )}
        </div>
      </div>

      {(postSync?.running || metadataSync?.running || artifactScan?.running || identify?.running || productDiscovery?.running) && (
        <div className="patreon-async-strip">
          {metadataSync?.running && (
            <div className="patreon-async">
              <div><RefreshCw size={14} className="spin" /><strong>Syncing creator metadata</strong></div>
              <div className="patreon-async-track"><i style={{ width: `${metadataSync.total ? Math.round((metadataSync.processed / metadataSync.total) * 100) : 0}%` }} /></div>
              <span>{metadataSync.processed}/{metadataSync.total || 0} creators · campaign totals</span>
            </div>
          )}
          {postSync?.running && (
            <div className="patreon-async">
              <div><RefreshCw size={14} className="spin" /><strong>Syncing posts in the background</strong></div>
              <div className="patreon-async-track"><i style={{ width: `${postSync.total ? Math.round((postSync.processed / postSync.total) * 100) : 0}%` }} /></div>
              <span>{postSync.processed}/{postSync.total || 0} creators · {postSync.postsSeen} posts · {postSync.tiersSeen} tier sets cached</span>
            </div>
          )}
          {artifactScan?.running && (
            <div className="patreon-async">
              <div><Paperclip size={14} className="spin" /><strong>Discovering files in cached posts</strong></div>
              <div className="patreon-async-track"><i style={{ width: `${artifactScan.total ? Math.round((artifactScan.processed / artifactScan.total) * 100) : 0}%` }} /></div>
              <span>{artifactScan.processed}/{artifactScan.total || 0} files · {artifactScan.installable} installable</span>
            </div>
          )}
          {identify?.running && (
            <div className="patreon-async identify">
              <div><Sparkles size={14} className="spin" /><strong>Identifying cached posts</strong></div>
              <div className="patreon-async-track"><i style={{ width: `${identify.total ? Math.round((identify.processed / identify.total) * 100) : 0}%` }} /></div>
              <span>{identify.processed}/{identify.total || 0} posts · {identify.relevant} product announcements</span>
            </div>
          )}
          {productDiscovery?.running && (
            <div className="patreon-async product-discovery">
              <div><Package size={14} className="spin" /><strong>Discovering products from cached posts</strong></div>
              <div className="patreon-async-track"><i style={{ width: `${productDiscovery.total ? Math.round((productDiscovery.processed / productDiscovery.total) * 100) : 0}%` }} /></div>
              <span>{productDiscovery.processed}/{productDiscovery.total || 0} creators · {productDiscovery.productsSeen} products discovered</span>
            </div>
          )}
        </div>
      )}
      {section === 'creators' ? (
        <div className="panel patreon-creators">
          {!creators.length && <div className="updates-empty">No creators discovered yet. Connect Patreon and sync posts.</div>}
          {!!creators.length && view === 'cards' && (
            <div className="patreon-creator-grid">
              {sortedCreators.map((creator) => (
                <article
                  className="patreon-creator-card"
                  key={creator.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenCreator(creator.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onOpenCreator(creator.id);
                    }
                  }}
                  aria-label={`Open ${creator.name || creator.id} details`}
                >
                  <div className="patreon-creator-hero">
                    {(creator.image_file || creator.image_url)
                      ? <img src={creator.image_file || creator.image_url || ''} alt="" loading="lazy" />
                      : <span>{creator.name?.slice(0, 1).toUpperCase() || '?'}</span>}
                  </div>
                  <div className="patreon-creator-body">
                    <div className="creator-card-head">
                      <strong className="creator-card-name">{creator.name || creator.id}</strong>
                      {creatorAgeTag(creator.last_post_at) && (
                        <span className={`creator-age-chip ${creatorAgeTag(creator.last_post_at)}`} title={creatorAgeTitle(creatorAgeTag(creator.last_post_at))} aria-label={creatorAgeTitle(creatorAgeTag(creator.last_post_at))}>{creatorAgeTag(creator.last_post_at)}</span>
                      )}
                      {creator.url && (
                        <a className="creator-card-link" href={creator.url} target="_blank" rel="noreferrer" title={`Open ${creator.name || creator.id} in a new tab`} aria-label={`Open ${creator.name || creator.id} in a new tab`} onClick={(event) => event.stopPropagation()}>
                          <ExternalLink size={13} />
                        </a>
                      )}
                    </div>
                    <span>{creator.post_count} cached posts</span>
                    <p>{creator.description || 'No creator description was provided by Patreon.'}</p>
                  </div>
                </article>
              ))}
            </div>
          )}
          {!!creators.length && view === 'table' && (
            <table className="patreon-creator-table">
              <thead><tr><th>Creator</th><th>Posts</th><th>Description</th><th>Page</th></tr></thead>
              <tbody>
                {sortedCreators.map((creator) => (
                  <tr key={creator.id}>
                    <td>
                      <span className="creator-table-name">
                        <button className="creator-open" type="button" onClick={() => onOpenCreator(creator.id)}>{creator.name || creator.id}</button>
                        {creatorAgeTag(creator.last_post_at) && (
                          <span className={`creator-age-chip ${creatorAgeTag(creator.last_post_at)}`} title={creatorAgeTitle(creatorAgeTag(creator.last_post_at))} aria-label={creatorAgeTitle(creatorAgeTag(creator.last_post_at))}>{creatorAgeTag(creator.last_post_at)}</span>
                        )}
                      </span>
                    </td>
                    <td className="mono">{creator.post_count}</td>
                    <td>{creator.description || '-'}</td>
                    <td>{creator.url && <a href={creator.url} target="_blank" rel="noreferrer">Open <ExternalLink size={11} /></a>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="panel patreon-posts">
          <div className="panel-head"><h2>Cached posts</h2><span>{identified} identified · {relevant} product announcements</span></div>
          {!postSync?.running && !!postSync?.finishedAt && postSync.errors.length > 0 && (
            <div className="patreon-async-note">{postSync.errors.length} creator pages need a retry after throttling.</div>
          )}
          {!posts.length && <div className="updates-empty">No posts cached yet. Connect Patreon and sync posts.</div>}
          {!!posts.length && !filteredPosts.length && <div className="updates-empty">No posts match this search.</div>}
          {!!filteredPosts.length && (
            <div className="patreon-post-columns">
              <span />
              <span>Post</span>
              <span>Type</span>
              <span>Posted</span>
              <span>Cached</span>
              <span />
              <span />
            </div>
          )}
          {visiblePosts.map((post) => {
            const access = postAccess(post);
            const AccessIcon = access === 'public' ? Globe2 : access === 'unlocked' ? LockOpen : Lock;
            const creator = creators.find((item) => item.id === post.campaign_id);
            return <div className="patreon-row" key={post.id}>
              <span className="feed-dot"><Users size={14} /></span>
              <span className="feed-body">
                <span className="post-title-row">
                  <strong
                    onMouseEnter={(event) => { if (creator) showCreatorHover(creator, post, event); }}
                    onMouseLeave={hideCreatorHover}
                  >{post.title || 'Untitled post'}</strong>
                  {!!post.attachments?.length && (
                    <span
                      className="post-attachment-glyph"
                      onMouseEnter={(event) => showAttachmentHover(post, event)}
                      onMouseLeave={hideAttachmentHover}
                      title={`${post.attachments.length} attachments`}
                      aria-label={`${post.attachments.length} attachments`}
                    ><Paperclip size={12} /></span>
                  )}
                </span>
                <span>{post.campaign_name || 'Creator'}</span>
                <span className="patreon-links">
                  {post.manifest_url && <a href={post.manifest_url} target="_blank" rel="noreferrer"><Link2 size={12} /> manifest</a>}
                  {post.archive_url && <a href={post.archive_url} target="_blank" rel="noreferrer"><ExternalLink size={12} /> archive</a>}
                </span>
              </span>
              <span className="patreon-post-type">
                {post.classification?.contentType && <span className="mini-tag">{post.classification.contentType}</span>}
              </span>
              <span className="patreon-posted">{relative(post.published_at)}</span>
              <span className="patreon-cached">
                {Boolean(post.content) && <input type="checkbox" checked readOnly disabled aria-label="Post body cached" title="Post body cached" />}
              </span>
              <span className="patreon-row-actions">
                {post.url && access !== 'locked'
                  ? <a className={`post-access ${access}`} href={post.url} target="_blank" rel="noreferrer" title={`Open ${access} post in a new tab`} aria-label={`Open ${access} post in a new tab`}><AccessIcon size={13} /></a>
                  : <span className={`post-access ${access}`} title={`${access[0].toUpperCase()}${access.slice(1)} post`} aria-label={`${access} post`}><AccessIcon size={13} /></span>}
                {post.url && <a className="post-open" href={post.url} target="_blank" rel="noreferrer" title="Open post in a new tab" aria-label="Open post in a new tab"><ExternalLink size={13} /></a>}
              </span>
              {post.package_key && <button className="ghost" onClick={() => onOpen(post.package_key!)}>Open in catalog</button>}
            </div>;
          })}
          {!!filteredPosts.length && (
            <div className="patreon-post-paging">
              <span>Showing {visiblePosts.length} of {filteredPosts.length}{postsTotal > posts.length ? ` loaded (${postsTotal} cached)` : ''}</span>
              {filteredPosts.length > visiblePosts.length && (
                <button className="ghost" onClick={() => setShownPosts((count) => count + 50)}>
                  Load next {Math.min(50, filteredPosts.length - visiblePosts.length)} posts
                </button>
              )}
              {section === 'posts' && posts.length < postsTotal && visiblePosts.length >= filteredPosts.length && (
                <button className="ghost" disabled={postsLoading} onClick={onLoadMorePosts}>
                  {postsLoading ? 'Loading' : 'Load more cached posts'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {section === 'posts' && attachmentHover && (
        <PatreonAttachmentHoverCard
          post={attachmentHover.post}
          position={{ left: attachmentHover.left, top: attachmentHover.top }}
          onClose={() => setAttachmentHover(null)}
          onEnter={keepAttachmentHover}
          onInstall={onInstallArtifact}
        />
      )}
      {section === 'posts' && creatorHover && (
        <PatreonPostHoverCard
          creator={creatorHover.creator}
          post={creatorHover.post}
          position={{ left: creatorHover.left, top: creatorHover.top }}
          onClose={() => setCreatorHover(null)}
          onEnter={keepCreatorHover}
          onOpen={() => { setCreatorHover(null); onOpenCreator(creatorHover.creator.id); }}
          onInstall={onInstallArtifact}
        />
      )}
    </div>
  );
}

export function ServicesPanel({ patreon, patreonConfig, foundry, busy, message, onPatreonConnect, onPatreonSync, onPatreonDisconnect, onSavePatreonConfig, onRemovePatreonConfig, onFoundryLogin, onFoundryCapture, onFoundryData, onFoundryDisconnect }: {
  patreon: PatreonStatus | null;
  patreonConfig: PatreonConfig | null;
  foundry: FoundryStoreStatus | null;
  busy: boolean;
  message: string | null;
  onPatreonConnect: () => void;
  onPatreonSync: () => void;
  onPatreonDisconnect: () => void;
  onSavePatreonConfig: (input: { clientId: string; clientSecret?: string; redirectUri: string }) => void;
  onRemovePatreonConfig: () => void;
  onFoundryLogin: () => void;
  onFoundryCapture: () => void;
  onFoundryData: () => void;
  onFoundryDisconnect: () => void;
}) {
  const [showPatreonConfig, setShowPatreonConfig] = React.useState(false);
  const [patreonForm, setPatreonForm] = React.useState({ clientId: '', clientSecret: '', redirectUri: '' });
  React.useEffect(() => {
    setPatreonForm({ clientId: patreonConfig?.clientId || '', clientSecret: '', redirectUri: patreonConfig?.redirectUri || '' });
  }, [patreonConfig]);
  const foundryState = !foundry?.connected ? 'offline' : foundry.errorCount ? 'warning' : 'ok';
  const patreonState = patreon?.connected ? 'ok' : patreon?.configured ? 'warning' : 'offline';
  return (
    <div className="services-panel">
      <div className="panel services-head">
        <div>
          <h2>Connected accounts</h2>
          <span>Sessions stay on this machine.</span>
        </div>
        {message && <span className="service-message">{message}</span>}
      </div>
      <div className="services-grid">
        <section className="panel service-card">
          <div className="service-head">
            <span className={`service-icon patreon ${patreonState}`}><Users size={18} /></span>
            <div>
              <h3>Patreon</h3>
              <span>Read posts from creators you follow and find manifest or archive links in them.</span>
            </div>
            <span className={`service-head-status ${patreonState}`}>
              {patreon?.connected ? (patreon.account?.accountName || 'Connected') : (patreon?.configured ? 'Not connected' : 'Client credentials missing')}
            </span>
          </div>
          <div className="service-action-row">
            <div className="service-actions">
              {!patreon?.connected && <button className="primary" onClick={onPatreonConnect} disabled={busy || !patreon?.configured}><Link2 size={14} /> Connect Patreon</button>}
              {patreon?.connected && <button className="ghost" onClick={onPatreonSync} disabled={busy}><RefreshCw size={14} /> Sync posts</button>}
              {patreon?.connected && <button className="ghost" onClick={onPatreonDisconnect} disabled={busy}><Trash2 size={14} /> Disconnect</button>}
              <button className="ghost" onClick={() => setShowPatreonConfig((current) => !current)} disabled={busy}>Configure</button>
            </div>
            {patreon?.connected && <span className="service-stats">{patreon.campaigns} creators · {patreon.posts} posts · {patreon.withLinks} links</span>}
          </div>
          {showPatreonConfig && (
            <div className="service-config">
              <label><span>Client ID</span><input value={patreonForm.clientId} onChange={(event) => setPatreonForm((current) => ({ ...current, clientId: event.target.value }))} /></label>
              <label><span>Client secret</span><input type="password" value={patreonForm.clientSecret} placeholder={patreonConfig?.hasSecret ? 'Saved secret' : ''} onChange={(event) => setPatreonForm((current) => ({ ...current, clientSecret: event.target.value }))} /></label>
              <label><span>Redirect URI</span><input value={patreonForm.redirectUri} onChange={(event) => setPatreonForm((current) => ({ ...current, redirectUri: event.target.value }))} /></label>
              <div className="service-config-actions">
                <button className="primary" disabled={busy || !patreonForm.clientId.trim() || !patreonForm.redirectUri.trim()} onClick={() => onSavePatreonConfig(patreonForm)}>Save credentials</button>
                <button className="ghost danger" disabled={busy} onClick={onRemovePatreonConfig}><Trash2 size={13} /> Remove</button>
              </div>
            </div>
          )}
        </section>
        <section className="panel service-card">
          <div className="service-head">
            <span className={`service-icon foundry ${foundryState}`}><KeyRound size={18} /></span>
            <div>
              <h3>Foundry Store</h3>
              <span>Sign in through your browser, then capture the store JSON that Sonar can read locally.</span>
            </div>
            <span className={`service-head-status ${foundryState}`}>
              {foundry?.connected ? (foundry.account?.name || 'Connected') : 'Not connected'}
            </span>
          </div>
          <div className="service-action-row">
            <div className="service-actions">
              <button className="ghost" onClick={onFoundryLogin} title="Open Foundry login"><ExternalLink size={14} /> Login</button>
              <button className="primary" onClick={onFoundryCapture} disabled={busy} title="Sync from browser"><RefreshCw size={14} className={busy ? 'spin' : ''} /> Sync</button>
              {foundry?.connected && <button className="ghost" onClick={onFoundryData} title="View captured data"><ExternalLink size={14} /> Data</button>}
              {foundry?.connected && <button className="ghost" onClick={onFoundryDisconnect} disabled={busy}><Trash2 size={14} /> Disconnect</button>}
            </div>
            {foundry?.connected && <span className="service-stats">{foundry.responseCount} JSON · {foundry.capturedAt ? relative(foundry.capturedAt).replace(' ago', '') : 'never'}</span>}
          </div>
        </section>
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

const AI_LANGUAGES = [
  ['original', 'Original'],
  ['en', 'English'],
  ...[
    ['ar', 'Arabic'], ['bn', 'Bengali'], ['bg', 'Bulgarian'], ['zh-CN', 'Chinese (Simplified)'], ['zh-TW', 'Chinese (Traditional)'],
    ['cs', 'Czech'], ['da', 'Danish'], ['nl', 'Dutch'], ['fi', 'Finnish'], ['fr', 'French'], ['de', 'German'], ['el', 'Greek'],
    ['he', 'Hebrew'], ['hi', 'Hindi'], ['hu', 'Hungarian'], ['id', 'Indonesian'], ['it', 'Italian'], ['ja', 'Japanese'],
    ['ko', 'Korean'], ['no', 'Norwegian'], ['pl', 'Polish'], ['pt', 'Portuguese'], ['ro', 'Romanian'], ['ru', 'Russian'],
    ['es', 'Spanish'], ['sv', 'Swedish'], ['th', 'Thai'], ['tr', 'Turkish'], ['uk', 'Ukrainian'], ['vi', 'Vietnamese'],
  ].sort((a, b) => a[1].localeCompare(b[1])),
];

export function AIPanel({ providers, presets, settings, onSaveSetting, onSave, onDelete, onTest, busy, message }: {
  providers: LlmProvider[];
  presets: LlmPreset[];
  settings: Record<string, string | number | boolean>;
  onSaveSetting: (patch: Record<string, string | number | boolean>) => void;
  onSave: (input: Record<string, string | number | boolean>, id?: number) => Promise<LlmProvider | void>;
  onDelete: (id: number) => void;
  onTest: (id: number) => void;
  busy: boolean;
  message: string | null;
}) {
  const empty = { preset: 'custom', name: '', baseUrl: '', model: '', apiKey: '', authMode: 'api_key', wireApi: 'chat', tokenSource: 'manual', enabled: true, isDefault: true };
  const [form, setForm] = React.useState<Record<string, string | number | boolean>>(empty);
  const [editing, setEditing] = React.useState<number | undefined>();
  const [login, setLogin] = React.useState<{ flow: 'device' | 'pkce'; code: string; verificationUrl: string; status: string } | null>(null);
  const [loginBusy, setLoginBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [pastedCode, setPastedCode] = React.useState('');
  const [models, setModels] = React.useState<{ id: string; label: string }[]>([]);
  const [modelError, setModelError] = React.useState<string | null>(null);
  const [modelsLoading, setModelsLoading] = React.useState(false);
  const [modelsCached, setModelsCached] = React.useState(false);
  const pollTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedPreset = presets.find((preset) => preset.id === String(form.preset));
  const oauthFlow = selectedPreset?.oauthFlow;
  const editingProvider = providers.find((provider) => provider.id === editing);

  const loadModels = React.useCallback(async (id: number, force = false) => {
    setModelsLoading(true);
    setModelError(null);
    try {
      const result = await api.llmModels(id, force);
      setModels(result.items);
      setModelsCached(result.cached);
      setForm((current) => current.model ? current : { ...current, model: result.items[0]?.id || '' });
    } catch (error) {
      setModels([]);
      setModelError((error as Error).message);
    } finally { setModelsLoading(false); }
  }, []);

  React.useEffect(() => {
    setModels([]);
    setModelError(null);
    if (editing) loadModels(editing);
  }, [editing, loadModels]);

  const clearPoll = () => {
    if (pollTimer.current) { clearTimeout(pollTimer.current); pollTimer.current = null; }
  };
  React.useEffect(() => clearPoll, []);

  const schedulePoll = (id: number, interval: number) => {
    clearPoll();
    pollTimer.current = setTimeout(async () => {
      try {
        const result = await api.pollOAuth(id);
        if (result.status === 'connected') {
          setLogin((current) => current ? { ...current, status: 'Connected' } : current);
          setCopied(false);
          clearPoll();
          return;
        }
        setLogin((current) => current ? { ...current, status: 'Waiting for approval…' } : current);
        schedulePoll(id, Math.max(3, result.interval || interval));
      } catch (error) {
        setLogin((current) => current ? { ...current, status: (error as Error).message } : current);
        clearPoll();
      }
    }, Math.max(3, interval) * 1000);
  };

  const startLogin = async (id: number) => {
    clearPoll();
    setLoginBusy(true);
    setLogin({ flow: 'device', code: '', verificationUrl: '', status: 'Starting…' });
    try {
      const result = await api.startOAuth(id);
      setLogin({ flow: result.flow, code: result.code, verificationUrl: result.verificationUrl, status: 'Waiting for approval…' });
      navigator.clipboard.writeText(result.code).then(() => setCopied(true)).catch(() => setCopied(false));
      window.open(result.verificationUrl, '_blank', 'noopener,noreferrer');
      if (result.flow === 'device') schedulePoll(id, result.interval || 5);
    } catch (error) { setLogin({ flow: 'device', code: '', verificationUrl: '', status: (error as Error).message }); } finally { setLoginBusy(false); }
  };

  const completeLogin = async () => {
    if (!editing || !pastedCode.trim()) return;
    setLoginBusy(true);
    try {
      const result = await api.completeOAuth(editing, pastedCode.trim());
      setLogin((current) => current ? { ...current, status: result.status === 'connected' ? 'Connected' : current.status } : current);
    } catch (error) { setLogin((current) => current ? { ...current, status: (error as Error).message } : current); } finally { setLoginBusy(false); }
  };

  const copyCode = async () => {
    if (!login?.code) return;
    try { await navigator.clipboard.writeText(login.code); setCopied(true); } catch { setCopied(false); }
  };

  const choosePreset = (id: string) => {
    const preset = presets.find((item) => item.id === id);
    setForm({ ...form, preset: id, baseUrl: preset?.baseUrl || '', model: preset?.model || '', authMode: preset?.authMode || 'api_key', wireApi: preset?.wireApi || 'chat', tokenSource: preset?.tokenSource || 'manual' });
    setLogin(null);
  };
  const edit = (provider: LlmProvider) => {
    setEditing(provider.id);
    setLogin(null);
    setPastedCode('');
    setForm({
      preset: provider.preset, name: provider.name, baseUrl: provider.baseUrl, model: provider.model,
      apiKey: '', authMode: provider.authMode, wireApi: provider.wireApi, tokenSource: provider.tokenSource,
      enabled: provider.enabled, isDefault: provider.isDefault,
    });
  };
  const save = async () => {
    const saved = await onSave(form, editing);
    if (saved && 'id' in saved) {
      setEditing(saved.id);
      if (oauthFlow && !saved.connected && !editingProvider?.connected) await startLogin(saved.id);
    } else {
      setForm(empty);
      setEditing(undefined);
      setLogin(null);
    }
  };

  return (
    <div className="ai-panel">
      <div className="panel ai-head">
        <div>
          <h2>AI providers</h2>
          <span>Connect an OpenAI-compatible provider, then generate a grounded summary in any package drawer.</span>
        </div>
        <span className="ai-count"><Sparkles size={14} /> {providers.length} provider{providers.length === 1 ? '' : 's'}</span>
      </div>

      <div className="panel ai-layout">
        <section className="ai-form">
          <div className="panel-head"><h2>{editing ? 'Edit provider' : 'Add a provider'}</h2><span>Saved locally in the Sonar database</span></div>
          <div className="ai-fields">
            <label>Provider type
              <select value={String(form.preset)} onChange={(event) => choosePreset(event.target.value)}>
                {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
              </select>
            </label>
            <label>Name
              <input value={String(form.name)} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Local Llama" />
            </label>
            {!oauthFlow && <label>Base URL
              <input value={String(form.baseUrl)} onChange={(event) => setForm({ ...form, baseUrl: event.target.value })} placeholder="http://127.0.0.1:11434/v1" />
            </label>}
            <label>Model
              {editing ? (
                <div className="model-select-row">
                  {modelError ? (
                    <input value={String(form.model)} onChange={(event) => setForm({ ...form, model: event.target.value })} placeholder="enter a model id" />
                  ) : (
                    <select value={String(form.model)} onChange={(event) => setForm({ ...form, model: event.target.value })}>
                      <option value="">{modelsLoading ? 'Loading models' : 'Choose a model'}</option>
                      {models.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}
                      {form.model && !models.some((model) => model.id === form.model) && <option value={String(form.model)}>{String(form.model)} (saved)</option>}
                    </select>
                  )}
                  <button className="ghost" disabled={modelsLoading} onClick={() => loadModels(editing, true)} title="Refresh models" aria-label="Refresh models"><RefreshCw size={14} className={modelsLoading ? 'spin' : ''} /></button>
                </div>
              ) : (
                <input value={String(form.model)} onChange={(event) => setForm({ ...form, model: event.target.value })} placeholder="Save provider to load models" />
              )}
            </label>
            {editing && <p className="muted small">{modelError || (models.length ? `${models.length} models ${modelsCached ? 'cached for 24 hours' : 'fetched just now'}` : 'No model list available yet.')}</p>}
            {!oauthFlow && form.authMode === 'oauth' && <p className="muted small">This saved provider has no browser login flow. Add a new Codex, Claude or Grok provider to connect with a web page.</p>}
            {!oauthFlow && form.authMode !== 'oauth' && <label>{form.authMode === 'env' ? 'Credential source' : 'API key'}
              {form.authMode === 'env' ? (
                <input value={form.preset === 'opencode-go' ? 'OPENCODE_GO_API_KEY from the service environment' : 'OPENCODE_ZEN_API_KEY, then OPENCODE_GO_API_KEY, from the service environment'} readOnly />
              ) : (
                <input type="password" value={String(form.apiKey)} onChange={(event) => setForm({ ...form, apiKey: event.target.value })} placeholder={editing ? 'leave blank to keep the saved credential' : 'optional for local models'} autoComplete="off" />
              )}
            </label>}
            {oauthFlow && editing && (
              <div className="oauth-card">
                <div className="oauth-head"><span className="oauth-step">1</span><strong>Device login</strong><span className="oauth-sub">Browser approval</span></div>
                {!login && (editingProvider?.connected ? (
                  <p className="muted small">Already connected. Restart login only if you want to replace the saved session.</p>
                ) : (
                  <button className="primary" disabled={loginBusy || busy} onClick={() => startLogin(editing)}>{loginBusy ? 'Starting' : 'Connect with this account'}</button>
                ))}
                {login?.code ? (
                  <>
                    <div className="oauth-code-row">
                      <span className="oauth-code-label">Device code</span>
                      <code>{login.code}</code>
                      <button onClick={copyCode} title={copied ? 'Copied' : 'Copy code'} aria-label="Copy device code">{copied ? <Check size={15} /> : <Copy size={15} />}</button>
                    </div>
                    <div className="oauth-actions">
                      <button className="ghost" onClick={() => window.open(login.verificationUrl, '_blank', 'noopener,noreferrer')}><ExternalLink size={14} /> Open approval page</button>
                      <button className="ghost" disabled={loginBusy || busy} onClick={() => startLogin(editing)}>{loginBusy ? 'Starting' : 'Restart login'}</button>
                      {login.flow === 'pkce' && <button className="primary" disabled={loginBusy || busy || !pastedCode.trim()} onClick={completeLogin}>{loginBusy ? 'Connecting' : 'Complete login'}</button>}
                    </div>
                    {login.flow === 'pkce' && <input value={pastedCode} onChange={(event) => setPastedCode(event.target.value)} placeholder="paste code#state from the login page" />}
                  </>
                ) : <p className="muted small">{login?.status || (editingProvider?.connected ? 'Already connected.' : 'Start the browser login to connect this provider.')}</p>}
                {login && <span className={`oauth-status ${login.status === 'Connected' ? 'ok' : ''}`}>{login.status}</span>}
              </div>
            )}
            {form.tokenSource === 'pi-codex' && <p className="muted small">Opens the Codex approval page and stores the resulting session in Sonar.</p>}
            {form.tokenSource === 'hermes-xai' && <p className="muted small">Opens the xAI approval page and stores the resulting session in Sonar.</p>}
            {form.tokenSource === 'claude-file' && <p className="muted small">Opens Claude's approval page. Paste the callback code it shows after login.</p>}
            {form.preset === 'opencode-go' && <p className="muted small">OpenCode Go also receives an x-opencode-session header. Sonar generates and stores that session id automatically.</p>}
            <div className="ai-flags">
              <label><input type="checkbox" checked={Boolean(form.enabled)} onChange={(event) => setForm({ ...form, enabled: event.target.checked })} /> Enabled</label>
              <label><input type="checkbox" checked={Boolean(form.isDefault)} onChange={(event) => setForm({ ...form, isDefault: event.target.checked })} /> Use as default</label>
            </div>
            <div className="ai-form-actions">
              <button className="primary" disabled={busy || (!oauthFlow && !form.baseUrl) || !form.model} onClick={save}><KeyRound size={14} /> {editing ? 'Save changes' : 'Add provider'}</button>
              {editing && <button className="ghost" onClick={() => { setEditing(undefined); setForm(empty); }}>Cancel</button>}
            </div>
            {message && <p className={`settings-test ${message.startsWith('Saved') || message.startsWith('OK') ? 'ok' : 'bad'}`}>{message}</p>}
          </div>
        </section>

        <div className="ai-side">
        <section>
          <div className="panel-head"><h2>Configured providers</h2><span>Test before generating summaries</span></div>
          {!providers.length && <div className="updates-empty">No providers yet. Add one on the left.</div>}
          {providers.map((provider) => (
            <div className="provider-row" key={provider.id}>
              <span className="provider-mark"><Sparkles size={15} /></span>
              <span className="provider-body">
                <strong>{provider.name} {provider.isDefault && <em>default</em>} {provider.authMode === 'oauth' && <em className={provider.connected ? 'ok' : ''}>{provider.connected ? 'oauth connected' : 'oauth not connected'}</em>} {!provider.enabled && <em>disabled</em>}</strong>
                <small>{provider.preset} · {provider.model} · {provider.authMode} · {provider.wireApi}</small>
                <small className="mono">{provider.baseUrl}{provider.hasKey ? ' · key saved' : ' · no key'}</small>
              </span>
              <button className="ghost" disabled={busy} onClick={() => onTest(provider.id)}>Test</button>
              <button className="ghost" onClick={() => edit(provider)}>Edit</button>
              <button className="icon-btn" aria-label={`Delete ${provider.name}`} onClick={() => onDelete(provider.id)}><Trash2 size={15} /></button>
            </div>
          ))}
        </section>

        <section className="panel ai-settings">
          <div className="panel-head"><h2>AI settings</h2><span>Controls generated descriptions</span></div>
          <div className="ai-fields">
            <label>Language
              <select value={String(settings.aiLanguage || 'en')} onChange={(event) => onSaveSetting({ aiLanguage: event.target.value })} aria-label="AI description language">
                {AI_LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </label>
            <div className="ai-automations">
              <label className="settings-check"><input type="checkbox" checked={Boolean(settings.patreonAutoIdentify)} onChange={(event) => onSaveSetting({ patreonAutoIdentify: event.target.checked })} /> Auto identify new posts</label>
              <label className="settings-check"><input type="checkbox" checked={Boolean(settings.patreonAutoDiscover)} onChange={(event) => onSaveSetting({ patreonAutoDiscover: event.target.checked })} /> Auto discover products from new posts</label>
            </div>
          </div>
          <p className="muted small">Original keeps the model in the source language. Any other choice writes new AI descriptions in that language. Both automations start at the end of post sync.</p>
        </section>
        </div>
      </div>
    </div>
  );
}

export function AboutPanel({ onOpenAi }: { onOpenAi: () => void }) {
  return (
    <div className="about-panel">
      <div className="about-hero"><img src="/media/hero.png" alt="Foundry Sonar artwork" /><div><h2>A discovery console for the Foundry catalog</h2><p>Foundry lists packages alphabetically. Sonar keeps a dated copy of that catalog so you can see what appeared, what changed, and what matters to your own table.</p></div></div>
      <div className="about-grid">
        <section className="panel">
          <h3>How it works</h3>
          <p>A local service reads the public Foundry package pages, stores each observation in SQLite and serves a searchable UI from that snapshot. Browsing stays fast and works even when the catalog site is slow.</p>
        </section>
        <section className="panel">
          <h3>What you can do</h3>
          <p>Order by update time, filter by type and Foundry version, save views, watch packages, and read source media from Foundry, GitHub and Patreon. Scan your own install to see what is installed and which modules support your systems.</p>
        </section>
        <section className="panel">
          <h3>What it cannot know</h3>
          <p>The public site exposes HTML instead of a JSON API, so a layout change can break collection until the parser is updated. Protected premium packages have no public download URL and must be installed through Foundry after entitlement.</p>
        </section>
        <section className="panel">
          <h3>AI summaries</h3>
          <p>Open a package and ask for a summary. Sonar sends only the facts it already collected to the provider you configure, then stores the answer beside that package. It does not browse the web for the model.</p>
          <button className="ghost" onClick={onOpenAi}><Sparkles size={14} /> Open AI</button>
        </section>
      </div>
    </div>
  );
}

export function LocalPanel({ dataPath, systems, moduleCount, busy, onFavorite, onScan, onSelect }: {
  dataPath: string;
  systems: LocalSystem[];
  moduleCount: number;
  busy: boolean;
  onFavorite: (id: string, favorite: boolean) => void;
  onScan: () => void;
  onSelect: (id: string) => void;
}) {
  const favorites = systems.filter((system) => system.favorite).length;
  return (
    <div className="local-panel">
      <div className="panel">
        <div className="panel-head">
          <div className="local-head-main">
            <h2>Installed systems</h2>
            <span>{dataPath}</span>
          </div>
          <div className="local-head-actions">
            <div className="local-summary">
              <span><strong>{systems.length}</strong> systems detected</span>
              <span><strong>{moduleCount}</strong> modules detected</span>
              <span><strong>{favorites}</strong> favorite systems</span>
            </div>
            <button className="ghost" onClick={onScan} disabled={busy}><RefreshCw size={14} className={busy ? 'spin' : ''} /> {busy ? 'Scanning' : 'Rescan'}</button>
          </div>
        </div>
        <div className="local-systems">
          <table className="local-systems-table">
            <thead>
              <tr><th>System</th><th>Installed</th><th>Catalog</th><th>Updated</th><th>Mods</th></tr>
            </thead>
            <tbody>
              {systems.map((system) => (
                <tr key={system.id}>
                  <td>
                    <div className="local-system-cell">
                      <button className={`star ${system.favorite ? 'on' : ''}`} onClick={() => onFavorite(system.id, !system.favorite)} aria-label="Toggle favorite system">
                        <Star size={16} fill={system.favorite ? 'currentColor' : 'none'} />
                      </button>
                      <span className="local-system-title">{system.title || system.id}<small>{system.id}</small></span>
                    </div>
                  </td>
                  <td className="mono">{system.version || '-'}</td>
                  <td className="mono">{system.availableVersion || '-'}</td>
                  <td>{system.availableUpdatedAt ? relative(system.availableUpdatedAt) : 'unknown'}</td>
                  <td>
                    <button
                      className="local-module-chip"
                      onClick={() => onSelect(system.id)}
                      aria-label={`View ${system.moduleCount || 0} modules for ${system.title || system.id}`}
                      title={`View modules for ${system.title || system.id}`}
                    ><Package size={12} /> {system.moduleCount || 0}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
