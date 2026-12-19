'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  getPublicStore,
  listPublicProducts,
  isOk,
  formatMoney,
  type PublicStoreView,
  type PublicProductView,
} from '../../../lib/order-api';
import { BuyerShell } from '../../../components/buyer-shell';
import { IconStore, IconPackage } from '../../../components/icons';
import { safePublicImageUrl } from '../../../lib/public-store-display';

export default function PublicStorePage() {
  const params = useParams<{ slug: string }>();
  const [store, setStore] = useState<PublicStoreView | null>(null);
  const [allProducts, setAllProducts] = useState<PublicProductView[]>([]);
  const [visibleProducts, setVisibleProducts] = useState<PublicProductView[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [filtering, setFiltering] = useState(false);

  const categories = useMemo(
    () =>
      Array.from(
        new Set(allProducts.map((p) => p.category).filter((c): c is string => Boolean(c))),
      ).sort(),
    [allProducts],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError('');
      const s = await getPublicStore(params.slug);
      if (!active) return;
      if (!isOk(s)) {
        setError(s.error.message);
        setLoading(false);
        return;
      }
      setStore(s.data);
      const p = await listPublicProducts(params.slug);
      if (!active) return;
      if (isOk(p)) {
        setAllProducts(p.data);
        setVisibleProducts(p.data);
      } else {
        setError(p.error.message);
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [params.slug]);

  useEffect(() => {
    if (loading) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setFiltering(true);
      const r = await listPublicProducts(params.slug, { q: query, category });
      if (!active) return;
      if (isOk(r)) setVisibleProducts(r.data);
      else setError(r.error.message);
      setFiltering(false);
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [params.slug, query, category, loading]);

  return (
    <BuyerShell subtitle="公开店铺">
      {loading ? (
        <p className="loading">
          <span className="spinner" /> 店铺加载中…
        </p>
      ) : error ? (
        <div className="alert alert-error">{error}</div>
      ) : store ? (
        <>
          <section className="store-hero">
            {(() => {
              const logo = safePublicImageUrl(store.logo_ref);
              return logo ? (
                // Real store-provided logo only; never a fabricated identity.
                <img className="store-hero-icon" src={logo} alt={`${store.name} 店铺标识`} />
              ) : (
                <div className="store-hero-icon" aria-label="店铺暂无标识">
                  <IconStore size={28} />
                </div>
              );
            })()}
            <h1>{store.name}</h1>
            {store.description && <p className="muted">{store.description}</p>}
          </section>

          <section className="card store-filter" aria-label="商品搜索与分类">
            <div className="store-filter-row">
              <label className="field">
                <span>搜索商品</span>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="按名称、描述或分类搜索"
                  aria-label="搜索商品"
                />
              </label>
              <label className="field">
                <span>商品分类</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  aria-label="商品分类"
                >
                  <option value="">全部分类</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setQuery('');
                  setCategory('');
                }}
                disabled={!query && !category}
              >
                清除筛选
              </button>
            </div>
            <p className="subtle" aria-live="polite">
              {filtering ? '正在筛选…' : `共 ${visibleProducts.length} 件在售商品`}
            </p>
          </section>

          <h2 className="section-title">
            <IconPackage size={18} /> 在售数字商品
          </h2>
          {visibleProducts.length === 0 ? (
            <div className="empty">
              <p>
                {query || category ? '没有匹配的商品，请调整筛选条件。' : '该店铺暂无在售商品。'}
              </p>
            </div>
          ) : (
            <div className="product-grid">
              {visibleProducts.map((p) => (
                <Link
                  key={p.id}
                  href={`/s/${params.slug}/products/${p.id}`}
                  className="product-card"
                >
                  <div
                    className="product-card-thumb"
                    aria-label="商品暂无封面"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <IconPackage size={30} />
                    <span className="subtle">暂无封面</span>
                  </div>
                  <div className="product-card-body">
                    <h3>{p.name}</h3>
                    {p.category && <span className="badge">{p.category}</span>}
                    <p className="muted clamp-2">{p.description || '数字商品'}</p>
                    <strong className="price">
                      {formatMoney(p.amount_minor, p.pricing_currency)}
                    </strong>
                    {!p.has_digital_file && <span className="badge badge-amber">暂无交付文件</span>}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </>
      ) : null}
    </BuyerShell>
  );
}
