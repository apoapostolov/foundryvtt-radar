import React from 'react';
import { ArrowRight, Check, Copy, ExternalLink, KeyRound, Link2, RefreshCw, RotateCcw, ShoppingBag, Sparkles, Star, Trash2, Users } from 'lucide-react';
import { api } from './api';
import { relative } from './components';
import type {
  FoundryStoreStatus, GalleryItem, LlmPreset, LlmProvider, LocalSystem, PatreonPost, PatreonStatus, StoreFeed,
  UpdateHistory, UpdateItem, UpdateResult,
} from './types';

export function UpdatesPanel({ items, history, selected, setSelected, onApply, onRollback, onScan, onIgnore, onUninstall, onUninstallMany, busy, results }: {
  items: UpdateItem[];
  history: UpdateHistory[];
  selected: Set<string>;
  setSelected: (keys: Set<string>) => void;
  onApply: (keys: string[], dryRun: boolean) => void;
  onRollback: (id: number) => void;
  onScan: () => void;
  onIgnore: (key: string) => void;
  onUninstall: (key: string) => void;
  onUninstallMany: (keys: string[]) => void;
  busy: boolean;
  results: UpdateResult[];
}) {
  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key); else next.add(key);
    setSelected(next);
  };
  const keys = (all: boolean) => all ? items.filter((item) => !item.remote).map((item) => item.key) : [...selected];

  return (
    <div className="updates-panel">
      <div className="panel updates-head">
        <div>
          <h2>{items.length} local modules have a newer catalog version</h2>
          <span>Updates read the installed manifests under your Foundry data folder. Every applied update keeps a backup.</span>
        </div>
        <div className="update-actions">
          <button className="ghost" onClick={onScan} disabled={busy}><RefreshCw size={15} className={busy ? 'spin' : ''} /> Scan install</button>
          <button className="ghost" onClick={() => onApply(keys(false), true)} disabled={busy || !selected.size}>Preview</button>
          <button className="ghost" onClick={() => onApply(keys(false), false)} disabled={busy || !selected.size}>Update selected</button>
          <button className="primary" onClick={() => onApply(keys(true), false)} disabled={busy || !items.length}>Update all</button>
          <button className="danger" onClick={() => onUninstallMany(keys(false))} disabled={busy || !selected.size}>Uninstall selected</button>
        </div>
      </div>

      {!!results.length && (
        <div className="panel result-panel">
          {results.map((result) => (
            <div className={`result-row ${result.status}`} key={result.key}>
              <span>{result.status === 'done' ? <Check size={14} /> : <ArrowRight size={14} />}</span>
              <strong>{result.key}</strong>
              <span>{result.fromVersion || '?'} → {result.toVersion || '?'}</span>
              <em>{result.error || result.status}</em>
            </div>
          ))}
        </div>
      )}

      <div className="panel updates-list">
        <div className="updates-columns"><span /><span>Module</span><span>Installed</span><span>Catalog</span><span>Catalog update</span><span>Actions</span></div>
        {items.length === 0 && <div className="updates-empty">No updates found. Run a local install scan, then check again after a catalog sync.</div>}
        {items.map((item) => (
          <label className="updates-row" key={item.key}>
            <input type="checkbox" checked={selected.has(item.key)} disabled={item.remote} onChange={() => toggle(item.key)} />
            <span className="update-name">{item.name} {item.protected && <span className="mini-tag">PROTECTED</span>}<small>{item.localId}{item.remote ? ' · remote install' : ''}</small></span>
            <span className="mono old">{item.installedVersion}</span>
            <span className="mono new">{item.catalogVersion}</span>
            <span className="update-time">{relative(item.catalogUpdatedAt)}</span>
            <span className="update-row-actions">
              <button onClick={() => onIgnore(item.key)}>Ignore</button>
              {!item.remote && <button className="danger" onClick={() => onUninstall(item.key)}>Uninstall</button>}
            </span>
          </label>
        ))}
      </div>

      {!!history.length && (
        <div className="panel history-panel">
          <div className="panel-head"><h2>Update history</h2><span>Backups are kept so an update can be rolled back</span></div>
          {history.map((entry) => (
            <div className="history-row" key={entry.id}>
              <span className={`history-dot ${entry.status}`} />
              <strong>{entry.package_key}</strong>
              <span>{entry.from_version || '?'} → {entry.to_version || '?'}</span>
              <span>{entry.status}</span>
              <time>{relative(entry.at)}</time>
              {entry.status === 'done' && entry.backup_path && <button onClick={() => onRollback(entry.id)}><RotateCcw size={13} /> Restore</button>}
              {entry.error && <em title={entry.error}>{entry.error.slice(0, 60)}</em>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PatreonPanel({ status, posts, onConnect, onSync, onOpen }: {
  status: PatreonStatus | null;
  posts: PatreonPost[];
  onConnect: () => void;
  onSync: () => void;
  onOpen: (key: string) => void;
}) {
  return (
    <div className="patreon-panel">
      <div className="panel patreon-head">
        <div>
          <h2>{status?.connected ? `Connected as ${status.account?.accountName || 'Patreon account'}` : 'Connect Patreon'}</h2>
          <span>{status?.configured
            ? 'Posts from the creators you support are read on demand. Manifests and zip links become catalog entries with post timestamps.'
            : 'Set PATREON_CLIENT_ID and PATREON_CLIENT_SECRET for the local service, then restart it.'}</span>
        </div>
        <div className="update-actions">
          {!status?.connected && <button className="primary" onClick={onConnect} disabled={!status?.configured}>Connect</button>}
          {status?.connected && <button className="ghost" onClick={onSync}><RefreshCw size={15} /> Sync posts</button>}
        </div>
      </div>
      {!!status?.connected && (
        <div className="panel local-summary">
          <span><strong>{status.campaigns}</strong> creators</span>
          <span><strong>{status.posts}</strong> posts</span>
          <span><strong>{status.withLinks}</strong> with manifest or archive links</span>
        </div>
      )}
      <div className="panel">
        <div className="panel-head"><h2>Posts with package links</h2><span>Ordered by publication time</span></div>
        {!posts.length && <div className="updates-empty">No posts discovered yet. Connect Patreon and sync posts.</div>}
        {posts.map((post) => (
          <div className="patreon-row" key={post.id}>
            <span className="feed-dot"><Users size={14} /></span>
            <span className="feed-body">
              <strong>{post.title || 'Untitled post'}</strong>
              <span>{relative(post.published_at)}{!post.manifest_url && !post.archive_url ? ' · no direct package link' : ''}</span>
              <span className="patreon-links">
                {post.manifest_url && <a href={post.manifest_url} target="_blank" rel="noreferrer"><Link2 size={12} /> manifest</a>}
                {post.archive_url && <a href={post.archive_url} target="_blank" rel="noreferrer"><ExternalLink size={12} /> archive</a>}
                {post.url && <a href={post.url} target="_blank" rel="noreferrer">post</a>}
              </span>
            </span>
            {post.package_key && <button className="ghost" onClick={() => onOpen(post.package_key!)}>Open in catalog</button>}
          </div>
        ))}
      </div>
    </div>
  );
}

export function StoreFeedPanel({ feed, busy, onSync }: { feed: StoreFeed | null; busy: boolean; onSync: () => void }) {
  return (
    <div className="store-panel">
      <div className="panel store-head">
        <div>
          <h2>Store feed</h2>
          <span>Public Marketplace products, discovered in parallel with the catalog. Prices and product links are read from the store itself.</span>
        </div>
        <button className="ghost" onClick={onSync} disabled={busy}><RefreshCw size={15} className={busy ? 'spin' : ''} /> Sync feed</button>
      </div>
      {!!feed?.stats?.total && <div className="panel store-summary"><span><strong>{feed.stats.total}</strong> products tracked</span><span><strong>{feed.stats.priced}</strong> with prices</span></div>}
      <div className="panel store-list">
        {!feed?.items?.length && <div className="updates-empty">No store products captured yet. Sync the feed to discover new releases.</div>}
        {feed?.items?.map((product) => (
          <div className="store-row" key={product.key}>
            <span className="store-thumb">{product.image_url ? <img src={product.image_url} alt="" loading="lazy" /> : <ShoppingBag size={14} />}</span>
            <span className="store-body">
              <strong>{product.title}</strong>
              <span>{product.creator || 'Unknown creator'} · first seen {relative(product.first_seen_at)}</span>
            </span>
            <span className="store-price">{product.price === null ? 'price pending' : `${product.currency || 'USD'} ${product.price.toFixed(2)}`}</span>
            <a href={product.url} target="_blank" rel="noreferrer">Open product <ExternalLink size={12} /></a>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ServicesPanel({ patreon, foundry, busy, message, onPatreonConnect, onPatreonSync, onPatreonDisconnect, onFoundryLogin, onFoundryCapture, onFoundryData, onFoundryDisconnect }: {
  patreon: PatreonStatus | null;
  foundry: FoundryStoreStatus | null;
  busy: boolean;
  message: string | null;
  onPatreonConnect: () => void;
  onPatreonSync: () => void;
  onPatreonDisconnect: () => void;
  onFoundryLogin: () => void;
  onFoundryCapture: () => void;
  onFoundryData: () => void;
  onFoundryDisconnect: () => void;
}) {
  return (
    <div className="services-panel">
      <div className="panel services-head">
        <div>
          <h2>Connected accounts</h2>
          <span>Sessions stay on this machine.</span>
        </div>
        {message && <span className="service-message">{message}</span>}
      </div>
      <div className="services-grid">
        <section className="panel service-card">
          <div className="service-head">
            <span className="service-icon patreon"><Users size={18} /></span>
            <div>
              <h3>Patreon</h3>
              <span>Read posts from creators you follow and find manifest or archive links in them.</span>
            </div>
          </div>
          <div className={`service-status ${patreon?.connected ? 'ok' : ''}`}>
            {patreon?.connected ? `Connected as ${patreon.account?.accountName || 'Patreon account'}` : (patreon?.configured ? 'Not connected' : 'Client credentials missing')}
          </div>
          {patreon?.connected && <div className="service-stats"><span>{patreon.campaigns} creators</span><span>{patreon.posts} posts</span><span>{patreon.withLinks} with package links</span></div>}
          <div className="service-actions">
            {!patreon?.connected && <button className="primary" onClick={onPatreonConnect} disabled={busy || !patreon?.configured}><Link2 size={14} /> Connect Patreon</button>}
            {patreon?.connected && <button className="ghost" onClick={onPatreonSync} disabled={busy}><RefreshCw size={14} /> Sync posts</button>}
            {patreon?.connected && <button className="ghost" onClick={onPatreonDisconnect} disabled={busy}><Trash2 size={14} /> Disconnect</button>}
          </div>
        </section>
        <section className="panel service-card">
          <div className="service-head">
            <span className="service-icon foundry"><KeyRound size={18} /></span>
            <div>
              <h3>Foundry Store</h3>
              <span>Sign in through your browser, then capture the store JSON that Radar can read locally.</span>
            </div>
          </div>
          <div className={`service-status ${foundry?.connected ? 'ok' : ''}`}>
            {foundry?.connected ? `Connected${foundry.account?.name ? ` as ${foundry.account.name}` : ''}` : 'Not connected'}
          </div>
          <div className="service-actions">
            <button className="ghost" onClick={onFoundryLogin} title="Open Foundry login"><ExternalLink size={14} /> Login</button>
            <button className="primary" onClick={onFoundryCapture} disabled={busy} title="Capture from browser"><RefreshCw size={14} className={busy ? 'spin' : ''} /> Capture</button>
            {foundry?.connected && <button className="ghost" onClick={onFoundryData} title="View captured data"><ExternalLink size={14} /> Data</button>}
            {foundry?.connected && <button className="ghost" onClick={onFoundryDisconnect} disabled={busy}><Trash2 size={14} /> Disconnect</button>}
          </div>
          {foundry?.connected && <div className="service-stats"><span>{foundry.responseCount} JSON responses captured</span><span>{foundry.capturedAt ? `captured ${relative(foundry.capturedAt)}` : ''}</span></div>}
        </section>
      </div>
    </div>
  );
}

export function GalleryPanel({ items }: { items: GalleryItem[] }) {
  const [expanded, setExpanded] = React.useState(false);
  const visible = expanded ? items : items.slice(0, 4);
  const layout = visible.length === 1 ? 'one' : visible.length === 2 ? 'two' : visible.length === 3 ? 'three' : 'four';
  return (
    <div className="gallery-wrap">
      <div className="panel-head">
        <h2>Product media</h2>
        <span>Images and video shipped with the repository, arranged like a chat media group</span>
      </div>
      {!items.length && <div className="updates-empty">No product media found in the repository assets folder or README.</div>}
      <div className={`tg-grid ${layout}`}>
        {visible.map((item, index) => (
          <figure className={`tg-cell ${item.name.startsWith('hero') ? 'hero' : ''}`} key={item.src}>
            {item.type === 'video'
              ? <video src={item.src} controls preload="metadata" />
              : <img src={item.src} alt={item.caption} />}
            <figcaption>{item.caption}</figcaption>
            {index === 3 && items.length > 4 && !expanded && (
              <button className="tg-more" onClick={() => setExpanded(true)}>+{items.length - 4}</button>
            )}
          </figure>
        ))}
      </div>
      {expanded && items.length > 4 && <button className="ghost tg-collapse" onClick={() => setExpanded(false)}>Show first four</button>}
    </div>
  );
}

export function AIPanel({ providers, presets, onSave, onDelete, onTest, busy, message }: {
  providers: LlmProvider[];
  presets: LlmPreset[];
  onSave: (input: Record<string, string | number | boolean>, id?: number) => Promise<LlmProvider | void>;
  onDelete: (id: number) => void;
  onTest: (id: number) => void;
  busy: boolean;
  message: string | null;
}) {
  const empty = { preset: 'custom', name: '', baseUrl: '', model: '', apiKey: '', authMode: 'api_key', wireApi: 'chat', tokenSource: 'manual', enabled: true, isDefault: true };
  const [form, setForm] = React.useState<Record<string, string | number | boolean>>(empty);
  const [editing, setEditing] = React.useState<number | undefined>();
  const [login, setLogin] = React.useState<{ flow: 'device' | 'pkce'; code: string; verificationUrl: string; status: string } | null>(null);
  const [loginBusy, setLoginBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [pastedCode, setPastedCode] = React.useState('');
  const [models, setModels] = React.useState<{ id: string; label: string }[]>([]);
  const [modelError, setModelError] = React.useState<string | null>(null);
  const [modelsLoading, setModelsLoading] = React.useState(false);
  const [modelsCached, setModelsCached] = React.useState(false);
  const pollTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedPreset = presets.find((preset) => preset.id === String(form.preset));
  const oauthFlow = selectedPreset?.oauthFlow;
  const editingProvider = providers.find((provider) => provider.id === editing);

  const loadModels = React.useCallback(async (id: number, force = false) => {
    setModelsLoading(true);
    setModelError(null);
    try {
      const result = await api.llmModels(id, force);
      setModels(result.items);
      setModelsCached(result.cached);
      setForm((current) => current.model ? current : { ...current, model: result.items[0]?.id || '' });
    } catch (error) {
      setModels([]);
      setModelError((error as Error).message);
    } finally { setModelsLoading(false); }
  }, []);

  React.useEffect(() => {
    setModels([]);
    setModelError(null);
    if (editing) loadModels(editing);
  }, [editing, loadModels]);

  const clearPoll = () => {
    if (pollTimer.current) { clearTimeout(pollTimer.current); pollTimer.current = null; }
  };
  React.useEffect(() => clearPoll, []);

  const schedulePoll = (id: number, interval: number) => {
    clearPoll();
    pollTimer.current = setTimeout(async () => {
      try {
        const result = await api.pollOAuth(id);
        if (result.status === 'connected') {
          setLogin((current) => current ? { ...current, status: 'Connected' } : current);
          setCopied(false);
          clearPoll();
          return;
        }
        setLogin((current) => current ? { ...current, status: 'Waiting for approval…' } : current);
        schedulePoll(id, Math.max(3, result.interval || interval));
      } catch (error) {
        setLogin((current) => current ? { ...current, status: (error as Error).message } : current);
        clearPoll();
      }
    }, Math.max(3, interval) * 1000);
  };

  const startLogin = async (id: number) => {
    clearPoll();
    setLoginBusy(true);
    setLogin({ flow: 'device', code: '', verificationUrl: '', status: 'Starting…' });
    try {
      const result = await api.startOAuth(id);
      setLogin({ flow: result.flow, code: result.code, verificationUrl: result.verificationUrl, status: 'Waiting for approval…' });
      navigator.clipboard.writeText(result.code).then(() => setCopied(true)).catch(() => setCopied(false));
      window.open(result.verificationUrl, '_blank', 'noopener,noreferrer');
      if (result.flow === 'device') schedulePoll(id, result.interval || 5);
    } catch (error) { setLogin({ flow: 'device', code: '', verificationUrl: '', status: (error as Error).message }); } finally { setLoginBusy(false); }
  };

  const completeLogin = async () => {
    if (!editing || !pastedCode.trim()) return;
    setLoginBusy(true);
    try {
      const result = await api.completeOAuth(editing, pastedCode.trim());
      setLogin((current) => current ? { ...current, status: result.status === 'connected' ? 'Connected' : current.status } : current);
    } catch (error) { setLogin((current) => current ? { ...current, status: (error as Error).message } : current); } finally { setLoginBusy(false); }
  };

  const copyCode = async () => {
    if (!login?.code) return;
    try { await navigator.clipboard.writeText(login.code); setCopied(true); } catch { setCopied(false); }
  };

  const choosePreset = (id: string) => {
    const preset = presets.find((item) => item.id === id);
    setForm({ ...form, preset: id, baseUrl: preset?.baseUrl || '', model: preset?.model || '', authMode: preset?.authMode || 'api_key', wireApi: preset?.wireApi || 'chat', tokenSource: preset?.tokenSource || 'manual' });
    setLogin(null);
  };
  const edit = (provider: LlmProvider) => {
    setEditing(provider.id);
    setLogin(null);
    setPastedCode('');
    setForm({
      preset: provider.preset, name: provider.name, baseUrl: provider.baseUrl, model: provider.model,
      apiKey: '', authMode: provider.authMode, wireApi: provider.wireApi, tokenSource: provider.tokenSource,
      enabled: provider.enabled, isDefault: provider.isDefault,
    });
  };
  const save = async () => {
    const saved = await onSave(form, editing);
    if (saved && 'id' in saved) {
      setEditing(saved.id);
      if (oauthFlow && !saved.connected && !editingProvider?.connected) await startLogin(saved.id);
    } else {
      setForm(empty);
      setEditing(undefined);
      setLogin(null);
    }
  };

  return (
    <div className="ai-panel">
      <div className="panel ai-head">
        <div>
          <h2>AI providers</h2>
          <span>Connect an OpenAI-compatible provider, then generate a grounded summary in any package drawer.</span>
        </div>
        <span className="ai-count"><Sparkles size={14} /> {providers.length} provider{providers.length === 1 ? '' : 's'}</span>
      </div>

      <div className="panel ai-layout">
        <section className="ai-form">
          <div className="panel-head"><h2>{editing ? 'Edit provider' : 'Add a provider'}</h2><span>Saved locally in the Radar database</span></div>
          <div className="ai-fields">
            <label>Provider type
              <select value={String(form.preset)} onChange={(event) => choosePreset(event.target.value)}>
                {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
              </select>
            </label>
            <label>Name
              <input value={String(form.name)} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Local Llama" />
            </label>
            {!oauthFlow && <label>Base URL
              <input value={String(form.baseUrl)} onChange={(event) => setForm({ ...form, baseUrl: event.target.value })} placeholder="http://127.0.0.1:11434/v1" />
            </label>}
            <label>Model
              {editing ? (
                <div className="model-select-row">
                  {modelError ? (
                    <input value={String(form.model)} onChange={(event) => setForm({ ...form, model: event.target.value })} placeholder="enter a model id" />
                  ) : (
                    <select value={String(form.model)} onChange={(event) => setForm({ ...form, model: event.target.value })}>
                      <option value="">{modelsLoading ? 'Loading models' : 'Choose a model'}</option>
                      {models.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}
                      {form.model && !models.some((model) => model.id === form.model) && <option value={String(form.model)}>{String(form.model)} (saved)</option>}
                    </select>
                  )}
                  <button className="ghost" disabled={modelsLoading} onClick={() => loadModels(editing, true)} title="Refresh models" aria-label="Refresh models"><RefreshCw size={14} className={modelsLoading ? 'spin' : ''} /></button>
                </div>
              ) : (
                <input value={String(form.model)} onChange={(event) => setForm({ ...form, model: event.target.value })} placeholder="Save provider to load models" />
              )}
            </label>
            {editing && <p className="muted small">{modelError || (models.length ? `${models.length} models ${modelsCached ? 'cached for 24 hours' : 'fetched just now'}` : 'No model list available yet.')}</p>}
            {!oauthFlow && form.authMode === 'oauth' && <p className="muted small">This saved provider has no browser login flow. Add a new Codex, Claude or Grok provider to connect with a web page.</p>}
            {!oauthFlow && form.authMode !== 'oauth' && <label>{form.authMode === 'env' ? 'Credential source' : 'API key'}
              {form.authMode === 'env' ? (
                <input value={form.preset === 'opencode-go' ? 'OPENCODE_GO_API_KEY from the service environment' : 'OPENCODE_ZEN_API_KEY, then OPENCODE_GO_API_KEY, from the service environment'} readOnly />
              ) : (
                <input type="password" value={String(form.apiKey)} onChange={(event) => setForm({ ...form, apiKey: event.target.value })} placeholder={editing ? 'leave blank to keep the saved credential' : 'optional for local models'} autoComplete="off" />
              )}
            </label>}
            {oauthFlow && editing && (
              <div className="oauth-card">
                <div className="oauth-head"><span className="oauth-step">1</span><strong>Device login</strong><span className="oauth-sub">Browser approval</span></div>
                {!login && (editingProvider?.connected ? (
                  <p className="muted small">Already connected. Restart login only if you want to replace the saved session.</p>
                ) : (
                  <button className="primary" disabled={loginBusy || busy} onClick={() => startLogin(editing)}>{loginBusy ? 'Starting' : 'Connect with this account'}</button>
                ))}
                {login?.code ? (
                  <>
                    <div className="oauth-code-row">
                      <span className="oauth-code-label">Device code</span>
                      <code>{login.code}</code>
                      <button onClick={copyCode} title={copied ? 'Copied' : 'Copy code'} aria-label="Copy device code">{copied ? <Check size={15} /> : <Copy size={15} />}</button>
                    </div>
                    <div className="oauth-actions">
                      <button className="ghost" onClick={() => window.open(login.verificationUrl, '_blank', 'noopener,noreferrer')}><ExternalLink size={14} /> Open approval page</button>
                      <button className="ghost" disabled={loginBusy || busy} onClick={() => startLogin(editing)}>{loginBusy ? 'Starting' : 'Restart login'}</button>
                      {login.flow === 'pkce' && <button className="primary" disabled={loginBusy || busy || !pastedCode.trim()} onClick={completeLogin}>{loginBusy ? 'Connecting' : 'Complete login'}</button>}
                    </div>
                    {login.flow === 'pkce' && <input value={pastedCode} onChange={(event) => setPastedCode(event.target.value)} placeholder="paste code#state from the login page" />}
                  </>
                ) : <p className="muted small">{login?.status || (editingProvider?.connected ? 'Already connected.' : 'Start the browser login to connect this provider.')}</p>}
                {login && <span className={`oauth-status ${login.status === 'Connected' ? 'ok' : ''}`}>{login.status}</span>}
              </div>
            )}
            {form.tokenSource === 'pi-codex' && <p className="muted small">Opens the Codex approval page and stores the resulting session in Radar.</p>}
            {form.tokenSource === 'hermes-xai' && <p className="muted small">Opens the xAI approval page and stores the resulting session in Radar.</p>}
            {form.tokenSource === 'claude-file' && <p className="muted small">Opens Claude's approval page. Paste the callback code it shows after login.</p>}
            {form.preset === 'opencode-go' && <p className="muted small">OpenCode Go also receives an x-opencode-session header. Radar generates and stores that session id automatically.</p>}
            <div className="ai-flags">
              <label><input type="checkbox" checked={Boolean(form.enabled)} onChange={(event) => setForm({ ...form, enabled: event.target.checked })} /> Enabled</label>
              <label><input type="checkbox" checked={Boolean(form.isDefault)} onChange={(event) => setForm({ ...form, isDefault: event.target.checked })} /> Use as default</label>
            </div>
            <div className="ai-form-actions">
              <button className="primary" disabled={busy || (!oauthFlow && !form.baseUrl) || !form.model} onClick={save}><KeyRound size={14} /> {editing ? 'Save changes' : 'Add provider'}</button>
              {editing && <button className="ghost" onClick={() => { setEditing(undefined); setForm(empty); }}>Cancel</button>}
            </div>
            {message && <p className={`settings-test ${message.startsWith('Saved') || message.startsWith('OK') ? 'ok' : 'bad'}`}>{message}</p>}
          </div>
          <p className="muted small">The key is stored in <code>.data/radar.sqlite</code> and is never returned by the API. Ollama needs no key. Any provider that serves the chat completions route works.</p>
        </section>

        <section>
          <div className="panel-head"><h2>Configured providers</h2><span>Test before generating summaries</span></div>
          {!providers.length && <div className="updates-empty">No providers yet. Add one on the left.</div>}
          {providers.map((provider) => (
            <div className="provider-row" key={provider.id}>
              <span className="provider-mark"><Sparkles size={15} /></span>
              <span className="provider-body">
                <strong>{provider.name} {provider.isDefault && <em>default</em>} {provider.authMode === 'oauth' && <em className={provider.connected ? 'ok' : ''}>{provider.connected ? 'oauth connected' : 'oauth not connected'}</em>} {!provider.enabled && <em>disabled</em>}</strong>
                <small>{provider.preset} · {provider.model} · {provider.authMode} · {provider.wireApi}</small>
                <small className="mono">{provider.baseUrl}{provider.hasKey ? ' · key saved' : ' · no key'}</small>
              </span>
              <button className="ghost" disabled={busy} onClick={() => onTest(provider.id)}>Test</button>
              <button className="ghost" onClick={() => edit(provider)}>Edit</button>
              <button className="icon-btn" aria-label={`Delete ${provider.name}`} onClick={() => onDelete(provider.id)}><Trash2 size={15} /></button>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

export function AboutPanel({ onOpenAi }: { onOpenAi: () => void }) {
  return (
    <div className="about-panel">
      <div className="about-hero"><img src="/media/hero.png" alt="Foundry VTT Radar artwork" /><div><h2>A discovery console for the Foundry catalog</h2><p>Foundry lists packages alphabetically. Radar keeps a dated copy of that catalog so you can see what appeared, what changed, and what matters to your own table.</p></div></div>
      <div className="about-grid">
        <section className="panel">
          <h3>How it works</h3>
          <p>A local service reads the public Foundry package pages, stores each observation in SQLite and serves a searchable UI from that snapshot. Browsing stays fast and works even when the catalog site is slow.</p>
        </section>
        <section className="panel">
          <h3>What you can do</h3>
          <p>Order by update time, filter by type and Foundry version, save views, watch packages, and read source media from Foundry, GitHub and Patreon. Scan your own install to see what is installed and which modules support your systems.</p>
        </section>
        <section className="panel">
          <h3>What it cannot know</h3>
          <p>The public site exposes HTML instead of a JSON API, so a layout change can break collection until the parser is updated. Protected premium packages have no public download URL and must be installed through Foundry after entitlement.</p>
        </section>
        <section className="panel">
          <h3>AI summaries</h3>
          <p>Open a package and ask for a summary. Radar sends only the facts it already collected to the provider you configure, then stores the answer beside that package. It does not browse the web for the model.</p>
          <button className="ghost" onClick={onOpenAi}><Sparkles size={14} /> Open AI</button>
        </section>
      </div>
    </div>
  );
}

export function LocalPanel({ dataPath, systems, moduleCount, onFavorite, onScan, onSelect }: {
  dataPath: string;
  systems: LocalSystem[];
  moduleCount: number;
  onFavorite: (id: string, favorite: boolean) => void;
  onScan: () => void;
  onSelect: (id: string) => void;
}) {
  const favorites = systems.filter((system) => system.favorite).length;
  return (
    <div className="local-panel">
      <div className="panel">
        <div className="panel-head">
          <h2>Local Foundry installation</h2>
          <span>{dataPath}</span>
          <button className="ghost" onClick={onScan}><RefreshCw size={14} /> Rescan</button>
        </div>
        <div className="local-summary">
          <span><strong>{systems.length}</strong> systems detected</span>
          <span><strong>{moduleCount}</strong> modules detected</span>
          <span><strong>{favorites}</strong> favorite systems</span>
        </div>
        <div className="local-systems">
          {systems.map((system) => (
            <div className="local-system" key={system.id}>
              <button className={`star ${system.favorite ? 'on' : ''}`} onClick={() => onFavorite(system.id, !system.favorite)} aria-label="Toggle favorite system">
                <Star size={16} fill={system.favorite ? 'currentColor' : 'none'} />
              </button>
              <span className="local-system-title">{system.title || system.id}<small>{system.id} · v{system.version || '?'}</small></span>
              <span className={`local-match ${system.package_key ? '' : 'missing'}`}>{system.package_key ? 'in catalog' : 'not listed'}</span>
              <button className="ghost" onClick={() => onSelect(system.id)}>Show modules <ArrowRight size={13} /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
