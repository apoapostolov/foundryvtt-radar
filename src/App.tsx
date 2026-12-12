import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { api } from './api';
import {
  ActivityFeed, CardGrid, DetailDrawer, EmptyState, FilterBar, ImageLightbox, Metric, PackageCard,
  PackageTable, SettingsPanel, Sidebar, SyncToast, TopBar,
  type ViewId,
} from './components';
import { AboutPanel, AIPanel, GalleryPanel, LocalPanel, PatreonPanel, ServicesPanel, UpdatesPanel } from './Panels';
import { HistoryPanel } from './HistoryPanel';
import { ReviewDrawer } from './ReviewDrawer';
import { PatreonCreatorDrawer } from './PatreonCreatorDrawer';
import { StoreDrawer, StoreFeedPanel, storeProductFromPackage } from './StoreFeed';
import { OperationDrawer, ToastStack, type Operation, type OperationItem, type OperationKind, type Toast } from './Operations';
import type {
  CacheStats, CachedSummary, Detail, FeedEvent, GalleryItem, LlmPreset, LlmProvider, LlmSummary, LocalModule, LocalSystem,
  BackupFile, Package, PackageReview, PatreonArtifactScanStatus, PatreonConfig, PatreonCreator, PatreonIdentifyStatus, PatreonMetadataSyncStatus, PatreonPost, PatreonPostArtifact, PatreonPostSyncStatus, PatreonProductDiscoveryStatus, PatreonStatus, Preset, Preview, Stats, StoreFeed, UpdateHistory, UpdateItem, UpdateResult,
} from './types';

type DropdownFilters = { source: string; installed: string; generation: string; sort: string; nw: string };

const DROPDOWN_STORAGE_KEY = 'sonar.viewDropdowns';
const DROPDOWN_VIEWS: ViewId[] = ['radar', 'new', 'updated', 'watchlist', 'hidden', 'ignored', 'favorites', 'installedModules'];
const DROPDOWN_DEFAULTS: Partial<Record<ViewId, DropdownFilters>> = Object.fromEntries(
  DROPDOWN_VIEWS.map((id) => [id, { source: 'all', installed: '', generation: '', sort: id === 'new' ? 'updated' : 'score', nw: '7d' }]),
);

function defaultDropdowns(view: ViewId): DropdownFilters {
  return DROPDOWN_DEFAULTS[view] || { source: 'all', installed: '', generation: '', sort: 'score', nw: '7d' };
}

function loadDropdowns(): Partial<Record<ViewId, DropdownFilters>> {
  try {
    const raw = JSON.parse(localStorage.getItem(DROPDOWN_STORAGE_KEY) || '{}');
    const loaded: Partial<Record<ViewId, DropdownFilters>> = {};
    for (const view of DROPDOWN_VIEWS) {
      const saved = raw?.[view];
      if (!saved || typeof saved !== 'object') continue;
      const fallback = defaultDropdowns(view);
      loaded[view] = {
        source: typeof saved.source === 'string' ? saved.source : fallback.source,
        installed: typeof saved.installed === 'string' ? saved.installed : fallback.installed,
        generation: typeof saved.generation === 'string' ? saved.generation : fallback.generation,
        sort: typeof saved.sort === 'string' ? saved.sort : fallback.sort,
        nw: typeof saved.nw === 'string' ? saved.nw : fallback.nw,
      };
    }
    return loaded;
  } catch {
    return {};
  }
}

function saveDropdowns(values: Partial<Record<ViewId, DropdownFilters>>) {
  try { localStorage.setItem(DROPDOWN_STORAGE_KEY, JSON.stringify(values)); } catch { /* storage can be disabled */ }
}

function compactCount(value: number): string {
  const count = Math.max(0, Number(value) || 0);
  if (count < 10000) return count.toLocaleString('en-US');
  if (count < 1000000) return `${Math.floor(count / 1000)}K`;
  return `${Math.floor(count / 100000) / 10}M`;
}

function buildParams(view: ViewId, state: {
  type: string; q: string; sort: string; generation: string; installed: string; compat: boolean; system: string; source: string; nw: string; limit?: number;
}): URLSearchParams {
  const params = new URLSearchParams();
  params.set('limit', String(state.limit || 300));
  params.set('sort', state.sort);
  params.set('order', state.sort === 'name' || state.sort === 'author' ? 'asc' : 'desc');
  if (state.type) params.set('type', state.type);
  if (state.source && state.source !== 'all') params.set('source', state.source);
  if (state.q) params.set('q', state.q);
  if (state.generation) params.set('generation', state.generation);
  if (state.installed === 'pending') params.set('pending', '1');
  else if (state.installed) params.set('installed', state.installed === 'installed' ? '1' : '0');
  if (state.compat) params.set('compatible', '1');
  if (state.system) params.set('system', state.system);
  params.set('muted', view === 'hidden' ? '1' : '0');
  if (view === 'new') { params.set('new', '1'); params.set('nw', state.nw || '7d'); }
  if (view === 'updated') params.set('changed', '1');
  if (view === 'watchlist') params.set('watch', '1');
  if (view === 'favorites') {
    params.set('type', 'system');
    if (!state.installed) params.set('installed', '1');
  }
  if (view === 'installedModules') {
    params.set('type', 'module');
    params.set('installed', '1');
  }
  if (view === 'ignored') params.set('ignoreUpdates', '1');
  return params;
}

const TITLES: Record<ViewId, string> = {
  radar: 'Discover Foundry VTT Packages',
  new: 'New arrivals',
  updated: 'Recently updated',
  watchlist: 'Your watchlist',
  activity: 'Activity feed',
  hidden: 'Muted packages',
  ignored: 'Ignored updates',
  favorites: 'Installed systems',
  local: 'Installed systems',
  installedModules: 'Installed modules',
  updates: 'Updates available',
  history: 'Update history',
  gallery: 'Product media',
  patreonCreators: 'Patreon creators',
  patreonPosts: 'Patreon posts',
  store: 'Store feed',
  services: 'Services',
  ai: 'AI providers',
  about: 'About Sonar',
};


const UPDATE_ERROR_LABEL: Record<string, string> = {
  protected: 'You do not have access to this update right now.',
  no_download: 'This package has no public download. Open its creator page.',
  remote: 'Remote install',
  not_installed: 'Not installed',
  invalid_path: 'Invalid install path',
  manifest: 'Manifest unavailable',
  download_failed: 'Download failed',
  server: 'Service error',
};

function friendlyOperationError(
  raw: string,
  key: string,
  kind: OperationKind,
  updates: UpdateItem[],
  items: Package[],
  selected: Package | null,
): string {
  const message = String(raw || '');
  const update = updates.find((item) => item.key === key);
  const pkg = items.find((item) => item.key === key) || (selected?.key === key ? selected : null);
  const source = update?.protectedSource || (pkg?.source === 'store' ? 'store' : null) || (pkg?.postAt ? 'patreon' : null);

  if (/protected content/i.test(message)) {
    if (source === 'patreon') return 'Your Patreon access does not cover this update right now. Open the creator page to check your membership.';
    if (source === 'store') return 'This Foundry Store item is paid or protected. Open the product page to check access.';
    return 'You do not have access to update this right now.';
  }
  if (/no public download/i.test(message)) return 'This package has no public download. Open its creator page.';
  if (/remote install/i.test(message)) return 'This package is installed on a remote Foundry instance. Manage it from the Foundry UI.';
  if (/Request failed: 5\d\d|Download HTTP 5\d\d|HTTP 5\d\d/i.test(message)) {
    if (update?.protected || source) {
      if (source === 'patreon') return 'Your Patreon access does not cover this update right now. Open the creator page to check your membership.';
      if (source === 'store') return 'This Foundry Store item is paid or protected. Open the product page to check access.';
      return 'You do not have access to update this right now.';
    }
    if (kind === 'uninstall') return 'The local install could not be changed. Try again in a moment.';
    return 'The service could not complete this request. Try again in a moment.';
  }
  return message;
}

const OP_VERB: Record<OperationKind, string> = {
  install: 'installing',
  update: 'updating',
  uninstall: 'uninstalling',
  preview: 'previewing',
};

const SUBTITLES: Record<ViewId, string> = {
  radar: 'Every system, module and world, ordered by what changed most recently.',
  new: 'Packages that first appeared in the catalog inside the selected window.',
  updated: 'Packages whose catalog version changed inside your update window.',
  watchlist: 'Packages you starred for a closer look.',
  hidden: 'Packages you muted from the normal browse view.',
  ignored: 'Packages hidden from the updates list until you clear their ignore flag.',
  activity: 'New arrivals and version updates from the cached snapshot history.',
  favorites: 'Systems detected in your configured Foundry installation.',
  local: 'Systems detected in your configured Foundry installation.',
  installedModules: 'Modules detected in your configured Foundry installation.',
  updates: 'Local modules with a newer version in the cached catalog.',
  history: 'Applied updates, version changes, backups and failures.',
  gallery: 'Images and video from the product page, arranged like a chat media group.',
  patreonCreators: 'Creators you support, with cached hero images and post counts.',
  patreonPosts: 'Cached posts from the creators you support, with product news identification.',
  store: 'Public Marketplace products with prices and direct product links.',
  services: 'Connect accounts that extend Sonar with creator posts and store data.',
  ai: 'Connect a local or hosted model to summarize packages from the facts already in Sonar.',
  about: 'What this catalog does, how it gets its data, and where its limits are.',
};

export default function App() {
  const [view, setView] = useState<ViewId>('radar');
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [dropdownsByView, setDropdownsByView] = useState(loadDropdowns);
  const dropdowns = dropdownsByView[view] || defaultDropdowns(view);
  const source = dropdowns.source;
  const sort = dropdowns.sort;
  const generation = dropdowns.generation;
  const installed = dropdowns.installed;
  const nw = dropdowns.nw;
  const setDropdown = (key: keyof DropdownFilters, value: string) => setDropdownsByView((current) => {
    const next = { ...current, [view]: { ...defaultDropdowns(view), ...current[view], [key]: value } };
    saveDropdowns(next);
    return next;
  });
  const setSource = (value: string) => setDropdown('source', value);
  const setSort = (value: string) => setDropdown('sort', value);
  const setGeneration = (value: string) => setDropdown('generation', value);
  const setInstalled = (value: string) => setDropdown('installed', value);
  const setNw = (value: string) => setDropdown('nw', value);
  const [compat, setCompat] = useState(false);
  const [system, setSystem] = useState('');
  const [mode, setMode] = useState<'grid' | 'table'>(() => {
    const saved = localStorage.getItem('radar.mode');
    return saved === 'grid' || saved === 'table' ? saved : 'table';
  });
  const [items, setItems] = useState<Package[]>([]);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(300);
  const [events, setEvents] = useState<FeedEvent[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [settings, setSettings] = useState<Record<string, string | number | boolean>>({});
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [localSystems, setLocalSystems] = useState<LocalSystem[]>([]);
  const [galleryItems, setGalleryItems] = useState<GalleryItem[]>([]);
  const [storeFeed, setStoreFeed] = useState<StoreFeed | null>(null);
  const [storeSort, setStoreSort] = useState<'updated' | 'seen' | 'price'>(() => {
    const saved = localStorage.getItem('sonar.storeSort');
    return saved === 'updated' || saved === 'seen' || saved === 'price' ? saved : 'updated';
  });
  const [storeBusy, setStoreBusy] = useState(false);
  const [storeLoadingMore, setStoreLoadingMore] = useState(false);
  const [serviceBusy, setServiceBusy] = useState(false);
  const [serviceMessage, setServiceMessage] = useState<string | null>(null);
  const [patreonStatus, setPatreonStatus] = useState<PatreonStatus | null>(null);
  const [patreonConfig, setPatreonConfig] = useState<PatreonConfig | null>(null);
  const [patreonBusy, setPatreonBusy] = useState(false);
  const [patreonPosts, setPatreonPosts] = useState<PatreonPost[]>([]);
  const [patreonPostsTotal, setPatreonPostsTotal] = useState(0);
  const [patreonPostsLoading, setPatreonPostsLoading] = useState(false);
  const [patreonCreators, setPatreonCreators] = useState<PatreonCreator[]>([]);
  const [patreonPostSync, setPatreonPostSync] = useState<PatreonPostSyncStatus | null>(null);
  const [patreonMetadataSync, setPatreonMetadataSync] = useState<PatreonMetadataSyncStatus | null>(null);
  const [patreonArtifactScan, setPatreonArtifactScan] = useState<PatreonArtifactScanStatus | null>(null);
  const [patreonIdentify, setPatreonIdentify] = useState<PatreonIdentifyStatus | null>(null);
  const [patreonProductDiscovery, setPatreonProductDiscovery] = useState<PatreonProductDiscoveryStatus | null>(null);
  const [patreonCreatorId, setPatreonCreatorId] = useState<string | null>(null);
  const lastProductDiscoveryFinished = useRef<string | null>(null);
  const lastIdentifyFinished = useRef<string | null>(null);
  const lastPostSyncFinished = useRef<string | null>(null);
  const lastPostSyncStarted = useRef<string | null>(null);
  const lastPatreonPosts = useRef(0);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [providers, setProviders] = useState<LlmProvider[]>([]);
  const [providerPresets, setProviderPresets] = useState<LlmPreset[]>([]);
  const [summary, setSummary] = useState<LlmSummary | CachedSummary | null>(null);
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [localModules, setLocalModules] = useState<LocalModule[]>([]);
  const [updates, setUpdates] = useState<UpdateItem[]>([]);
  const [updateHistory, setUpdateHistory] = useState<UpdateHistory[]>([]);
  const [selectedUpdates, setSelectedUpdates] = useState<Set<string>>(new Set());
  const [updateResults, setUpdateResults] = useState<UpdateResult[]>([]);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [localBusy, setLocalBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncPhase, setSyncPhase] = useState('');
  const [syncCounts, setSyncCounts] = useState<Record<string, number | string> | undefined>();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [reviewEventId, setReviewEventId] = useState<number | null>(null);
  const [storeZoom, setStoreZoom] = useState<{ url: string; caption: string; source: string } | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [packageReview, setPackageReview] = useState<PackageReview | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [operationId, setOperationId] = useState<number | null>(null);
  const [operationOpen, setOperationOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const operationCounter = useRef(0);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const railTimer = useRef<number | null>(null);
  const [rail, setRail] = useState({ height: 40, top: 0, visible: false });

  const startRailDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const element = contentRef.current;
    if (!element) return;
    const railElement = event.currentTarget;
    railElement.setPointerCapture(event.pointerId);
    const startY = event.clientY;
    const startScroll = element.scrollTop;
    const travel = Math.max(1, element.clientHeight - rail.height);
    const ratio = (element.scrollHeight - element.clientHeight) / travel;
    const move = (pointer: PointerEvent) => {
      element.scrollTop = startScroll + (pointer.clientY - startY) * ratio;
      updateRail();
    };
    const stop = () => {
      if (railElement.hasPointerCapture(event.pointerId)) railElement.releasePointerCapture(event.pointerId);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };

  const refreshMeta = useCallback(async () => {
    try {
      const [bootstrap, feed, local, available, media, store, patreon, patreonConfigResult, patreonFeed, patreonCreatorsResult, savedViews, llm, cache, backupResult] = await Promise.all([
        api.bootstrap(), api.events(100), api.local(), api.updates(), api.gallery(),
        api.storeProducts(storeSort), api.patreonStatus(), api.patreonConfig(), api.patreonPosts(), api.patreonCreators(), api.presets(), api.llmProviders(), api.cacheStats(), api.backupList(),
      ]);
      setStats(bootstrap.stats);
      setSettings(bootstrap.settings);
      setCacheStats(cache);
      setBackups(backupResult.items);
      setEvents(feed.items);
      setLocalSystems(local.systems);
      setLocalModules(local.modules);
      setUpdates(available.items);
      setUpdateHistory(available.history);
      setGalleryItems(media.items);
      setStoreFeed(store);
      setPatreonStatus(patreon);
      setPatreonConfig(patreonConfigResult);
      setPatreonPosts(patreonFeed.items);
      setPatreonPostsTotal(patreonFeed.total);
      setPatreonCreators(patreonCreatorsResult.items);
      setPresets(savedViews.items);
      setProviders(llm.items);
      setProviderPresets(llm.presets);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [storeSort]);

  const loadMorePatreonPosts = async () => {
    if (patreonPostsLoading || patreonPosts.length >= patreonPostsTotal) return;
    setPatreonPostsLoading(true);
    try {
      const next = await api.patreonPosts(500, patreonPosts.length);
      setPatreonPosts((current) => [...current, ...next.items]);
      setPatreonPostsTotal(next.total);
    } catch (err) { setError((err as Error).message); }
    finally { setPatreonPostsLoading(false); }
  };

  const loadMoreStore = useCallback(async () => {
    if (!storeFeed || storeFeed.items.length >= storeFeed.stats.total) return;
    setStoreLoadingMore(true);
    try {
      const next = await api.storeProducts(storeSort, 300, storeFeed.items.length);
      setStoreFeed((current) => current ? { ...next, items: [...current.items, ...next.items] } : next);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setStoreLoadingMore(false);
    }
  }, [storeFeed, storeSort]);

  const refreshPackages = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.packages(buildParams(view, { type, q, sort, generation, installed, compat, system, source, nw, limit }));
      setItems(result.items);
      setTotal(result.total);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [view, type, q, sort, generation, installed, compat, system, source, nw, limit]);

  const updateRail = useCallback(() => {
    const element = contentRef.current;
    if (!element) return;
    const ratio = element.clientHeight / Math.max(1, element.scrollHeight);
    const height = Math.max(40, element.clientHeight * ratio);
    const maxScroll = element.scrollHeight - element.clientHeight;
    const top = maxScroll > 0 ? (element.scrollTop / maxScroll) * (element.clientHeight - height) : 0;
    setRail({ height, top, visible: true });
    if (railTimer.current) window.clearTimeout(railTimer.current);
    railTimer.current = window.setTimeout(() => setRail((current) => ({ ...current, visible: false })), 900);
  }, []);

  useEffect(() => {
    const element = contentRef.current;
    if (!element) return;
    element.addEventListener('scroll', updateRail, { passive: true });
    const observer = new ResizeObserver(updateRail);
    observer.observe(element);
    updateRail();
    return () => {
      element.removeEventListener('scroll', updateRail);
      observer.disconnect();
      if (railTimer.current) window.clearTimeout(railTimer.current);
    };
  }, [updateRail]);

  useEffect(() => { refreshMeta(); }, [refreshMeta]);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const [status, metadata, artifacts, identify, products] = await Promise.all([api.patreonPostSyncStatus(), api.patreonMetadataSyncStatus(), api.patreonArtifactScanStatus(), api.patreonIdentifyStatus(), api.patreonProductDiscoveryStatus()]);
        if (!active) return;
        setPatreonPostSync(status);
        setPatreonMetadataSync(metadata);
        setPatreonArtifactScan(artifacts);
        setPatreonIdentify(identify);
        setPatreonProductDiscovery(products);
        if (identify.finishedAt && identify.finishedAt !== lastIdentifyFinished.current) {
          lastIdentifyFinished.current = identify.finishedAt;
          const id = ++operationCounter.current;
          setToasts((current) => [...current, { id, message: `Identified ${identify.processed} Patreon posts · ${identify.relevant} product announcements`, tone: 'success' as const }].slice(-6));
          if (identify.errors.length) setError(identify.errors[0]);
          void refreshMeta();
        }
        if (products.finishedAt && products.finishedAt !== lastProductDiscoveryFinished.current) {
          lastProductDiscoveryFinished.current = products.finishedAt;
          void refreshMeta();
        }
        if (status.startedAt && status.startedAt !== lastPostSyncStarted.current) {
          lastPostSyncStarted.current = status.startedAt;
          lastPostSyncFinished.current = null;
          lastPatreonPosts.current = 0;
        }
        if (status.postsSeen - lastPatreonPosts.current >= 20) {
          lastPatreonPosts.current = status.postsSeen;
          void refreshMeta();
        }
        if (status.finishedAt && status.finishedAt !== lastPostSyncFinished.current) {
          lastPostSyncFinished.current = status.finishedAt;
          lastPatreonPosts.current = status.postsSeen;
          void refreshMeta();
        }
      } catch { /* keep the last known state during transient API errors */ }
    };
    void poll();
    const timer = window.setInterval(poll, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [refreshMeta]);

  useEffect(() => {
    setLimit(300);
    if (view === 'installedModules') setType('module');
  }, [view, type, q, generation, installed, compat, system, source, nw]);
  useEffect(() => { localStorage.setItem('radar.mode', mode); }, [mode]);
  useEffect(() => {
    const timer = setTimeout(refreshPackages, q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [refreshPackages, q]);

  useEffect(() => {
    const source = new EventSource('/api/stream');
    source.onmessage = (message) => {
      let payload: { type?: string; phase?: string; feed?: string; state?: string; counts?: Record<string, number | string> };
      try { payload = JSON.parse(message.data); } catch { return; }
      if (payload.type !== 'sync') return;
      if (payload.phase === 'feeds-start') {
        setSyncing(true);
        setSyncPhase('Starting');
        setSyncCounts(payload.counts || { public: 'queued', store: 'queued', patreon: 'queued' });
      }
      if (payload.phase === 'feed-progress' && payload.feed) {
        setSyncCounts((current) => ({ ...current, [payload.feed!]: payload.state || 'running' }));
      }
      if (payload.phase === 'feeds-done' || payload.phase === 'feeds-error') {
        setSyncing(false);
        setSyncPhase('');
        setSyncCounts(payload.counts);
        refreshMeta();
        refreshPackages();
      }
      if (payload.phase === 'done' || payload.phase === 'error') setSyncCounts(payload.counts);
    };
    return () => source.close();
  }, [refreshMeta, refreshPackages]);

  useEffect(() => {
    if (!syncing) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const status = await api.syncStatus();
        if (cancelled) return;
        setSyncCounts(status.feeds);
        if (!status.running) {
          setSyncing(false);
          setSyncPhase('');
          refreshMeta();
          refreshPackages();
        }
      } catch { /* SSE is the primary channel; polling is the fallback */ }
    };
    void poll();
    const timer = setInterval(poll, 2000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [syncing, refreshMeta, refreshPackages]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (event.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        event.preventDefault();
        if (searchRef.current?.isConnected) searchRef.current.focus();
      }
      if (event.key === 'Escape') { setSelectedKey(null); setSettingsOpen(false); setReviewEventId(null); setPatreonCreatorId(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const selected = useMemo(() => items.find((pkg) => pkg.key === selectedKey) || null, [items, selectedKey]);
  const selectedStore = selected?.source === 'store' ? storeProductFromPackage(selected) : null;

  const openPackage = async (pkgOrKey: Package | string) => {
    const key = typeof pkgOrKey === 'string' ? pkgOrKey : pkgOrKey.key;
    setSelectedKey(key);
    setNotice(null);
    setStoreZoom(null);
    if (typeof pkgOrKey !== 'string' && pkgOrKey.source === 'store') return;
    setDetail(null);
    setPreview(null);
    setPackageReview(null);
    setSummary(null);
    try { setDetail(await api.detail(key)); } catch { setDetail({}); }
    try { setPreview(await api.preview(key)); } catch { setPreview(null); }
    api.packageReview(key).then(setPackageReview).catch(() => setPackageReview(null));
    const hasProvider = providers.some((provider) => provider.enabled);
    try {
      const cached = (await api.llmSummary(key)).summary;
      setSummary(cached);
      if (!cached && hasProvider) {
        setSummaryBusy(true);
        api.summarize(key)
          .then((result) => setSummary(result))
          .catch(() => { /* keep the source description until a provider is ready */ })
          .finally(() => setSummaryBusy(false));
      }
    } catch { setSummary(null); }
  };

  const patchPackage = async (key: string, patch: Partial<Package>) => {
    try {
      const result = await api.mark(key, patch);
      setItems((current) => current.map((pkg) => pkg.key === key ? { ...pkg, ...result.package } : pkg));
      refreshMeta();
    } catch (err) { setError((err as Error).message); }
  };

  const triggerSync = async () => {
    setSyncing(true);
    setSyncPhase('Starting');
    setError(null);
    try {
      const result = await api.syncFeeds();
      if (result.reason === 'already-running') setSyncPhase('Already running');
    } catch (err) { setSyncing(false); setSyncPhase(''); setError((err as Error).message); }
  };

  const rescanLocal = async () => {
    setLocalBusy(true);
    try {
      const result = await api.scanLocal();
      await refreshMeta();
      await refreshPackages();
      pushToast(`Local scan found ${result.systems} systems and ${result.modules} modules`, 'success');
      setError(null);
    } catch (err) {
      setError((err as Error).message);
      pushToast(`Local scan failed: ${(err as Error).message}`, 'error');
    } finally { setLocalBusy(false); }
  };

  const rollbackUpdate = async (id: number) => {
    setUpdateBusy(true);
    try { await api.rollback(id); await refreshMeta(); } catch (err) { setError((err as Error).message); }
    finally { setUpdateBusy(false); }
  };

  const dismissToast = useCallback((id: number) => setToasts((current) => current.filter((toast) => toast.id !== id)), []);
  const clearSyncToast = useCallback(() => setSyncCounts(undefined), []);
  const pushToast = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    const id = ++operationCounter.current;
    setToasts((current) => [...current, { id, message, tone }].slice(-6));
  }, []);

  const scanArtifacts = async () => {
    try { setPatreonArtifactScan(await api.scanPatreonArtifacts()); }
    catch (err) { setError((err as Error).message); }
  };

  const installArtifact = (artifact: PatreonPostArtifact) => {
    const label = artifact.name || artifact.kind;
    void runOperation('install', [{ id: artifact.package_key || artifact.url, label }], async (item) => {
      const result = artifact.package_key
        ? await api.install(item.id)
        : await api.installArtifact(artifact.url, label);
      if (result.error) throw new Error(result.error);
      return { detail: `${result.status}${result.version ? ` · ${result.version}` : ''}` };
    });
  };

  const identifyPatreon = async () => {
    try {
      const status = await api.identifyPatreonPosts(500);
      setPatreonIdentify(status);
      if (status.errors.length) setError(status.errors[0]);
    } catch (err) { setError((err as Error).message); }
  };

  const discoverProducts = async () => {
    try {
      const status = await api.startPatreonProductDiscovery(500);
      setPatreonProductDiscovery(status);
      if (status.errors.length) setError(status.errors[0]);
    } catch (err) { setError((err as Error).message); }
  };

  const patchOperation = useCallback((id: number, patch: Partial<Operation>) => {
    setOperations((current) => current.map((operation) => operation.id === id ? { ...operation, ...patch } : operation));
  }, []);

  const patchOperationItem = useCallback((id: number, itemId: string, patch: Partial<OperationItem>) => {
    setOperations((current) => current.map((operation) => operation.id === id
      ? { ...operation, items: operation.items.map((item) => item.id === itemId ? { ...item, ...patch } : item) }
      : operation));
  }, []);

  const runOperation = useCallback(async (
    kind: OperationKind,
    inputs: { id: string; label: string }[],
    task: (item: { id: string; label: string }) => Promise<{ detail?: string }>,
  ) => {
    const id = ++operationCounter.current;
    const startedAt = new Date().toISOString();
    const uniqueInputs = inputs.filter((item, index) => inputs.findIndex((candidate) => candidate.id === item.id) === index);
    setOperations((current) => [{
      id, kind, state: 'running' as const, startedAt,
      items: uniqueInputs.map((item) => ({ ...item, status: 'queued' as const })),
    }, ...current].slice(0, 12));
    setOperationId(id);
    setOperationOpen(true);
    pushToast(`Started ${OP_VERB[kind]} ${uniqueInputs.length} ${uniqueInputs.length === 1 ? 'package' : 'packages'}.`);
    let failed = 0;
    for (const item of uniqueInputs) {
      patchOperationItem(id, item.id, { status: 'active', detail: 'Working now' });
      try {
        const result = await task(item);
        patchOperationItem(id, item.id, { status: 'done', detail: result.detail || 'Done' });
      } catch (err) {
        failed += 1;
        patchOperationItem(id, item.id, { status: 'error', detail: friendlyOperationError((err as Error).message, item.id, kind, updates, items, selected) });
      }
    }
    patchOperation(id, { state: failed ? 'failed' : 'done', finishedAt: new Date().toISOString() });
    pushToast(failed
      ? `Finished ${OP_VERB[kind]} with ${failed} ${failed === 1 ? 'error' : 'errors'}.`
      : `Finished ${OP_VERB[kind]} ${uniqueInputs.length} ${uniqueInputs.length === 1 ? 'package' : 'packages'}.`,
    failed ? 'error' : 'success');
    await refreshMeta();
    await refreshPackages();
  }, [patchOperation, patchOperationItem, pushToast, refreshMeta, refreshPackages]);

  const applyUpdate = async (keys: string[], dryRun: boolean) => {
    if (!keys.length) return;
    setUpdateBusy(true);
    setUpdateResults([]);
    try {
      const inputs = keys.map((key) => ({ id: key, label: updates.find((item) => item.key === key)?.name || key }));
      await runOperation(dryRun ? 'preview' : 'update', inputs, async (item) => {
        const result = await api.applyUpdates([item.id], dryRun);
        const outcome = result.results[0];
        if (!outcome) throw new Error('No result returned');
        if (outcome.status === 'error') throw new Error(UPDATE_ERROR_LABEL[outcome.code || ''] || outcome.error || 'Update failed');
        return { detail: dryRun ? `${outcome.fromVersion || '?'} → ${outcome.toVersion || '?'}` : `Updated to ${outcome.toVersion || '?'}` };
      });
      if (!dryRun) setSelectedUpdates(new Set());
    } finally { setUpdateBusy(false); }
  };

  const uninstallPackages = async (keys: string[]) => {
    if (!keys.length) return;
    const inputs = keys.map((key) => ({ id: key, label: updates.find((item) => item.key === key)?.name || key }));
    await runOperation('uninstall', inputs, async (item) => {
      const result = await api.uninstall(item.id);
      return { detail: result.recycleOutcome || `Removed ${result.folder}` };
    });
    setSelectedUpdates(new Set());
  };

  const summarizePackage = async (force: boolean) => {
    if (!selectedKey) return;
    setSummaryBusy(true);
    try {
      const result = await api.summarize(selectedKey, force);
      setSummary(result);
      setError(null);
    } catch (err) { setError((err as Error).message); } finally { setSummaryBusy(false); }
  };

  const saveProvider = async (input: Record<string, string | number | boolean>, id?: number) => {
    setAiBusy(true);
    setAiMessage(null);
    try {
      const result = await api.saveLlmProvider(input, id);
      setAiMessage(`Saved ${result.name} (${result.model}).`);
      await refreshMeta();
      return result;
    } catch (err) { setAiMessage((err as Error).message); } finally { setAiBusy(false); }
  };

  const testProvider = async (id: number) => {
    setAiBusy(true);
    try {
      const result = await api.testLlmProvider(id);
      setAiMessage(`OK from ${result.provider.name}: ${result.reply}`);
    } catch (err) { setAiMessage((err as Error).message); } finally { setAiBusy(false); }
  };

  const showSystemModules = (id: string) => {
    setSystem(id);
    setType('module');
    setView('installedModules');
  };

  const patreonCachedPostCount = patreonCreators.reduce((total, creator) => total + (Number(creator.post_count) || 0), 0);
  const patreonKnownPostCount = patreonCreators.reduce((total, creator) => total + Math.max(Number(creator.post_total) || 0, Number(creator.post_count) || 0), 0);

  return (
    <div className="app">
      <Sidebar
        view={view} setView={setView} stats={stats}
        localSystems={localSystems} localModuleCount={localModules.length} updateCount={updates.length}
        galleryItems={galleryItems}
        patreonCreatorCount={patreonCreators.length}
        patreonPostCount={`${compactCount(patreonCachedPostCount)}/${compactCount(patreonKnownPostCount)}`}
        onSelectSystem={showSystemModules}
        onFavoriteSystem={async (id, favorite) => {
          try {
            const result = await api.favoriteLocal(id, favorite);
            setLocalSystems(result.systems);
            refreshMeta();
            refreshPackages();
          } catch (err) { setError((err as Error).message); }
        }}
      />
      <main className="main">
        <TopBar
          onSync={triggerSync} syncing={syncing} syncPhase={syncPhase}
          onSettings={() => setSettingsOpen(true)}
          onAi={() => setView('ai')}
          onServices={() => setView('services')}
        />
        <div className="content" ref={contentRef} tabIndex={0} onMouseMove={() => { if (!rail.visible) updateRail(); }}>
          <div className="hero">
            <div>
              <h1>{['radar', 'new', 'updated', 'watchlist', 'hidden'].includes(view)
                ? (type === 'module' ? 'Discover Foundry VTT Modules'
                  : type === 'system' ? 'Discover Foundry VTT Systems'
                    : type === 'world' ? 'Discover Foundry VTT Worlds'
                      : TITLES[view])
                : TITLES[view]}</h1>
              <p>{SUBTITLES[view]}</p>
            </div>
            <div className="metrics">
              <Metric label="Tracked" value={stats?.total || 0} />
              <Metric label="New this week" value={stats?.newWeek || 0} tone="new" />
              <Metric label="Updated this week" value={stats?.changedWeek || 0} tone="changed" />
              <Metric label="Updates ready" value={updates.length} tone="watch" />
            </div>
          </div>

          {error && <div className="error-bar">{error} <button onClick={() => { setError(null); void refreshMeta(); void refreshPackages(); }}>retry</button></div>}

          {view === 'updates' ? (
            <UpdatesPanel
              items={updates} selected={selectedUpdates}
              setSelected={setSelectedUpdates} onApply={applyUpdate} onOpen={(key) => void openPackage(key)} busy={updateBusy}
              results={updateResults} onScan={rescanLocal}
              onIgnore={(key) => patchPackage(key, { ignoreUpdates: 1 }).then(() => refreshMeta())}
              onUninstall={(key) => {
                const label = updates.find((item) => item.key === key)?.name || key;
                if (!window.confirm(`Move ${label} into the Recycle Bin?`)) return;
                void uninstallPackages([key]);
              }}
              onUninstallMany={(keys) => {
                if (!window.confirm(`Move ${keys.length} installed ${keys.length === 1 ? 'module' : 'modules'} into the Recycle Bin?`)) return;
                void uninstallPackages(keys);
              }}
            />
          ) : view === 'history' ? (
            <HistoryPanel items={updateHistory} busy={updateBusy} onRollback={rollbackUpdate} />
          ) : view === 'gallery' ? (
            <GalleryPanel items={galleryItems} />
          ) : view === 'patreonCreators' || view === 'patreonPosts' ? (
            <PatreonPanel
              section={view === 'patreonCreators' ? 'creators' : 'posts'}
              status={patreonStatus} creators={patreonCreators} posts={patreonPosts} postsTotal={patreonPostsTotal} postsLoading={patreonPostsLoading} postSync={patreonPostSync} metadataSync={patreonMetadataSync} artifactScan={patreonArtifactScan} identify={patreonIdentify} productDiscovery={patreonProductDiscovery} busy={patreonBusy}
              onOpenCreator={(id) => setPatreonCreatorId(id)}
              onConnect={() => api.patreonConnect().then((result) => { window.location.href = result.url; }).catch((err) => setError((err as Error).message))}
              onSync={async () => { setPatreonBusy(true); try { setPatreonStatus(await api.patreonSync()); await refreshMeta(); } catch (err) { setError((err as Error).message); } finally { setPatreonBusy(false); } }}
              onScanArtifacts={scanArtifacts}
              onIdentify={identifyPatreon}
              onDiscoverProducts={discoverProducts}
              onInstallArtifact={installArtifact}
              onLoadMorePosts={loadMorePatreonPosts}
              onOpen={openPackage}
            />
          ) : view === 'local' ? (
            <LocalPanel
              dataPath={String(settings.localDataPath || 'Foundry data folder')}
              systems={localSystems} moduleCount={localModules.length} busy={localBusy}
              onScan={rescanLocal}
              onFavorite={async (id, favorite) => {
                try {
                  const result = await api.favoriteLocal(id, favorite);
                  setLocalSystems(result.systems);
                  refreshPackages();
                } catch (err) { setError((err as Error).message); }
              }}
              onSelect={showSystemModules}
            />
          ) : view === 'store' ? (
            <StoreFeedPanel
              feed={storeFeed} busy={storeBusy} sort={storeSort} onSort={(value) => { setStoreSort(value); try { localStorage.setItem('sonar.storeSort', value); } catch { /* storage can be disabled */ } }}
              onLoadMore={loadMoreStore} loadingMore={storeLoadingMore}
              onSync={async () => {
                setStoreBusy(true);
                try { await api.storeSync(); setError(null); setTimeout(() => refreshMeta(), 1500); }
                catch (err) { setError((err as Error).message); } finally { setStoreBusy(false); }
              }}
            />
          ) : view === 'services' ? (
            <ServicesPanel
              patreon={patreonStatus} patreonConfig={patreonConfig} storeTotal={storeFeed?.stats.total ?? 0} busy={serviceBusy} message={serviceMessage}
              onPatreonConnect={() => api.patreonConnect().then((result) => { window.location.href = result.url; }).catch((err) => setServiceMessage((err as Error).message))}
              onPatreonSync={async () => {
                setServiceBusy(true); setServiceMessage(null);
                try { setPatreonStatus(await api.patreonSync()); setServiceMessage('Patreon posts synced.'); refreshMeta(); }
                catch (err) { setServiceMessage((err as Error).message); } finally { setServiceBusy(false); }
              }}
              onPatreonDisconnect={async () => {
                setServiceBusy(true);
                try { setPatreonStatus(await api.patreonDisconnect()); setServiceMessage('Patreon disconnected.'); }
                catch (err) { setServiceMessage((err as Error).message); } finally { setServiceBusy(false); }
              }}
              onSavePatreonConfig={async (input) => {
                setServiceBusy(true); setServiceMessage(null);
                try {
                  setPatreonConfig(await api.savePatreonConfig(input));
                  setServiceMessage('Patreon credentials saved.');
                  await refreshMeta();
                } catch (err) { setServiceMessage((err as Error).message); } finally { setServiceBusy(false); }
              }}
              onRemovePatreonConfig={async () => {
                setServiceBusy(true); setServiceMessage(null);
                try {
                  setPatreonConfig(await api.removePatreonConfig());
                  setPatreonStatus(await api.patreonStatus());
                  setServiceMessage('Patreon credentials removed.');
                } catch (err) { setServiceMessage((err as Error).message); } finally { setServiceBusy(false); }
              }}
              onTestFeed={async () => {
                setServiceBusy(true); setServiceMessage(null);
                try {
                  const result = await api.storeSync();
                  setServiceMessage(result.started ? 'Store feed sync started.' : 'Store feed is already syncing.');
                  setTimeout(() => refreshMeta(), 1500);
                } catch (err) { setServiceMessage((err as Error).message); } finally { setServiceBusy(false); }
              }}
            />
          ) : view === 'ai' ? (
            <AIPanel
              providers={providers} presets={providerPresets} settings={settings}
              onSaveSetting={(patch) => api.settings(patch).then((next) => setSettings(next)).catch((err) => setError((err as Error).message))}
              onSave={saveProvider} busy={aiBusy} message={aiMessage}
              onDelete={async (id) => { try { await api.deleteLlmProvider(id); await refreshMeta(); } catch (err) { setAiMessage((err as Error).message); } }}
              onTest={testProvider}
            />
          ) : view === 'about' ? (
            <AboutPanel onOpenAi={() => setView('ai')} />
          ) : view === 'activity' ? (
            <div className="panel activity-panel">
              <div className="panel-head"><h2>Catalog activity</h2><span>New arrivals and version updates as our snapshots see them</span></div>
              <ActivityFeed events={events} packages={items} onOpen={openPackage} onReview={(eventId) => { setSelectedKey(null); setReviewEventId(eventId); }} />
            </div>
          ) : (
            <>
              <FilterBar
                q={q} setQ={setQ} sort={sort} setSort={setSort}
                type={type} setType={setType} source={source} setSource={setSource} mode={mode} setMode={setMode}
                generation={generation} setGeneration={setGeneration}
                installed={installed} setInstalled={setInstalled}
                nw={nw} setNw={setNw} showNewWindow={view === 'new'}
                compat={compat} setCompat={setCompat}
                system={system} setSystem={setSystem}
                presets={presets}
                searchRef={searchRef}
                onSavePreset={(name) => api.savePreset(name, buildParams('radar', { type, q, sort, generation, installed, compat, system, source, nw, limit: 300 }).toString())
                  .then(() => refreshMeta())
                  .catch((err) => setError((err as Error).message))}
                onApplyPreset={(preset) => {
                  setView('radar');
                  const params = new URLSearchParams(preset.query);
                  setType(params.get('type') || '');
                  setSource(params.get('source') || 'all');
                  setQ(params.get('q') || '');
                  setSort(params.get('sort') || 'score');
                  setGeneration(params.get('generation') || '');
                  setInstalled(params.get('pending') === '1' ? 'pending' : params.get('installed') === '1' ? 'installed' : params.get('installed') === '0' ? 'uninstalled' : '');
                  setCompat(params.get('compatible') === '1');
                  setSystem(params.get('system') || '');
                  setNw(params.get('nw') || '7d');
                }}
                onDeletePreset={(id) => api.deletePreset(id).then(() => refreshMeta()).catch((err) => setError((err as Error).message))}
              />
              {loading && items.length === 0 ? (
                <div className="skeleton-grid">{Array.from({ length: 8 }, (_, index) => <div className="skeleton" key={index} />)}</div>
              ) : items.length === 0 ? (
                <EmptyState view={view} onSync={triggerSync} />
              ) : mode === 'grid' ? (
                <CardGrid>
                  {items.map((pkg) => (
                    <PackageCard
                      key={pkg.key} pkg={pkg}
                      onOpen={() => openPackage(pkg)}
                      onWatch={() => patchPackage(pkg.key, { watch: pkg.watch ? 0 : 1 })}
                      onFavorite={() => patchPackage(pkg.key, { favorite: pkg.favorite ? 0 : 1 })}
                    />
                  ))}
                </CardGrid>
              ) : (
                <PackageTable
                  items={items} onOpen={openPackage}
                  onWatch={(pkg) => patchPackage(pkg.key, { watch: pkg.watch ? 0 : 1 })}
                  onFavorite={(pkg) => patchPackage(pkg.key, { favorite: pkg.favorite ? 0 : 1 })}
                />
              )}
              {items.length < total && (
                <button className="load-more" onClick={() => setLimit((current) => current + 300)}>
                  Load 300 more of {total.toLocaleString()}
                </button>
              )}
            </>
          )}
        </div>
        <div className={`scroll-rail ${rail.visible ? 'on' : ''}`} onPointerDown={startRailDrag} aria-hidden="true">
          <span style={{ height: rail.height, transform: `translateY(${rail.top}px)` }} />
        </div>
      </main>

      {selectedStore ? (
        <StoreDrawer
          product={selectedStore}
          onClose={() => { setSelectedKey(null); setStoreZoom(null); }}
          onZoom={(url, caption, source) => setStoreZoom({ url, caption, source })}
        />
      ) : selected && (
        <DetailDrawer
          pkg={selected} detail={detail} preview={preview} review={packageReview}
          summary={summary} onSummarize={summarizePackage} summaryBusy={summaryBusy}
          onClose={() => { setNotice(null); setSelectedKey(null); }}
          onPatch={(patch) => patchPackage(selected.key, patch)}
          onLoadDetail={() => api.loadDetail(selected.key).then((result) => setDetail((current) => ({ ...current, ...result }))).catch(() => setDetail({}))}
          onIndexSystems={() => api.manifestSystems(selected.key).then(() => openPackage(selected.key)).catch((err) => setError((err as Error).message))}
          notice={notice}
          remoteUrl={String(settings.remoteUrl || '')}
          onInstall={() => void runOperation('install', [{ id: selected.key, label: selected.name }], async (item) => {
            const result = await api.install(item.id);
            if (result.error) throw new Error(result.error);
            return { detail: `${result.status}${result.version ? ` · ${result.version}` : ''}` };
          })}
          onUninstall={() => {
            if (!window.confirm(`Move ${selected.name} out of the configured Foundry install into the Recycle Bin?`)) return;
            void runOperation('uninstall', [{ id: selected.key, label: selected.name }], async (item) => {
              const result = await api.uninstall(item.id);
              return { detail: result.recycleOutcome || `Removed ${result.folder}` };
            });
          }}
        />
      )}
      {reviewEventId !== null && <ReviewDrawer eventId={reviewEventId} onClose={() => setReviewEventId(null)} />}
      {patreonCreatorId !== null && <PatreonCreatorDrawer creatorId={patreonCreatorId} refreshKey={patreonProductDiscovery?.finishedAt || null} onClose={() => setPatreonCreatorId(null)} />}
      {storeZoom && <ImageLightbox imageUrl={storeZoom.url} sourceUrl={storeZoom.source} caption={storeZoom.caption} hue={265} onClose={() => setStoreZoom(null)} />}
      {settingsOpen && (
        <SettingsPanel
          settings={settings} cacheStats={cacheStats} backups={backups} onClose={() => setSettingsOpen(false)}
          onSave={(patch) => api.settings(patch).then((next) => { setSettings(next); refreshMeta(); }).catch((err) => setError((err as Error).message))}
          onImported={() => { void refreshMeta(); }}
        />
      )}
      <SyncToast syncing={syncing} counts={syncCounts} onDone={clearSyncToast} />
      {operationOpen && <OperationDrawer
        operations={operations} selectedId={operationId}
        onSelect={setOperationId} onClose={() => setOperationOpen(false)}
      />}
      <ToastStack
        toasts={toasts} onDismiss={dismissToast}
        operations={operationOpen ? [] : operations}
        onOpenOperation={(id) => { setOperationId(id); setOperationOpen(true); }}
      />
    </div>
  );
}
