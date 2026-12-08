import { emit, runSync } from './sync.js';
import { syncStoreFeed } from './foundry-store-feed.js';
import * as patreon from './patreon.js';

let running = false;
const feeds = { public: 'idle', store: 'idle', patreon: 'idle' };

export function feedsSyncStatus() {
  return { running, feeds: { ...feeds } };
}

export async function syncAllFeeds() {
  if (running) return { started: false, reason: 'already-running', ...feedsSyncStatus() };
  running = true;
  for (const key of Object.keys(feeds)) feeds[key] = 'queued';
  emit({ phase: 'feeds-start', counts: { ...feeds } });

  const tasks = [
    ['public', () => runSync()],
    ['store', () => syncStoreFeed()],
    ['patreon', async () => {
      const status = patreon.status();
      if (!status.configured || !status.connected) return { skipped: true };
      return patreon.syncPatreon();
    }],
  ];

  await Promise.all(tasks.map(async ([name, task]) => {
    feeds[name] = 'running';
    emit({ phase: 'feed-progress', feed: name, state: 'running' });
    try {
      const result = await task();
      feeds[name] = result?.skipped ? 'skipped' : 'done';
      emit({ phase: 'feed-progress', feed: name, state: feeds[name] });
    } catch (error) {
      feeds[name] = 'error';
      emit({ phase: 'feed-progress', feed: name, state: 'error', message: error.message });
    }
  }));

  running = false;
  emit({ phase: 'feeds-done', counts: { ...feeds } });
  return { started: true, counts: { ...feeds } };
}
