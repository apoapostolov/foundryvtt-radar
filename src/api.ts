import type {
  BackupFile, CacheStats, CachedSummary, Detail, FeedEvent, FoundryStoreData, FoundryStoreStatus, GalleryItem, LlmPreset, LlmProvider, LlmSummary, LocalModule, LocalSystem, Package, PackageReview, ReviewData,
  PatreonArtifactScanStatus, PatreonConfig, PatreonCreator, PatreonCreatorDetail, PatreonIdentifyStatus, PatreonMetadataSyncStatus, PatreonPost, PatreonPostSyncStatus, PatreonProductDiscoveryStatus, PatreonStatus, Preset, Preview, Stats, StoreFeed, UpdateHistory, UpdateItem, UpdateResult,
} from './types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${response.status}`);
  }
  return response.json() as Promise<T>;
}

export const api = {
  bootstrap: () => request<{ settings: Record<string, string | number | boolean>; stats: Stats }>('/api/bootstrap'),
  cacheStats: () => request<CacheStats>('/api/cache/stats'),
  exportBackup: async () => {
    const response = await fetch('/api/backup/export');
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error || `Export failed: ${response.status}`);
    }
    return response.blob();
  },
  importBackup: async (file: File) => {
    const response = await fetch('/api/backup/import', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Import failed: ${response.status}`);
    return body as { importedAt: string; backupPath: string };
  },
  backupList: () => request<{ items: BackupFile[] }>('/api/backup/list'),
  packages: (params: URLSearchParams) => request<{ items: Package[]; total: number }>(`/api/packages?${params}`),
  events: (limit = 80) => request<{ items: FeedEvent[] }>(`/api/events?limit=${limit}`),
  activityReview: (eventId: number) => request<ReviewData>(`/api/activity/review?event=${eventId}`),
  summarizeActivityReview: (eventId: number, mode: 'notes' | 'commits', force = false) => request<ReviewData>('/api/activity/review/summarize', {
    method: 'POST', body: JSON.stringify({ eventId, mode, force }),
  }),
  packageReview: (key: string) => request<PackageReview>(`/api/package/review?key=${encodeURIComponent(key)}`),
  detail: async (key: string) => {
    const response = await request<{ detail: Detail; systems: { system_id: string; source: string }[]; post: Detail['post']; capability: Detail['capability'] }>(
      `/api/package/${encodeURIComponent(key)}`,
    );
    return { ...(response.detail || {}), systems: response.systems || [], post: response.post || null, capability: response.capability || null };
  },
  loadDetail: (key: string) => request<Detail>('/api/detail', { method: 'POST', body: JSON.stringify({ key }) }),
  mark: (key: string, patch: Partial<Package>) => request<{ package: Package }>(`/api/package/${encodeURIComponent(key)}`, {
    method: 'POST', body: JSON.stringify(patch),
  }),
  sync: () => request<{ started: boolean; reason?: string }>('/api/sync', { method: 'POST' }),
  syncFeeds: () => request<{ started: boolean; reason?: string; counts?: Record<string, string> }>('/api/feeds/sync', { method: 'POST' }),
  syncStatus: () => request<{ running: boolean; feeds: Record<string, string> }>('/api/sync/status'),
  gallery: () => request<{ items: GalleryItem[] }>('/api/gallery'),
  presets: () => request<{ items: Preset[] }>('/api/presets'),
  savePreset: (name: string, query: string) => request<Preset>('/api/presets', { method: 'POST', body: JSON.stringify({ name, query }) }),
  deletePreset: (id: number) => request<{ ok: boolean }>(`/api/presets/${id}`, { method: 'DELETE' }),
  storeProducts: (sort = 'updated', limit = 300, offset = 0) => request<StoreFeed>(`/api/store/products?sort=${encodeURIComponent(sort)}&limit=${limit}&offset=${offset}`),
  storeSync: () => request<{ started: boolean }>('/api/store/sync', { method: 'POST' }),
  foundryStatus: () => request<FoundryStoreStatus>('/api/foundry/status'),
  foundryData: () => request<FoundryStoreData>('/api/foundry/data'),
  foundryLogin: () => request<{ opened: boolean }>('/api/foundry/login', { method: 'POST' }),
  foundryCapture: () => request<FoundryStoreStatus>('/api/foundry/capture', { method: 'POST' }),
  foundryDisconnect: () => request<FoundryStoreStatus>('/api/foundry/disconnect', { method: 'POST' }),
  patreonConfig: () => request<PatreonConfig>('/api/patreon/config'),
  savePatreonConfig: (input: { clientId: string; clientSecret?: string; redirectUri: string }) => request<PatreonConfig>('/api/patreon/config', { method: 'POST', body: JSON.stringify(input) }),
  removePatreonConfig: () => request<PatreonConfig>('/api/patreon/config', { method: 'DELETE' }),
  patreonStatus: () => request<PatreonStatus>('/api/patreon/status'),
  patreonConnect: () => request<{ url: string }>('/api/patreon/connect'),
  patreonSync: () => request<PatreonStatus>('/api/patreon/sync', { method: 'POST' }),
  patreonCreators: (limit = 200) => request<{ items: PatreonCreator[] }>(`/api/patreon/creators?limit=${limit}`),
  patreonCreator: (id: string) => request<PatreonCreatorDetail>(`/api/patreon/creator?id=${encodeURIComponent(id)}`),
  patreonPosts: (limit = 200, offset = 0) => request<{ items: PatreonPost[]; total: number }>(`/api/patreon/posts?limit=${limit}&offset=${offset}`),
  patreonPostSyncStatus: () => request<PatreonPostSyncStatus>('/api/patreon/post-sync'),
  patreonMetadataSyncStatus: () => request<PatreonMetadataSyncStatus>('/api/patreon/sync-status'),
  patreonArtifactScanStatus: () => request<PatreonArtifactScanStatus>('/api/patreon/artifacts/status'),
  scanPatreonArtifacts: (limit = 100) => request<{ started: boolean } & PatreonArtifactScanStatus>('/api/patreon/artifacts/scan', { method: 'POST', body: JSON.stringify({ limit }) }),
  patreonProductDiscoveryStatus: () => request<PatreonProductDiscoveryStatus>('/api/patreon/product-discovery'),
  startPatreonProductDiscovery: (limit = 200) => request<{ started: boolean } & PatreonProductDiscoveryStatus>('/api/patreon/product-discovery', { method: 'POST', body: JSON.stringify({ limit }) }),
  patreonIdentifyStatus: () => request<PatreonIdentifyStatus>('/api/patreon/identify-status'),
  identifyPatreonPosts: (limit = 50) => request<PatreonIdentifyStatus>('/api/patreon/identify', {
    method: 'POST', body: JSON.stringify({ limit }),
  }),
  patreonDisconnect: () => request<PatreonStatus>('/api/patreon/disconnect', { method: 'POST' }),
  preview: (key: string) => request<Preview>(`/api/preview/${encodeURIComponent(key)}`),
  local: () => request<{ dataPath: string; systems: LocalSystem[]; modules: LocalModule[] }>('/api/local'),
  testLocal: (url: string) => request<{ ok: boolean; error?: string; status?: number; manifestsReadable?: boolean }>('/api/local/test', {
    method: 'POST', body: JSON.stringify({ url }),
  }),
  scanLocal: () => request<{ systems: number; modules: number; matchedSystems: number; matchedModules: number }>('/api/local/scan', { method: 'POST' }),
  favoriteLocal: (id: string, favorite: boolean) => request<{ systems: LocalSystem[] }>('/api/local/favorite', {
    method: 'POST', body: JSON.stringify({ id, favorite }),
  }),
  uninstall: (key: string) => request<{ key: string; folder: string; recycleOutcome: string }>('/api/uninstall', {
    method: 'POST', body: JSON.stringify({ key }),
  }),
  install: (key: string, dryRun = false) => request<{ status: string; error?: string; target?: string; version?: string }>('/api/install', {
    method: 'POST', body: JSON.stringify({ key, dryRun }),
  }),
  installArtifact: (url: string, name?: string, dryRun = false) => request<{ status: string; error?: string; target?: string; version?: string }>('/api/install/artifact', {
    method: 'POST', body: JSON.stringify({ url, name, dryRun }),
  }),
  updates: () => request<{ items: UpdateItem[]; history: UpdateHistory[] }>('/api/updates'),
  applyUpdates: (keys: string[], dryRun = false) => request<{ results: UpdateResult[] }>('/api/updates/apply', {
    method: 'POST', body: JSON.stringify({ keys, dryRun }),
  }),
  rollback: (id: number) => request<{ ok: boolean; key: string }>('/api/updates/rollback', {
    method: 'POST', body: JSON.stringify({ id }),
  }),
  manifestSystems: (key: string) => request<{ systems: string[] }>('/api/manifest/systems', {
    method: 'POST', body: JSON.stringify({ key }),
  }),
  settings: (patch: Record<string, string | number | boolean>) => request<Record<string, string | number | boolean>>('/api/settings', {
    method: 'PUT', body: JSON.stringify(patch),
  }),
  llmProviders: () => request<{ items: LlmProvider[]; presets: LlmPreset[] }>('/api/llm/providers'),
  saveLlmProvider: (input: Record<string, string | number | boolean>, id?: number) => request<LlmProvider>(id
    ? `/api/llm/providers/${id}`
    : '/api/llm/providers', { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) }),
  deleteLlmProvider: (id: number) => request<{ ok: boolean }>(`/api/llm/providers/${id}`, { method: 'DELETE' }),
  testLlmProvider: (id: number) => request<{ ok: boolean; reply: string; provider: LlmProvider }>(`/api/llm/providers/${id}/test`, { method: 'POST' }),
  startOAuth: (providerId: number) => request<{ flow: 'device' | 'pkce'; code: string; verificationUrl: string; expiresIn: number; interval?: number }>('/api/llm/oauth/start', {
    method: 'POST', body: JSON.stringify({ providerId }),
  }),
  pollOAuth: (providerId: number) => request<{ status: string; interval?: number; provider?: LlmProvider }>('/api/llm/oauth/poll', {
    method: 'POST', body: JSON.stringify({ providerId }),
  }),
  completeOAuth: (providerId: number, code: string) => request<{ status: string; provider: LlmProvider }>('/api/llm/oauth/complete', {
    method: 'POST', body: JSON.stringify({ providerId, code }),
  }),
  llmModels: (providerId: number, force = false) => request<{ items: { id: string; label: string }[]; cached: boolean; fetchedAt: string }>(`/api/llm/models?providerId=${providerId}&force=${force ? 1 : 0}`),
  llmSummary: (key: string) => request<{ summary: CachedSummary | null }>(`/api/llm/summary?key=${encodeURIComponent(key)}`),
  summarize: (key: string, force = false) => request<LlmSummary>('/api/llm/summarize', {
    method: 'POST', body: JSON.stringify({ key, force }),
  }),
};
