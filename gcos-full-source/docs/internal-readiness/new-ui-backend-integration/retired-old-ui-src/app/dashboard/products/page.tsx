'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  me,
  logout,
  isOk,
  listProducts,
  changeProductStatus,
  type Identity,
  type ProductView,
} from '../../../lib/auth-api';
import {
  filterProducts,
  buildCategoryOptions,
  resolveIncludeArchived,
  parseProductFilters,
  serializeProductFilters,
  hasActiveFilters,
  productToCsvRow,
  PRODUCT_CSV_COLUMNS,
  categoryLabel,
  DEFAULT_PRODUCT_FILTERS,
  type ProductFilterState,
  type ProductStatusFilter,
  type ProductSortField,
  type SortOrder,
} from '../../../lib/product-filters';
import { exportCSV } from '../../../lib/export-csv';
import { MerchantShell } from '../../../components/merchant-shell';
import { Badge, StatusBadge, Table, Toast, type Column } from '../../../components/merchant-ui';
import {
  IconPlus,
  IconEdit,
  IconEye,
  IconArchive,
  IconShoppingBag,
} from '../../../components/icons';

function money(p: ProductView): string {
  return `${p.pricing_currency} ${(p.amount_minor / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
}

export default function ProductsPage() {
  const router = useRouter();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [products, setProducts] = useState<ProductView[]>([]);
  // showArchived is the legacy "view archived" toggle. It is combined with
  // the status filter via resolveIncludeArchived so the two can never
  // contradict each other (see product-filters.ts ARCHIVE SEMANTICS).
  const [showArchived, setShowArchived] = useState(false);
  const [filter, setFilter] = useState<ProductFilterState>(DEFAULT_PRODUCT_FILTERS);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(false);
  const [reload, setReload] = useState(0);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  // Restore all five filter params from the URL on mount. Invalid values are
  // sanitized by parseProductFilters; selecting 'archived' also aligns the
  // legacy toggle so the loaded data set actually contains archived rows.
  useEffect(() => {
    const parsed = parseProductFilters(window.location.search);
    setFilter(parsed);
    if (parsed.status === 'archived') setShowArchived(true);
    setInitialized(true);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/products');
        return;
      }
      setIdentity(who.data);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  // Only the status filter (and the archive toggle) affect which rows the
  // API returns. Search / category / sort run on the full already-loaded set.
  useEffect(() => {
    if (!initialized) return;
    let active = true;
    setLoading(true);
    setApiError(null);
    (async () => {
      const includeArchived = resolveIncludeArchived(filter.status, showArchived);
      const r = await listProducts({ includeArchived });
      if (!active) return;
      setLoading(false);
      if (!isOk(r)) {
        setApiError(r.error.message);
        setProducts([]);
        return;
      }
      setProducts(r.data);
    })();
    return () => {
      active = false;
    };
  }, [filter.status, showArchived, reload, initialized]);

  // Keep the URL in sync with the active filters (refresh-safe, shareable).
  useEffect(() => {
    if (!initialized) return;
    const qs = serializeProductFilters(filter);
    window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''));
  }, [filter, initialized]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  async function doStatus(id: string, status: string, msg: string) {
    const r = await changeProductStatus(id, status);
    if (isOk(r)) {
      setToast({ ok: true, text: msg });
      setReload((v) => v + 1);
    } else setToast({ ok: false, text: r.error.message });
  }

  // Selecting 'archived' aligns the toggle so both views agree that archived
  // rows are in scope; leaving that view resets status to 'all'.
  function onStatusChange(v: ProductStatusFilter) {
    setFilter((f) => ({ ...f, status: v }));
    if (v === 'archived') setShowArchived(true);
  }

  function toggleArchived() {
    const next = !showArchived;
    setShowArchived(next);
    if (!next && filter.status === 'archived') setFilter((f) => ({ ...f, status: 'all' }));
  }

  function clearFilters() {
    setFilter(DEFAULT_PRODUCT_FILTERS);
    setShowArchived(false);
  }

  // Full filtered set (no truncation) -> CSV keeps BOM / escaping / formula
  // guard via the shared exporter; no pagination is simulated.
  function exportProductsCsv() {
    if (!filtered.length) {
      setToast({ ok: false, text: '当前筛选条件下没有可导出的商品。' });
      return;
    }
    exportCSV('商品管理', filtered.map(productToCsvRow), PRODUCT_CSV_COLUMNS);
    setToast({ ok: true, text: `已导出 ${filtered.length} 个商品（当前筛选条件 · 本租户数据）。` });
  }

  const filtered = filterProducts(products, filter);
  const categoryOptions = buildCategoryOptions(products);
  const noDataAtAll = products.length === 0;
  const noMatch = products.length > 0 && filtered.length === 0;

  const columns: Column<ProductView>[] = [
    {
      title: '商品',
      key: 'name',
      render: (p) => (
        <div>
          <div className="ui-cell-main">{p.name}</div>
          <div className="ui-cell-sub">{p.id}</div>
        </div>
      ),
    },
    { title: '分类', render: (p) => <Badge tone="blue">{p.category || '未分类'}</Badge> },
    { title: '类型', render: (p) => (p.type === 'digital' ? '数字商品' : '实体商品') },
    { title: '价格', render: (p) => <span className="ui-cell-strong">{money(p)}</span> },
    { title: '状态', render: (p) => <StatusBadge s={p.status} human /> },
    {
      title: '操作',
      render: (p) => (
        <div className="row-actions">
          <Link href={`/dashboard/products/${p.id}`} className="btn btn-icon btn-sm" title="详情">
            <IconEye size={15} />
          </Link>
          {p.status !== 'archived' && (
            <Link
              href={`/dashboard/products/${p.id}/edit`}
              className="btn btn-icon btn-sm"
              title="编辑"
            >
              <IconEdit size={15} />
            </Link>
          )}
          {p.status === 'active' && (
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => void doStatus(p.id, 'draft', '已下架')}
            >
              下架
            </button>
          )}
          {p.status === 'draft' &&
            (p.type === 'digital' ? (
              <button
                className="btn btn-sm btn-outline"
                onClick={() => void doStatus(p.id, 'active', '已上架')}
              >
                上架
              </button>
            ) : (
              <span
                className="ui-cell-sub"
                title="实体商品暂不支持在线上架，后端仅允许数字商品发布"
                style={{ cursor: 'not-allowed' }}
              >
                暂不可上架
              </span>
            ))}
          {p.status === 'archived' ? (
            <button
              className="btn btn-sm btn-outline"
              onClick={() => void doStatus(p.id, 'draft', '已恢复为草稿')}
            >
              恢复
            </button>
          ) : (
            <button
              className="btn btn-sm btn-danger"
              onClick={() => void doStatus(p.id, 'archived', '已归档')}
            >
              归档
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <MerchantShell email={identity?.email ?? ''} role={identity?.role} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">商品管理</h1>
          <p className="ui-subtitle">
            按名称 / 状态 / 分类搜索筛选 · 排序定位 · CSV 导出 · 仅展示本租户商品
          </p>
        </div>
        <div className="ui-head-actions">
          <Link href="/dashboard/products/new" className="btn btn-primary">
            <IconPlus size={15} /> 新增商品
          </Link>
          <button className="btn btn-outline" type="button" onClick={toggleArchived}>
            <IconArchive size={15} /> {showArchived ? '查看在售' : '查看归档'}
          </button>
          <button
            className="btn btn-outline"
            type="button"
            disabled={!filtered.length}
            onClick={exportProductsCsv}
            aria-label="导出商品 CSV"
          >
            导出 CSV
          </button>
        </div>
      </div>

      <div className="ui-card">
        <div className="ui-card-head">
          <h2>商品列表（{filtered.length}）</h2>
          <div className="ui-head-actions">
            <div className="ui-search">
              <IconShoppingBag size={15} />
              <input
                value={filter.q}
                onChange={(e) => setFilter((f) => ({ ...f, q: e.target.value }))}
                placeholder="搜索商品名称…"
                aria-label="搜索商品名称"
              />
            </div>
            <button
              className="btn btn-outline btn-sm"
              type="button"
              onClick={clearFilters}
              disabled={!hasActiveFilters(filter)}
              aria-label="清空筛选"
            >
              清空筛选
            </button>
          </div>
        </div>

        <div className="ui-order-filters ui-product-filters">
          <label className="ui-filter-field">
            <span>状态</span>
            <select
              className="ui-select"
              value={filter.status}
              onChange={(e) => onStatusChange(e.target.value as ProductStatusFilter)}
              aria-label="按状态筛选"
            >
              <option value="all">全部状态</option>
              <option value="draft">草稿</option>
              <option value="active">已发布</option>
              <option value="archived">已归档</option>
            </select>
          </label>
          <label className="ui-filter-field">
            <span>分类</span>
            <select
              className="ui-select"
              value={filter.category}
              onChange={(e) => setFilter((f) => ({ ...f, category: e.target.value }))}
              aria-label="按分类筛选"
            >
              <option value="">全部分类</option>
              {categoryOptions.map((o) => (
                <option key={o.key} value={o.key}>
                  {categoryLabel(o.key)}（{o.count}）
                </option>
              ))}
            </select>
          </label>
          <label className="ui-filter-field">
            <span>排序字段</span>
            <select
              className="ui-select"
              value={filter.sort}
              onChange={(e) =>
                setFilter((f) => ({ ...f, sort: e.target.value as ProductSortField }))
              }
              aria-label="排序字段"
            >
              <option value="created_at">创建时间</option>
              <option value="updated_at">更新时间</option>
              <option value="name">商品名称</option>
            </select>
          </label>
          <label className="ui-filter-field">
            <span>顺序</span>
            <select
              className="ui-select"
              value={filter.order}
              onChange={(e) => setFilter((f) => ({ ...f, order: e.target.value as SortOrder }))}
              aria-label="排序顺序"
            >
              <option value="desc">降序</option>
              <option value="asc">升序</option>
            </select>
          </label>
          <span className="ui-filter-hint">
            {showArchived ? '含归档商品' : '在售范围'} · 数据源为 API
            全量结果，前端即时筛选排序（未实现服务端分页）
          </span>
        </div>

        <div className="ui-card-body flush">
          {loading ? (
            <p className="loading">
              <span className="spinner" /> 加载中…
            </p>
          ) : apiError ? (
            <div className="ui-empty">
              <IconArchive size={36} />
              <p>商品加载失败</p>
              <p className="muted">{apiError}</p>
              <button
                className="btn btn-outline btn-sm"
                type="button"
                onClick={() => setReload((v) => v + 1)}
              >
                重试
              </button>
            </div>
          ) : noDataAtAll ? (
            <Table
              columns={columns}
              rows={[]}
              empty={
                <div>
                  <IconArchive size={36} />
                  <p>还没有商品</p>
                  <p className="muted">点击「新增商品」创建第一个商品。</p>
                </div>
              }
            />
          ) : noMatch ? (
            <Table
              columns={columns}
              rows={[]}
              empty={
                <div>
                  <IconShoppingBag size={36} />
                  <p>当前筛选条件下没有匹配的商品</p>
                  <p className="muted">商户已有商品，可调整搜索、状态或分类条件。</p>
                  <button className="btn btn-outline btn-sm" type="button" onClick={clearFilters}>
                    清空筛选
                  </button>
                </div>
              }
            />
          ) : (
            <Table columns={columns} rows={filtered} />
          )}
        </div>
      </div>

      <Toast msg={toast} />
    </MerchantShell>
  );
}
