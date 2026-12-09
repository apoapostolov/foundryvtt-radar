import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.RADAR_DATA || path.join(ROOT, '.data');
export const DB_PATH = path.join(DATA_DIR, 'radar.sqlite');
export const PORT = Number(process.env.PORT || 4173);
export const HOST = process.env.HOST || '127.0.0.1';

export const CATALOG = {
  module: { label: 'Modules', url: 'https://foundryvtt.com/packages/modules' },
  system: { label: 'Systems', url: 'https://foundryvtt.com/packages/systems' },
  world: { label: 'Worlds', url: 'https://foundryvtt.com/packages/worlds' },
};

export const PATREON = {
  clientId: process.env.PATREON_CLIENT_ID || '',
  clientSecret: process.env.PATREON_CLIENT_SECRET || '',
  redirectUri: process.env.PATREON_REDIRECT_URI || 'http://127.0.0.1:4173/api/patreon/callback',
};

export const USER_AGENT = 'FoundryRadar/0.1 (local discovery console; personal use)';
export const FOUNDRY_DATA = process.env.RADAR_FOUNDRY_DATA || 'C:/FoundryData.14/Data';

export const DEFAULT_SETTINGS = {
  syncIntervalMinutes: 180,
  newWindowHours: 72,
  changedWindowHours: 168,
  patreonSyncIntervalDays: 1,
  maxPagesPerType: 200,
  requestConcurrency: 6,
  localDataPath: FOUNDRY_DATA,
  sourceMode: 'folder',
  remoteUrl: '',
  remoteProbeLimit: 8000,
  aiLanguage: 'en',
  patreonAutoIdentify: false,
  patreonPostPages: 3,
  patreonMaxAgeDays: 365,
  patreonCredentialsManaged: false,
  patreonClientId: '',
  patreonClientSecret: '',
  patreonRedirectUri: '',
  cacheModsMetadata: true,
  cacheModsImages: true,
  cachePatreonMetadata: true,
  cachePatreonImages: true,
  cachePeriodDays: 30,
  autoBackupDays: 7,
};
