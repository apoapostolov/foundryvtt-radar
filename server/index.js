import { allPackages, openDb } from './db.js';
import { startBackupScheduler } from './backup.js';
import { configurePatreonSchedule } from './patreon-schedule.js';
import { startCacheMaintenance } from './cache-maintenance.js';
import { startServer } from './http.js';
import { configureSchedule, runSync } from './sync.js';
import { syncStoreFeed } from './foundry-store-feed.js';

openDb();
startServer();
configureSchedule();
configurePatreonSchedule();
startBackupScheduler();
startCacheMaintenance();

if (allPackages().length === 0) {
  console.log('Empty catalog, running the first sync now.');
  runSync().catch((error) => console.error('Initial sync failed:', error.message));
}

void syncStoreFeed().catch((error) => console.error('Initial store feed sync failed:', error.message));
setInterval(() => syncStoreFeed().catch((error) => console.error('Store feed sync failed:', error.message)), 6 * 3600000).unref();

process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));
process.on('SIGINT', () => process.exit(0));
