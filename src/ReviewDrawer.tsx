import React from 'react';
import { ExternalLink, FileText, GitBranch, Github, RefreshCw, Sparkles, X } from 'lucide-react';
import { api } from './api';
import { SimpleMarkdown } from './components';
import type { ReviewData } from './types';

type Tab = 'whats' | 'release' | 'changelog';

export function ReviewDrawer({ eventId, onClose }: { eventId: number; onClose: () => void }) {
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const started = React.useRef(false);
  const [data, setData] = React.useState<ReviewData | null>(null);
  const [tab, setTab] = React.useState<Tab>('whats');
  const [busy, setBusy] = React.useState(false);
  const [lastMode, setLastMode] = React.useState<'notes' | 'commits'>('notes');
  const [error, setError] = React.useState<string | null>(null);
  const [heroFailed, setHeroFailed] = React.useState(false);

  const generate = React.useCallback(async (mode: 'notes' | 'commits', force = false) => {
    setBusy(true);
    setLastMode(mode);
    setError(null);
    try {
      const result = await api.summarizeActivityReview(eventId, mode, force);
      setData(result);
      if (result.summary) setTab('whats');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [eventId]);

  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    closeRef.current?.focus();
    api.activityReview(eventId)
      .then((result) => {
        setData(result);
        if (result.summaryStatus === 'unavailable') setTab('release');
        if (result.summaryStatus === 'pending') void generate('notes');
      })
      .catch((err) => setError((err as Error).message));
  }, [eventId, generate]);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const sourceLabel = data?.source === 'patreon' ? 'Creator post' : 'GitHub release';
  const sourceIcon = data?.source === 'patreon' ? <FileText size={13} /> : <Github size={13} />;
  const hasWhats = Boolean(data?.summary);
  const showCompare = Boolean(data?.canCompare && (!hasWhats || data?.summaryStatus === 'inconclusive'));

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer review-drawer" role="dialog" aria-modal="true" aria-label={`What's new for ${data?.name || 'package'}`} onClick={(event) => event.stopPropagation()}>
        <header>
          <div className="drawer-top-row">
            <span className="eyebrow">WHAT'S NEW</span>
            <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label="Close what's new"><X size={19} /></button>
          </div>
          <div className="drawer-title-row">
            <h2 title={data?.name}>{data?.name || 'Loading update'}</h2>
          </div>
        </header>
        <div className="drawer-scroll">
          {!data && !error && <div className="review-status"><RefreshCw size={15} className="spin" /> Loading release details</div>}
          {error && <div className="review-error">{error}</div>}
          {data && (
            <>
              <div className="review-hero">
                {data.heroUrl && !heroFailed
                  ? <img src={data.heroUrl} alt="" onError={() => setHeroFailed(true)} />
                  : <span>{data.name.slice(0, 1).toUpperCase()}</span>}
              </div>
              <div className="review-meta">
                <div className="review-meta-main">
                  <span className="review-source">{sourceIcon} {sourceLabel}</span>
                  {data.from && data.to && <span>{data.from} → {data.to}</span>}
                </div>
                <div className="review-links">
                  {data.releaseUrl && <a href={data.releaseUrl} target="_blank" rel="noreferrer">Open release <ExternalLink size={13} /></a>}
                  {data.changelogUrl && <a href={data.changelogUrl} target="_blank" rel="noreferrer">Open changelog <ExternalLink size={13} /></a>}
                  {data.postUrl && <a href={data.postUrl} target="_blank" rel="noreferrer">Open creator post <ExternalLink size={13} /></a>}
                </div>
              </div>

              <div className="review-tabs" role="tablist" aria-label="What's new sources">
                <button className={tab === 'whats' ? 'active' : ''} role="tab" aria-selected={tab === 'whats'} onClick={() => setTab('whats')}><Sparkles size={13} /> What's new</button>
                <button className={tab === 'release' ? 'active' : ''} role="tab" aria-selected={tab === 'release'} onClick={() => setTab('release')}>Release notes</button>
                <button className={tab === 'changelog' ? 'active' : ''} role="tab" aria-selected={tab === 'changelog'} onClick={() => setTab('changelog')}>Changelog</button>
              </div>

              <div className="review-body">
                {busy && <div className="review-status"><RefreshCw size={15} className="spin" /> Writing the update note</div>}
                {tab === 'whats' && !busy && (
                  <>
                    {hasWhats && (
                    <div className="review-summary">
                      <div className="review-text">{data.summary}</div>
                      <button
                        className="review-regenerate-glyph"
                        type="button"
                        disabled={busy}
                        title="Regenerate summary"
                        aria-label="Regenerate summary"
                        onClick={() => generate(lastMode, true)}
                      >
                        <RefreshCw size={14} className={busy ? 'spin' : undefined} />
                      </button>
                    </div>
                  )}
                    {!hasWhats && data.summaryStatus === 'unavailable' && (
                      <p className="review-note">AI is not available here. Read the release notes or changelog tabs below.</p>
                    )}
                    {!hasWhats && data.summaryStatus === 'inconclusive' && (
                      <p className="review-note">{data.message || 'The release notes did not describe a clear change.'}</p>
                    )}
                    {showCompare && (
                      <button className="primary review-compare" disabled={busy} onClick={() => generate('commits')}>
                        <GitBranch size={14} /> Compare commits between versions
                      </button>
                    )}
                    {data.message && data.summaryStatus === 'generated' && <p className="review-note">{data.message}</p>}
                    {error && <div className="review-error">{error}</div>}
                  </>
                )}
                {tab === 'release' && (
                  data.releaseNotes
                    ? <div className="review-text"><SimpleMarkdown content={data.releaseNotes} /></div>
                    : <p className="review-note">No release notes were found for this update.</p>
                )}
                {tab === 'changelog' && (
                  data.changelog
                    ? <div className="review-text"><SimpleMarkdown content={data.changelog} /></div>
                    : <p className="review-note">No changelog was found in the project repository.</p>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
