import { getDb, getDetail, getEventById, getPackage } from './db.js';
import { aiAvailable, reviewSummaryFor, summarizeReview } from './llm.js';

const USER_AGENT = 'FoundryRadar/0.1';
const REVIEW_TTL_MS = 30 * 24 * 3600000;

function githubRepo(value) {
  const match = String(value || '').match(/github\.com[/:]([^/]+)\/([^/#?]+)/i);
  if (!match) return null;
  const owner = match[1];
  const repo = match[2].replace(/\.git$/i, '');
  return { owner, repo, url: `https://github.com/${owner}/${repo}` };
}

async function fetchText(url, accept) {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: accept || 'text/plain' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

async function fetchJson(url) {
  const text = await fetchText(url, 'application/vnd.github+json');
  return JSON.parse(text);
}

function versionTags(value) {
  const tags = [];
  const raw = String(value || '').trim();
  if (!raw) return tags;
  tags.push(raw);
  if (raw.startsWith('v')) tags.push(raw.slice(1));
  else tags.push(`v${raw}`);
  return [...new Set(tags)];
}

async function loadRelease(repo, to) {
  const tags = versionTags(to);
  for (const tag of tags) {
    try {
      const release = await fetchJson(`https://api.github.com/repos/${repo.owner}/${repo.repo}/releases/tags/${encodeURIComponent(tag)}`);
      return { notes: release.body || null, url: release.html_url || `${repo.url}/releases/tag/${tag}`, tag: release.tag_name || tag };
    } catch { /* try the next tag spelling */ }
  }
  try {
    const release = await fetchJson(`https://api.github.com/repos/${repo.owner}/${repo.repo}/releases/latest`);
    return { notes: release.body || null, url: release.html_url || `${repo.url}/releases/latest`, tag: release.tag_name || null };
  } catch {
    return { notes: null, url: `${repo.url}/releases`, tag: null };
  }
}

async function loadChangelog(repo) {
  const paths = ['CHANGELOG.md', 'docs/CHANGELOG.md', 'CHANGELOG.txt', 'changelog.md'];
  for (const branch of ['main', 'master']) {
    for (const entry of paths) {
      const raw = `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/${branch}/${entry}`;
      try {
        const text = await fetchText(raw);
        if (text.trim().length < 20) continue;
        return { text: text.slice(0, 30000), url: `https://github.com/${repo.owner}/${repo.repo}/blob/${branch}/${entry}` };
      } catch { /* keep trying the known changelog locations */ }
    }
  }
  return { text: null, url: `${repo.url}/blob/main/CHANGELOG.md` };
}

function postNotes(post) {
  if (!post) return null;
  const lines = [`Patreon post: ${post.title || 'Untitled update'}`];
  if (post.manifest_url) lines.push(`Manifest: ${post.manifest_url}`);
  if (post.archive_url) lines.push(`Archive: ${post.archive_url}`);
  return lines.join('\n');
}

export function reviewFor(eventId) {
  const event = getEventById(Number(eventId));
  if (!event) throw new Error('Activity entry not found');
  const pkg = getPackage(event.package_key);
  if (!pkg) throw new Error('Package not found');
  const detail = getDetail(pkg.key) || {};
  const post = getDb().prepare('SELECT * FROM patreon_posts WHERE package_key = ? ORDER BY published_at DESC LIMIT 1').get(pkg.key) || null;
  const repo = githubRepo(event.payload?.source) || githubRepo(pkg.source_url) || githubRepo(detail.manifestUrl);
  const source = repo ? 'github' : post ? 'patreon' : null;
  if (!source) throw new Error('This entry has no release notes or creator post');

  const key = `${event.id}:notes`;
  const cache = reviewSummaryFor(key);
  const fresh = cache && Date.now() - Date.parse(cache.generated_at) < REVIEW_TTL_MS ? cache : null;
  const ai = aiAvailable();
  return {
    eventId: event.id,
    key: pkg.key,
    name: pkg.name,
    slug: pkg.slug,
    type: pkg.type,
    version: pkg.version || null,
    from: event.payload?.from || null,
    to: event.payload?.to || null,
    source,
    heroUrl: pkg.image_url || `/api/thumbnail/${encodeURIComponent(pkg.key)}`,
    releaseUrl: repo ? repo.url : post?.url || null,
    changelogUrl: null,
    postUrl: post?.url || null,
    releaseNotes: null,
    changelog: null,
    summary: fresh?.summary || null,
    summaryStatus: fresh ? 'cached' : ai ? 'pending' : 'unavailable',
    canCompare: Boolean(repo && event.payload?.from && event.payload?.to),
    message: null,
    _repo: repo,
    _post: post,
    _reviewKey: key,
  };
}

export async function loadReviewContent(eventId) {
  const review = reviewFor(eventId);
  const repo = review._repo;
  if (repo) {
    const [release, changelog] = await Promise.all([loadRelease(repo, review.to), loadChangelog(repo)]);
    review.releaseNotes = release.notes;
    review.releaseUrl = release.url;
    review.changelog = changelog.text;
    review.changelogUrl = changelog.url;
    if (!release.notes && !changelog.text && review._post) review.releaseNotes = postNotes(review._post);
  } else {
    review.releaseNotes = postNotes(review._post);
    review.releaseUrl = review._post?.url || null;
  }
  return review;
}

function publicReview(review) {
  const { _repo, _post, _reviewKey, ...visible } = review;
  return visible;
}

async function loadCommits(review) {
  const repo = review._repo;
  if (!repo) throw new Error('Commit comparison is available for GitHub projects only');
  if (!review.from || !review.to) throw new Error('This activity entry has no version range to compare');
  const from = encodeURIComponent(review.from);
  const to = encodeURIComponent(review.to);
  const payload = await fetchJson(`https://api.github.com/repos/${repo.owner}/${repo.repo}/compare/${from}...${to}`);
  const commits = (payload.commits || []).map((commit) => (commit.commit?.message || '').split('\n')[0].trim()).filter(Boolean);
  return { commits: [...new Set(commits)].slice(0, 60), url: payload.html_url || `${repo.url}/compare/${from}...${to}` };
}

function groupCommits(messages) {
  const groups = [
    { label: 'New and improved', pattern: /\b(add|added|feat|feature|implement|new|support)\b/i },
    { label: 'Fixes', pattern: /\b(fix|fixed|bug|crash|repair|resolve)\b/i },
    { label: 'Improvements', pattern: /\b(update|improve|refactor|clean|perf|optimize|speed|tweak)\b/i },
    { label: 'Documentation', pattern: /\b(doc|docs|readme|typo|spelling)\b/i },
  ];
  const buckets = groups.map((group) => ({ label: group.label, items: [] }));
  const other = { label: 'Other work', items: [] };
  for (const message of messages) {
    const clean = message.replace(/^[a-f0-9]{7,}\s*/i, '').replace(/^(feat|fix|chore|docs|refactor|perf|style|test)(\([^)]*\))?:\s*/i, '').replace(/^Merge .*$/i, '').trim();
    if (!clean) continue;
    const target = groups.findIndex((group) => group.pattern.test(clean));
    const bucket = target >= 0 ? buckets[target] : other;
    if (!bucket.items.some((item) => item.toLowerCase() === clean.toLowerCase())) bucket.items.push(clean);
  }
  const paragraphs = [...buckets, other]
    .filter((bucket) => bucket.items.length)
    .map((bucket) => `${bucket.label}: ${bucket.items.slice(0, 8).join('; ')}.`);
  return paragraphs.join('\n\n') || 'The commit list did not include a readable description.';
}

export async function reviewData(eventId) {
  return publicReview(await loadReviewContent(eventId));
}

export async function summarizeActivity(eventId, mode = 'notes', force = false) {
  let review = await loadReviewContent(eventId);
  const evidence = {
    name: review.name,
    from: review.from,
    to: review.to,
    source: review.source,
    releaseNotes: review.releaseNotes,
    changelog: review.changelog,
  };

  if (mode === 'commits') {
    const comparison = await loadCommits(review);
    review.releaseUrl = comparison.url;
    evidence.commits = comparison.commits;
  }

  if (!aiAvailable()) {
    review.summary = null;
    review.summaryStatus = 'unavailable';
    review.message = 'Add an AI provider in AI setup to generate a plain-language update note.';
    return publicReview(review);
  }

  const reviewKey = mode === 'commits' ? `${review.eventId}:commits` : review._reviewKey;
  try {
    const result = await summarizeReview(reviewKey, evidence, { force });
    if (result.summary) {
      review.summary = result.summary;
      review.summaryStatus = result.cached ? 'cached' : 'generated';
      review.message = null;
    } else if (mode === 'commits' && evidence.commits?.length) {
      review.summary = groupCommits(evidence.commits);
      review.summaryStatus = 'generated';
      review.message = 'Built from the commit titles between the two versions.';
    } else {
      review.summary = null;
      review.summaryStatus = 'inconclusive';
      review.message = 'The release notes and changelog do not describe a clear user-visible change. Compare commits for a best-effort summary.';
    }
  } catch (error) {
    review.summary = null;
    review.summaryStatus = 'unavailable';
    review.message = error.message;
  }
  return publicReview(review);
}
