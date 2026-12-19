'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { me, logout, isOk, type Identity } from '../../../lib/auth-api';
import {
  listMerchantOrders,
  listMerchantOrdersPage,
  formatMoney,
  type MerchantOrderView,
} from '../../../lib/order-api';
import {
  parseDateRange,
  orderToCsvRow,
  ORDER_CSV_COLUMNS,
  PAYMENT_STATUS_OPTIONS,
  normalizePage,
  normalizePageSize,
  pageWindow,
  type DateRangeOpts,
} from '../../../lib/order-filters';
import { exportCSV } from '../../../lib/export-csv';
import { MerchantShell } from '../../../components/merchant-shell';
import { StatusBadge, Table, Toast, type Column } from '../../../components/merchant-ui';
import { IconShoppingBag } from '../../../components/icons';
import { AsyncError, AsyncLoading } from '../../../components/async-state';
import { describeMerchantDelivery } from '../../../lib/order-display';

interface AppliedRange extends DateRangeOpts {
  fromDate: string;
  toDate: string;
}
const EMPTY_RANGE: AppliedRange = { from: '', to: '', fromDate: '', toDate: '' };
const PAGE_SIZE = 20;

export default function OrdersPage() {
  const router = useRouter();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [orders, setOrders] = useState<MerchantOrderView[]>([]);
  const [orderNo, setOrderNo] = useState('');
  const [status, setStatus] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  // Draft date inputs: only "应用筛选" promotes them into AppliedRange.
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [appliedRange, setAppliedRange] = useState<AppliedRange>(EMPTY_RANGE);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [reload, setReload] = useState(0);

  // Restore filters + paging from the URL on mount. Every value that affects
  // the query is rebuilt here so a refresh can never show state that is not
  // actually being queried.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const o = p.get('orderNo') ?? '';
    const s = p.get('status') ?? '';
    const ps = p.get('paymentStatus') ?? '';
    const fd = p.get('fromDate') ?? '';
    const td = p.get('toDate') ?? '';
    setOrderNo(o);
    setStatus(s);
    setPaymentStatus(PAYMENT_STATUS_OPTIONS.some((x) => x.value === ps) ? ps : '');
    setStartDate(fd);
    setEndDate(td);
    const { opts } = parseDateRange(fd, td);
    setAppliedRange({ from: opts.from ?? '', to: opts.to ?? '', fromDate: fd, toDate: td });
    setPage(normalizePage(Number(p.get('page') ?? '1')));
    setInitialized(true);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/orders');
        return;
      }
      setIdentity(who.data);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  // All filters are sent together, plus the 1-based page. Date filters are
  // additive to orderNo/status/paymentStatus (never replacing them).
  useEffect(() => {
    if (!initialized) return;
    let active = true;
    setLoading(true);
    setError(null);
    (async () => {
      const r = await listMerchantOrdersPage({
        orderNo: orderNo || undefined,
        status: status || undefined,
        paymentStatus: paymentStatus || undefined,
        from: appliedRange.from || undefined,
        to: appliedRange.to || undefined,
        page,
        pageSize: normalizePageSize(PAGE_SIZE),
      });
      if (!active) return;
      setLoading(false);
      if (!isOk(r)) {
        setOrders([]);
        setTotal(0);
        setTotalPages(0);
        setError(r.error.message);
        setToast({ ok: false, text: r.error.message });
        return;
      }
      setOrders(r.data.items);
      setTotal(r.data.total);
      setTotalPages(r.data.totalPages);
      // If a filter change left us past the last page, step back once.
      if (r.data.totalPages > 0 && page > r.data.totalPages) {
        setPage(r.data.totalPages);
      }
    })();
    return () => {
      active = false;
    };
  }, [orderNo, status, paymentStatus, appliedRange, page, reload, initialized]);

  // Keep the URL in sync with what is displayed (refresh-safe, shareable).
  useEffect(() => {
    if (!initialized) return;
    const q = new URLSearchParams();
    if (orderNo) q.set('orderNo', orderNo);
    if (status) q.set('status', status);
    if (paymentStatus) q.set('paymentStatus', paymentStatus);
    if (appliedRange.fromDate) q.set('fromDate', appliedRange.fromDate);
    if (appliedRange.toDate) q.set('toDate', appliedRange.toDate);
    if (page > 1) q.set('page', String(page));
    const qs = q.toString();
    window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''));
  }, [orderNo, status, paymentStatus, appliedRange, page, initialized]);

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

  function applyDateFilter() {
    const { opts, error } = parseDateRange(startDate, endDate);
    if (error) {
      setToast({ ok: false, text: error });
      return;
    }
    setAppliedRange({
      from: opts.from ?? '',
      to: opts.to ?? '',
      fromDate: startDate.trim(),
      toDate: endDate.trim(),
    });
    setPage(1);
  }

  function clearDateFilter() {
    setStartDate('');
    setEndDate('');
    setAppliedRange(EMPTY_RANGE);
    setPage(1);
  }

  // Any filter change resets to page 1 so the user never lands on an empty page.
  function resetPage() {
    setPage(1);
  }

  async function exportOrdersCsv() {
    if (!total) {
      setToast({ ok: false, text: '当前筛选条件下没有可导出的订单。' });
      return;
    }
    setExporting(true);
    try {
      // Re-query with the EXACT conditions that produced the visible list, but
      // NON-paginated: the export covers the full matched set for this tenant.
      const r = await listMerchantOrders({
        orderNo: orderNo || undefined,
        status: status || undefined,
        paymentStatus: paymentStatus || undefined,
        from: appliedRange.from || undefined,
        to: appliedRange.to || undefined,
      });
      if (!isOk(r)) {
        setToast({ ok: false, text: r.error.message });
        return;
      }
      if (!r.data.length) {
        setToast({ ok: false, text: '当前筛选条件下没有可导出的订单。' });
        return;
      }
      exportCSV('商户订单', r.data.map(orderToCsvRow), ORDER_CSV_COLUMNS);
      setToast({ ok: true, text: `已导出 ${r.data.length} 条订单（当前筛选条件 · 本租户数据）。` });
    } finally {
      setExporting(false);
    }
  }

  const columns: Column<MerchantOrderView>[] = [
    {
      title: '订单号',
      key: 'order_no',
      render: (o) => (
        <div>
          <div className="ui-cell-main">
            <code>{o.order_no}</code>
          </div>
          <div className="ui-cell-sub">{o.buyer_email}</div>
        </div>
      ),
    },
    { title: '商品快照', key: 'product_name' },
    {
      title: '金额',
      render: (o) => (
        <span className="ui-cell-strong">{formatMoney(o.amount_minor, o.pricing_currency)}</span>
      ),
    },
    { title: '支付状态', render: (o) => <StatusBadge s={o.payment_status ?? o.status} human /> },
    { title: '订单状态', render: (o) => <StatusBadge s={o.status} human /> },
    {
      title: '履约状态（展示派生）',
      render: (o) => <span className="badge">{describeMerchantDelivery(o).label}</span>,
    },
    {
      title: '创建时间',
      render: (o) => <span className="ui-cell-sub">{new Date(o.created_at).toLocaleString()}</span>,
    },
    {
      title: '操作',
      render: (o) => (
        <Link
          href={`/dashboard/orders/${encodeURIComponent(o.order_no)}`}
          className="btn btn-outline btn-sm"
        >
          详情
        </Link>
      ),
    },
  ];

  const rangeLabel =
    appliedRange.fromDate || appliedRange.toDate
      ? `当前时间范围：${appliedRange.fromDate || '不限'} 至 ${appliedRange.toDate || '不限'}（浏览器本地日期，含当日完整自然日）`
      : '未设置时间范围 · 所选日期按浏览器本地时区解释';

  const windowPages = pageWindow(page, totalPages);

  return (
    <MerchantShell email={identity?.email ?? ''} role={identity?.role} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">订单列表</h1>
          <p className="ui-subtitle">
            按订单号 / 订单状态 / 支付状态 / 时间范围筛选 · 分页 · 详情 · CSV 导出 · 仅本租户数据
          </p>
        </div>
        <div className="ui-head-actions">
          <button
            className="btn btn-outline"
            type="button"
            disabled={!total || exporting || loading}
            onClick={() => void exportOrdersCsv()}
            aria-label="导出订单 CSV"
          >
            {exporting ? '导出中…' : '导出 CSV'}
          </button>
        </div>
      </div>

      <div className="ui-card">
        <div className="ui-card-head">
          <h2>全部订单（{total}）</h2>
          <div className="ui-head-actions">
            <input
              value={orderNo}
              onChange={(e) => {
                setOrderNo(e.target.value);
                resetPage();
              }}
              placeholder="搜索订单号"
              aria-label="搜索订单号"
              style={{ maxWidth: 220 }}
            />
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                resetPage();
              }}
              className="ui-select"
              aria-label="按订单状态筛选"
            >
              <option value="">全部订单状态</option>
              <option value="pending_payment">待支付</option>
              <option value="paid">已支付</option>
              <option value="payment_failed">支付失败</option>
              <option value="cancelled">已取消</option>
            </select>
            <select
              value={paymentStatus}
              onChange={(e) => {
                setPaymentStatus(e.target.value);
                resetPage();
              }}
              className="ui-select"
              aria-label="按支付状态筛选"
            >
              {PAYMENT_STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <button className="btn btn-outline btn-sm" onClick={() => setReload((v) => v + 1)}>
              刷新
            </button>
          </div>
        </div>

        <div className="ui-order-filters">
          <label className="ui-filter-field">
            <span>开始日期</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-label="开始日期"
            />
          </label>
          <label className="ui-filter-field">
            <span>结束日期</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="结束日期"
            />
          </label>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={applyDateFilter}
            aria-label="应用日期筛选"
          >
            应用筛选
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={clearDateFilter}
            aria-label="清除日期筛选"
          >
            清除日期
          </button>
          <span className="ui-filter-hint">{rangeLabel}</span>
        </div>

        <div className="ui-card-body flush">
          {loading ? (
            <AsyncLoading label="订单加载中…" />
          ) : error ? (
            <AsyncError
              message={`订单加载失败：${error}`}
              onRetry={() => setReload((v) => v + 1)}
              secondary={<IconShoppingBag size={30} />}
            />
          ) : (
            <Table
              columns={columns}
              rows={orders}
              empty={
                <div>
                  <IconShoppingBag size={36} />
                  <p>暂无订单</p>
                  <p className="ui-cell-sub">请调整筛选条件后重试</p>
                </div>
              }
            />
          )}
        </div>

        {!loading && !error && totalPages > 0 && (
          <nav className="ui-pager" aria-label="订单分页">
            <button
              className="btn btn-outline btn-sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </button>
            {windowPages.map((p, i) =>
              p === null ? (
                <span key={`gap-${i}`} className="ui-pager-gap">
                  …
                </span>
              ) : (
                <button
                  key={p}
                  className={`ui-pager-page ${p === page ? 'active' : ''}`}
                  aria-current={p === page ? 'page' : undefined}
                  onClick={() => setPage(p)}
                >
                  {p}
                </button>
              ),
            )}
            <button
              className="btn btn-outline btn-sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              下一页
            </button>
            <span className="ui-pager-info">
              第 {page} / {totalPages} 页 · 共 {total} 条
            </span>
          </nav>
        )}
      </div>

      <p className="subtle">
        支付状态由订单状态派生展示，不表示独立支付流水；“模拟支付”为测试支付方式，非真实资金交易。商户无法修改支付状态或创建交付权益；相关操作受服务端状态机与租户隔离约束。
      </p>
      <Toast msg={toast} />
    </MerchantShell>
  );
}
