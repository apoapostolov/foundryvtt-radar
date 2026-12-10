export type PackageType = 'module' | 'system' | 'world';

export interface Package {
  key: string;
  type: PackageType;
  slug: string;
  name: string;
  author: string | null;
  author_url: string | null;
  source_url: string | null;
  manifest_url: string | null;
  version: string | null;
  previous_version: string | null;
  generation: string | null;
  labels: string[];
  description: string | null;
  updated_at: string | null;
  first_seen_at: string;
  last_seen_at: string;
  changed_at: string | null;
  absent_since: string | null;
  watch: number;
  muted: number;
  installed: number;
  remote?: boolean;
  favorite: number;
  ignoreUpdates: number;
  userLabels: string[];
  note: string;
  isNew: boolean;
  isChanged: boolean;
  postAt: string | null;
  recentPost: boolean;
  recency: number;
  score: number;
  source?: 'public' | 'store';
  price?: number | null;
  currency?: string | null;
  store_url?: string | null;
  image_url?: string | null;
  screenshots?: string[];
  description_full?: string | null;
}

export interface Stats {
  total: number;
  perType: Record<string, number>;
  newToday: number;
  changedToday: number;
  newWeek: number;
  changedWeek: number;
  watched: number;
  muted: number;
  ignored: number;
  lastSync: { id: number; started_at: string; status: string; counts: Record<string, number> } | null;
  newWindowHours: number;
  changedWindowHours: number;
  storeTotal: number;
}

export interface FeedEvent {
  id: number;
  package_key: string;
  kind: 'new' | 'version' | string;
  payload: { from?: string; to?: string; version?: string };
  at: string;
  name: string;
  type: PackageType;
  slug: string;
  hasReview?: boolean;
}

export interface ReviewData {
  eventId: number;
  key: string;
  name: string;
  slug: string;
  type: PackageType;
  version: string | null;
  from: string | null;
  to: string | null;
  source: 'github' | 'gitlab' | 'patreon';
  heroUrl: string | null;
  releaseUrl: string | null;
  changelogUrl: string | null;
  postUrl: string | null;
  releaseNotes: string | null;
  changelog: string | null;
  summary: string | null;
  summaryStatus: 'pending' | 'cached' | 'generated' | 'unavailable' | 'inconclusive';
  canCompare: boolean;
  message?: string | null;
}

export interface PackageReview {
  key: string;
  name: string;
  source: 'github' | 'gitlab' | 'store' | 'patreon' | null;
  heroUrl: string | null;
  releaseUrl: string | null;
  changelogUrl: string | null;
  releaseNotes: string | null;
  changelog: string | null;
  productUpdate: string | null;
  productUpdateAt: string | null;
  patreonPost: { title: string; url: string | null; publishedAt: string; content: string } | null;
}

export interface Capability {
  core: { minimum: string | null; verified: string | null; maximum: string | null; source: string };
  systems: { id: string; source: string }[];
  requires: { id: string | null; type: string | null; manifest: string | null }[];
  protection: string;
  directInstall: boolean | null;
  purchaseUrl: string | null;
}

export interface Detail {
  manifestUrl?: string | null;
  description?: string | null;
  categories?: string[];
  versions?: { version: string; createdAt: string | null; createdText: string }[];
  fetchedAt?: string;
  cached?: boolean;
  systems?: { system_id: string; source: string }[];
  capability?: Capability | null;
  post?: { published_at: string; title: string | null; url: string | null; manifest_url: string | null; archive_url: string | null } | null;
}

export interface LocalSystem {
  id: string;
  title: string;
  version: string | null;
  package_key: string | null;
  favorite: number;
  scanned_at: string;
  catalogName?: string | null;
  availableVersion?: string | null;
  availableUpdatedAt?: string | null;
  moduleCount?: number;
}

export interface LocalModule {
  id: string;
  title: string;
  version: string | null;
  folder: string;
  package_key: string;
}

export interface Preset {
  id: number;
  name: string;
  query: string;
  created_at: string;
}

export interface StoreProduct {
  key: string;
  slug: string;
  title: string;
  creator: string | null;
  creator_url: string | null;
  url: string;
  price: number | null;
  currency: string | null;
  image_url: string | null;
  description: string | null;
  description_full: string | null;
  summary: string | null;
  screenshots: string[];
  systems: string[];
  tags: string[];
  first_seen_at: string;
  last_seen_at: string;
  price_fetched_at: string | null;
  updated_at: string | null;
  published_at: string | null;
  rating: number | null;
  rating_count: number | null;
  verified_version: string | null;
  minimum_version: string | null;
  maximum_version: string | null;
  header_image_url: string | null;
}

export interface StoreFeed {
  items: StoreProduct[];
  stats: { total: number; priced: number };
}

export interface FoundryStoreData {
  connected: boolean;
  capturedAt: string | null;
  account: { id: string; name: string } | null;
  responses: { url: string; status: number; body: unknown }[];
}

export interface FoundryStoreStatus {
  connected: boolean;
  loginUrl: string;
  capturedAt: string | null;
  account: { id: string; name: string } | null;
  responseCount: number;
  errorCount: number;
}

export interface PatreonConfig {
  clientId: string;
  redirectUri: string;
  hasSecret: boolean;
}

export interface PatreonStatus {
  configured: boolean;
  connected: boolean;
  account: { accountName?: string; connectedAt?: string } | null;
  campaigns: number;
  posts: number;
  withLinks: number;
}

export interface BackupFile {
  name: string;
  path: string;
  size: number;
  modifiedAt: string;
}

export interface CacheStats {
  metadataBytes: number;
  imageBytes: number;
  imageFiles: number;
  totalBytes: number;
}

export interface PatreonPostSyncStatus {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  processed: number;
  total: number;
  postsSeen: number;
  linksSeen: number;
  tiersSeen: number;
  errors: string[];
  identified: { processed: number; relevant: number; errors: string[] } | null;
  discovered: PatreonProductDiscoveryStatus | null;
  artifacts: PatreonArtifactScanStatus | null;
}

export interface PatreonMetadataSyncStatus {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  processed: number;
  total: number;
  errors: string[];
}

export interface PatreonArtifactScanStatus {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  processed: number;
  total: number;
  installable: number;
  errors: number;
  backfilled?: number;
}

export interface PatreonPostArtifact {
  id: number;
  post_id: string;
  url: string;
  name: string | null;
  kind: string;
  package_key: string | null;
  package_name: string | null;
  version: string | null;
  status: string;
  error: string | null;
  discovered_at: string | null;
}

export interface PatreonCreator {
  id: string;
  name: string | null;
  url: string | null;
  description: string | null;
  image_url: string | null;
  image_file: string | null;
  last_post_at: string | null;
  post_count: number;
  post_total: number | null;
  last_scanned_at: string | null;
}

export interface PatreonTier {
  id: string;
  name: string;
  amountCents: number;
  currency: string;
  description: string;
  imageUrl: string | null;
  benefits: string;
}

export interface PatreonProduct {
  id: string;
  creator_id: string;
  name: string;
  product_type: string | null;
  version: string | null;
  last_post_id: string | null;
  last_post_at: string | null;
  master_post_id: string | null;
  master_post_url: string | null;
  payload: { reason?: string | null } | null;
  discovered_at: string;
}

export interface PatreonIdentifyStatus {
  started?: boolean;
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  processed: number;
  total: number;
  relevant: number;
  errors: string[];
}

export interface PatreonProductDiscoveryStatus {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  processed: number;
  total: number;
  productsSeen: number;
  errors: string[];
}

export interface PatreonAttachment {
  id: string;
  name: string | null;
  url: string | null;
}

export interface PatreonCreatorDetail extends PatreonCreator {
  tiers: PatreonTier[];
  products: PatreonProduct[];
  posts: { id: string; title: string | null; url: string | null; publishedAt: string | null; attachments: PatreonAttachment[] }[];
  tiersError: string | null;
}

export interface PatreonPost {
  id: string;
  campaign_id: string;
  campaign_name: string | null;
  campaign_image_url: string | null;
  title: string | null;
  url: string | null;
  published_at: string;
  manifest_url: string | null;
  archive_url: string | null;
  package_key: string | null;
  content: string | null;
  attachments: PatreonAttachment[];
  artifacts: PatreonPostArtifact[];
  min_cents_pledged_to_view: number | null;
  classification: {
    relevant: boolean;
    contentType: string | null;
    contentName: string | null;
    version: string | null;
    summary: string | null;
  } | null;
  classified_at: string | null;
}

export interface GalleryItem {
  src: string;
  name: string;
  caption: string;
  type: 'image' | 'video';
  source: string;
}

export interface Preview {
  key: string;
  sourceUrl: string;
  sourceName: string;
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  media: { url: string; type: 'image' | 'video'; caption: string; width?: number; height?: number }[];
  facts: string[];
  fetchedAt?: string;
  cached?: boolean;
  previewVersion?: number;
}

export interface UpdateItem {
  key: string;
  name: string;
  localId: string;
  installedVersion: string;
  catalogVersion: string;
  catalogUpdatedAt: string;
  sourceUrl: string | null;
  remote: boolean;
  protected?: boolean;
  protectedSource?: 'patreon' | 'store' | null;
}

export interface UpdateHistory {
  id: number;
  package_key: string;
  from_version: string;
  to_version: string;
  backup_path: string | null;
  status: string;
  error: string | null;
  at: string;
}

export interface UpdateResult {
  key: string;
  status: string;
  fromVersion?: string;
  toVersion?: string;
  downloadUrl?: string | null;
  code?: string;
  error?: string;
}

export interface LlmProvider {
  id: number;
  name: string;
  preset: string;
  baseUrl: string;
  model: string;
  authMode: 'api_key' | 'oauth' | 'env' | 'none';
  wireApi: 'chat' | 'anthropic-messages' | 'codex-responses';
  tokenSource: string;
  sessionId: string;
  hasKey: boolean;
  connected: boolean;
  enabled: boolean;
  isDefault: boolean;
  createdAt: string;
}

export interface LlmPreset {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  authMode: 'api_key' | 'oauth' | 'env' | 'none';
  wireApi: 'chat' | 'anthropic-messages' | 'codex-responses';
  tokenSource: string;
  oauthFlow?: 'codex-device' | 'claude-pkce' | 'xai-device';
  keyRequired: boolean;
  session?: boolean;
}

export interface LlmSummary {
  key: string;
  summary: string;
  provider: LlmProvider;
  cached: boolean;
  generatedAt: string;
}

export interface CachedSummary {
  summary: string;
  generatedAt: string;
  model: string;
  providerName: string;
}

export interface PackageQuery {
  type: string;
  q: string;
  sort: string;
  order: string;
  generation: string;
  watch: boolean;
  muted: boolean;
  isNew: boolean;
  changed: boolean;
  userLabel: string;
}
