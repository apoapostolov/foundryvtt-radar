import React from 'react';
import { ExternalLink, RefreshCw, Users, X } from 'lucide-react';
import { api } from './api';
import { relative, SimpleMarkdown } from './components';
import type { PatreonCreatorDetail } from './types';

type Tier = PatreonCreatorDetail['tiers'][number];

function tierCost(tier: Tier): string {
  const amount = tier.amountCents / 100;
  const value = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return tier.currency ? `${tier.currency} ${value}` : value;
}

function tierGrade(tier: Tier): string {
  const amount = tier.amountCents / 100;
  if (amount <= 5) return 'common';
  if (amount <= 10) return 'uncommon';
  if (amount <= 25) return 'rare';
  if (amount <= 50) return 'epic';
  if (amount <= 100) return 'legendary';
  return 'mythic';
}

export function PatreonCreatorDrawer({ creatorId, refreshKey, onClose }: { creatorId: string; refreshKey: string | null; onClose: () => void }) {
  const [data, setData] = React.useState<PatreonCreatorDetail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const loaded = React.useRef<string | null>(null);

  React.useEffect(() => {
    const key = `${creatorId}:${refreshKey || ''}`;
    if (loaded.current === key) return;
    loaded.current = key;
    setData(null);
    setError(null);
    api.patreonCreator(creatorId)
      .then(setData)
      .catch((err) => setError((err as Error).message));
  }, [creatorId, refreshKey]);

  React.useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const hero = data?.image_file || data?.image_url || null;
  const newestPost = data?.last_post_at || data?.posts[0]?.publishedAt || null;
  const postAgeMs = newestPost ? Date.now() - Date.parse(newestPost) : null;
  const postAgeMonths = postAgeMs === null ? null : postAgeMs / (1000 * 60 * 60 * 24 * 30);
  const creatorAgeTag = postAgeMonths === null ? null : postAgeMonths >= 12 ? 'dead' : postAgeMonths >= 3 ? 'abandoned' : postAgeMonths >= 1 ? 'stale' : null;
  const creatorAgeTitle = creatorAgeTag === 'stale' ? 'No posts for at least 1 month' : creatorAgeTag === 'abandoned' ? 'No posts for at least 3 months' : creatorAgeTag === 'dead' ? 'No posts for at least 12 months' : '';

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer creator-drawer" onClick={(event) => event.stopPropagation()}>
        <header>
          <div><h2>{data?.name || 'Patreon creator'}</h2></div>
          <button className="icon-btn" ref={closeRef} onClick={onClose} aria-label="Close creator details"><X size={19} /></button>
        </header>
        <div className="drawer-scroll">
          {error && <div className="review-error">{error}</div>}
          {!data && !error && <div className="review-status"><RefreshCw size={15} className="spin" /> Loading creator details</div>}
          {data && (
            <>
              <div className={`creator-hero ${hero ? '' : 'generated'}`}>
                {hero ? <img src={hero} alt="" /> : <span>{data.name?.slice(0, 1).toUpperCase() || '?'}</span>}
              </div>
              <div className="creator-meta">
                <span className="review-source"><Users size={12} /> Patreon creator</span>
                {creatorAgeTag && <span className={`creator-age-chip ${creatorAgeTag}`} title={creatorAgeTitle} aria-label={creatorAgeTitle}>{creatorAgeTag}</span>}
                {data.url && <a href={data.url} target="_blank" rel="noreferrer">Open creator page <ExternalLink size={12} /></a>}
              </div>
              <div className="creator-stats">
                <div><small>Last post</small><strong>{newestPost ? relative(newestPost) : 'No cached posts'}</strong></div>
                <div><small>Cached posts</small><strong>{data.posts.length}</strong></div>
              </div>
              <section className="creator-section">
                <h4>Membership tiers</h4>
                {data.tiers.length ? (
                  <div className="tier-grid">
                    {data.tiers.map((tier) => {
                      const grade = tierGrade(tier);
                      return (
                        <div className={`tier-widget tier-${grade}`} key={tier.id} tabIndex={0} aria-label={`${tier.name}, ${tierCost(tier)} tier`}>
                          <div className="tier-portrait">
                            {tier.imageUrl && <img src={tier.imageUrl} alt="" loading="lazy" />}
                            <div className="tier-main">
                              <strong>{tier.name}</strong>
                              <span>{tierCost(tier)}</span>
                            </div>
                          </div>
                          <div className="tier-benefits">{tier.benefits || 'No benefits listed for this tier.'}</div>
                        </div>
                      );
                    })}
                  </div>
                ) : <p className="review-note">{data.tiersError ? `Tier data unavailable: ${data.tiersError}` : 'No public tiers were found on the creator page.'}</p>}
              </section>
              <section className="creator-section">
                <h4>Description</h4>
                <SimpleMarkdown content={data.description || 'No description was provided by Patreon.'} />
              </section>
              <section className="creator-section">
                <h4>Products</h4>
                {data.products.length ? (
                  <div className="creator-products">
                    {data.products.map((product) => {
                      const body = (
                        <>
                          <span className="creator-product-main">
                            <strong>{product.name}</strong>
                            {product.product_type && <em>{product.product_type}</em>}
                            {product.version && <span className="mini-tag">{product.version}</span>}
                          </span>
                          <span className="creator-product-meta">Last mentioned {product.last_post_at ? relative(product.last_post_at) : 'unknown'}</span>
                          {product.master_post_url && <ExternalLink size={12} />}
                        </>
                      );
                      return product.master_post_url
                        ? <a className="creator-product" href={product.master_post_url} target="_blank" rel="noreferrer" key={product.id} title="Open the best post for this product">{body}</a>
                        : <div className="creator-product" key={product.id}>{body}</div>;
                    })}
                  </div>
                ) : <p className="review-note">No products were discovered from cached posts yet.</p>}
              </section>
              <section className="creator-section">
                <h4>Latest posts</h4>
                {data.posts.length ? (
                  <div className="creator-posts">
                    {data.posts.map((post) => (
                      <a className="creator-post" href={post.url || '#'} target="_blank" rel="noreferrer" key={post.id}>
                        <span>{relative(post.publishedAt)}</span>
                        <strong>{post.title || 'Untitled post'}</strong>
                        <ExternalLink size={12} />
                      </a>
                    ))}
                  </div>
                ) : <p className="review-note">No posts are cached for this creator yet.</p>}
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
