import { getSettings } from './db.js';
import * as patreon from './patreon.js';

let scheduleTimer;

export function configurePatreonSchedule() {
  if (scheduleTimer) clearInterval(scheduleTimer);
  const days = Number(getSettings().patreonSyncIntervalDays);
  if (!Number.isFinite(days) || days <= 0) return 0;
  const interval = Math.max(0.1, days);
  scheduleTimer = setInterval(() => {
    if (!patreon.status().connected || patreon.postSyncStatus().running) return;
    patreon.syncPatreon().catch((error) => console.error('Scheduled Patreon sync failed:', error.message));
  }, interval * 86400000);
  scheduleTimer.unref();
  return interval;
}
