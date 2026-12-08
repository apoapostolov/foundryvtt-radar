import React from 'react';
import { ExternalLink, LayoutGrid, List, RefreshCw, ShoppingBag, X } from 'lucide-react';
import { ImageLightbox, relative } from './components';
import { useCardTitleRows } from './useCardTitleRows';
import type { Package, StoreFeed, StoreProduct } from './types';

type StoreSort = 'updated' | 'seen' | 'price';
type StoreMode = 'cards' | 'table';

const priceLabel = (product: StoreProduct) => product.price === null || product.price === undefined ? null : `${product.currency || 'USD'} ${product.price.toFixed(2)}`;
const updated = (product: StoreProduct) => product.updated_at || product.published_at || product.last_seen_at;

function StoreThumb({ product, onZoom }: { product: StoreProduct; onZoom: () => void }) {
  if (!product.image_url) return <span className="store-thumb"><ShoppingBag size={16} /></span>;
  return (
    <button
      className="store-thumb zoomable"
      onClick={(event) => { event.stopPropagation(); onZoom(); }}
      aria-label={`Zoom ${product.title} image`}
      title="Open darkroom view"
    >
      <img src={product.image_url} alt="" loading="lazy" />
    </button>
  );
}

export function storeProductFromPackage(pkg: Package): StoreProduct {
  return {
    key: pkg.key, slug: pkg.slug, title: pkg.name, creator: pkg.author, creator_url: pkg.author_url,
    url: pkg.store_url || pkg.source_url || '', price: pkg.price ?? null, currency: pkg.currency ?? null,
    image_url: pkg.image_url ?? null, description: pkg.description, description_full: pkg.description_full ?? null,
    summary: null, screenshots: pkg.screenshots || [], systems: [], tags: pkg.labels || [],
    first_seen_at: pkg.first_seen_at, last_seen_at: pkg.last_seen_at, price_fetched_at: null,
    updated_at: pkg.updated_at, published_at: null, rating: null, rating_count: null,
    verified_version: pkg.version, minimum_version: null, maximum_version: null, header_image_url: null,
  };
}

export function StoreDrawer({ product, onClose, onZoom }: { product: StoreProduct; onClose: () => void; onZoom: (url: string, caption: string, source: string) => void }) {
  const closeRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => { closeRef.current?.focus(); }, []);
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const versions = [product.minimum_version, product.maximum_version].filter(Boolean).join(' - ') || product.verified_version || 'unknown';
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer store-drawer" role="dialog" aria-modal="true" aria-label={`${product.title} details`} onClick={(event) => event.stopPropagation()}>
        <header>
          <div className="drawer-top-row">
            <span className="type-pill store">STORE</span>
            <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label="Close details"><X size={19} /></button>
          </div>
          <div className="drawer-title-row">
            <h2 title={product.title}>{product.title}</h2>
            {priceLabel(product) && <span className="store-price">{priceLabel(product)}</span>}
          </div>
        </header>
        <div className="drawer-scroll">
          {product.image_url && (
            <button className="drawer-hero" onClick={() => onZoom(product.image_url!, `${product.title} cover`, product.url)} aria-label={`Zoom ${product.title} cover`}>
              <img src={product.image_url} alt="" />
              <span>store cover</span>
            </button>
          )}
          <section>
            <h4>Description</h4>
            <p className="description">{product.description_full || product.description || 'The store did not provide a description for this product.'}</p>
          </section>
          {!!product.screenshots.length && (
            <section>
              <h4>Screenshots</h4>
              <div className="drawer-gallery">
                {product.screenshots.map((url) => (
                  <button key={url} onClick={() => onZoom(url, product.title, product.url)} aria-label={`Zoom screenshot from ${product.title}`}>
                    <img src={url} alt="" loading="lazy" />
                  </button>
                ))}
              </div>
            </section>
          )}
          <section>
            <h4>Product facts</h4>
            <div className="facts compact">
              <div><small>Creator</small><strong>{product.creator || 'Unknown'}</strong></div>
              <div><small>Updated</small><strong>{updated(product) ? relative(updated(product)) : 'unknown'}</strong></div>
              <div><small>Published</small><strong>{product.published_at ? relative(product.published_at) : 'unknown'}</strong></div>
              <div><small>Foundry versions</small><strong>{versions}</strong></div>
              <div><small>Rating</small><strong>{product.rating === null ? 'unrated' : `${product.rating.toFixed(1)} (${product.rating_count || 0})`}</strong></div>
              {priceLabel(product) && <div><small>Price</small><strong>{priceLabel(product)}</strong></div>}
            </div>
          </section>
          {!!product.systems.length && <section><h4>Systems</h4><div className="label-row">{product.systems.map((system) => <span className="mini-tag" key={system}>{system}</span>)}</div></section>}
          {!!product.tags.length && <section><h4>Tags</h4><div className="label-row">{product.tags.map((tag) => <span className="mini-tag" key={tag}>{tag}</span>)}</div></section>}
          <section>
            <h4>Links</h4>
            <div className="link-grid">
              <a href={product.url} target="_blank" rel="noreferrer"><ShoppingBag size={13} /> Product page <ExternalLink size={12} /></a>
              {product.creator_url && <a href={product.creator_url} target="_blank" rel="noreferrer">Creator page <ExternalLink size={12} /></a>}
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
}

export function StoreFeedPanel({ feed, busy, sort, onSort, onSync, onLoadMore, loadingMore }: {
  feed: StoreFeed | null;
  busy: boolean;
  sort: StoreSort;
  onSort: (sort: StoreSort) => void;
  onSync: () => void;
  onLoadMore: () => void;
  loadingMore: boolean;
}) {
  const [mode, setMode] = React.useState<StoreMode>(() => {
    const saved = localStorage.getItem('radar.storeMode');
    return saved === 'cards' || saved === 'table' ? saved : 'cards';
  });
  const cardsRef = React.useRef<HTMLDivElement>(null);
  useCardTitleRows(cardsRef, '.store-card', '.store-card-main strong');
  const [selected, setSelected] = React.useState<StoreProduct | null>(null);
  const [zoom, setZoom] = React.useState<{ url: string; caption: string; source: string } | null>(null);
  React.useEffect(() => { localStorage.setItem('radar.storeMode', mode); }, [mode]);
  React.useEffect(() => { setSelected(null); setZoom(null); }, [feed?.items]);
  const items = feed?.items || [];
  const openZoom = (url: string | null, caption: string, source: string) => { if (url) setZoom({ url, caption, source }); };

  return (
    <div className="store-panel">
      <div className="panel store-head">
        <div>
          <h2>Store feed</h2>
          <span>Public Marketplace products, discovered in parallel with the catalog. Metadata and screenshots come from the product page.</span>
        </div>
        <div className="store-controls">
          <select value={sort} onChange={(event) => onSort(event.target.value as StoreSort)} aria-label="Store sort">
            <option value="updated">Update date</option>
            <option value="seen">First seen</option>
            <option value="price">Price</option>
          </select>
          <div className="segmented">
            <button className={mode === 'cards' ? 'on' : ''} onClick={() => setMode('cards')} aria-label="Card view"><LayoutGrid size={16} /></button>
            <button className={mode === 'table' ? 'on' : ''} onClick={() => setMode('table')} aria-label="Table view"><List size={16} /></button>
          </div>
          <button className="ghost" onClick={onSync} disabled={busy}><RefreshCw size={15} className={busy ? 'spin' : ''} /> Sync feed</button>
        </div>
      </div>
      {!!feed?.stats?.total && <div className="panel store-summary"><span><strong>{feed.stats.total}</strong> products tracked</span><span><strong>{feed.stats.priced}</strong> with prices</span></div>}
      {!items.length && <div className="panel updates-empty">No store products captured yet. Sync the feed to discover new releases.</div>}
      {mode === 'cards' ? (
        <div className="store-cards" ref={cardsRef}>
          {items.map((product) => (
            <article className="panel store-card" key={product.key}>
              <StoreThumb product={product} onZoom={() => openZoom(product.image_url, `${product.title} cover`, product.url)} />
              <button className="store-card-main" onClick={() => setSelected(product)} aria-label={`Open ${product.title} details`}>
                <strong>{product.title}</strong>
                <span>{product.creator || 'Unknown creator'}</span>
                <span className="store-card-date">Updated {relative(updated(product))}</span>
              </button>
              <div className="store-card-foot">
                {priceLabel(product) && <span className="store-price">{priceLabel(product)}</span>}
                <a href={product.url} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>Open product <ExternalLink size={12} /></a>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="panel store-list store-table">
          {items.map((product) => (
            <div className="store-row" key={product.key}>
              <StoreThumb product={product} onZoom={() => openZoom(product.image_url, `${product.title} cover`, product.url)} />
              <button className="store-row-main" onClick={() => setSelected(product)} aria-label={`Open ${product.title} details`}>
                <strong>{product.title}</strong>
                <span>{product.creator || 'Unknown creator'} · updated {relative(updated(product))}</span>
              </button>
              {priceLabel(product) && <span className="store-price">{priceLabel(product)}</span>}
              <a href={product.url} target="_blank" rel="noreferrer">Open product <ExternalLink size={12} /></a>
            </div>
          ))}
        </div>
      )}
      {!!feed?.stats?.total && items.length < feed.stats.total && (
        <button className="ghost store-more" onClick={onLoadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading more products' : `Load ${Math.min(300, feed.stats.total - items.length)} more of ${feed.stats.total}`}
        </button>
      )}
      {selected && <StoreDrawer product={selected} onClose={() => setSelected(null)} onZoom={openZoom} />}
      {zoom && <ImageLightbox imageUrl={zoom.url} sourceUrl={zoom.source} caption={zoom.caption} hue={265} onClose={() => setZoom(null)} />}
    </div>
  );
}
