import { emit, runSync } from './sync.js';
import { syncStoreFeed } from './foundry-store-feed.js';
import * as patreon from './patreon.js';

let running = false;
const feeds = { public: 'idle', store: 'idle', patreon: 'idle', posts: 'idle' };
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function feedsSyncStatus() {
  const posts = patreon.postSyncStatus();
  const postState = posts.running ? `${posts.processed}/${posts.total || 0}` : posts.finishedAt ? 'done' : feeds.posts;
  return { running, feeds: { ...feeds, posts: postState } };
}

async function runFeeds() {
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

  if (feeds.patreon === 'done') {
    feeds.posts = 'running';
    emit({ phase: 'feed-progress', feed: 'posts', state: 'running' });
    while (patreon.postSyncStatus().running) {
      await delay(1000);
      const posts = patreon.postSyncStatus();
      feeds.posts = `${posts.processed}/${posts.total || 0}`;
      emit({ phase: 'feed-progress', feed: 'posts', state: feeds.posts });
    }
    feeds.posts = 'done';
  } else {
    feeds.posts = 'skipped';
  }
  emit({ phase: 'feed-progress', feed: 'posts', state: feeds.posts });

  running = false;
  emit({ phase: 'feeds-done', counts: { ...feeds } });
}

export function syncAllFeeds() {
  if (running) return { started: false, reason: 'already-running', ...feedsSyncStatus() };
  running = true;
  for (const key of Object.keys(feeds)) feeds[key] = 'queued';
  emit({ phase: 'feeds-start', counts: { ...feeds } });
  void runFeeds().catch((error) => {
    feeds.posts = 'error';
    running = false;
    emit({ phase: 'feeds-error', counts: { ...feeds }, message: error.message });
  });
  return { started: true, ...feedsSyncStatus() };
}
