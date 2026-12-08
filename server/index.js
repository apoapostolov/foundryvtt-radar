import { allPackages, getSettings, openDb } from './db.js';
import { startServer } from './http.js';
import { runSync } from './sync.js';

openDb();
startServer();

let timer;
function schedule() {
  if (timer) clearInterval(timer);
  const minutes = Math.max(5, Number(getSettings().syncIntervalMinutes) || 60);
  timer = setInterval(() => {
    runSync().catch((error) => console.error('Scheduled sync failed:', error.message));
  }, minutes * 60000);
  timer.unref();
}
schedule();

if (allPackages().length === 0) {
  console.log('Empty catalog, running the first sync now.');
  runSync().catch((error) => console.error('Initial sync failed:', error.message));
}

process.on('SIGINT', () => process.exit(0));
