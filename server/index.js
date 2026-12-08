import { allPackages, openDb } from './db.js';
import { startServer } from './http.js';
import { configureSchedule, runSync } from './sync.js';

openDb();
startServer();
configureSchedule();

if (allPackages().length === 0) {
  console.log('Empty catalog, running the first sync now.');
  runSync().catch((error) => console.error('Initial sync failed:', error.message));
}

process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));
process.on('SIGINT', () => process.exit(0));
