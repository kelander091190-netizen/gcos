'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  me,
  logout,
  isOk,
  overview,
  listProducts,
  type Identity,
  type MerchantOverview,
  type ProductView,
} from '../../lib/auth-api';
import { listMerchantOrders, formatMoney, type MerchantOrderView } from '../../lib/order-api';
import { MerchantShell } from '../../components/merchant-shell';
import {
  StatCard,
  Card,
  Badge,
  Table,
  Empty,
  StatusBadge,
  type Column,
} from '../../components/merchant-ui';
import { AsyncBoundary } from '../../components/async-state';
import {
  IconStore,
  IconPackage,
  IconShoppingBag,
  IconCheck,
  IconPlus,
  IconLock,
  IconChevronRight,
  IconLogo,
} from '../../components/icons';

/**
 * Build a 7-day revenue series from the merchant's REAL paid orders.
 * UTC day keys match the server's `created_at.slice(0,10)` aggregate so an
 * order near midnight is never assigned to the wrong day. This is a SAMPLE of
 * recent orders, not a complete historical aggregate — the UI labels it as such.
 */
/**
 * Money is NEVER summed across currencies: different `pricing_currency`
 * values are different units (minor units of their own currency). Each bar/
 * row is keyed by an explicit currency so no mixed-currency figure can be
 * presented as a total. Days with no paid order in a given currency show a
 * neutral dash, never a fabricated "0 USD".
 */
function paidCurrencies(orders: MerchantOrderView[]): string[] {
  return [
    ...new Set(
      orders.filter((o) => o.status === 'paid').map((o) => o.pricing_currency || 'UNKNOWN'),
    ),
  ].sort();
}

function revenueSeries(
  orders: MerchantOrderView[],
): { label: string; currency: string; value: number; display: string }[] {
  const days: { label: string; currency: string; value: number; display: string }[] = [];
  const paid = orders.filter((o) => o.status === 'paid');
  const currencies = paidCurrencies(orders);
  const todayUtc = new Date();
  const utcToday = Date.UTC(
    todayUtc.getUTCFullYear(),
    todayUtc.getUTCMonth(),
    todayUtc.getUTCDate(),
  );
  for (let i = 6; i >= 0; i -= 1) {
    const key = new Date(utcToday - i * 86400000).toISOString().slice(0, 10);
    const label = `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;
    const dayOrders = paid.filter((o) => o.created_at.slice(0, 10) === key);
    for (const currency of currencies) {
      const inCurrency = dayOrders.filter((o) => (o.pricing_currency || 'UNKNOWN') === currency);
      const minor = inCurrency.reduce((s, o) => s + o.amount_minor, 0);
      days.push({
        label: currencies.length > 1 ? `${label} ${currency}` : label,
        currency,
        value: minor,
        display: inCurrency.length ? formatMoney(minor, currency) : '—',
      });
    }
  }
  return days;
}

/** Top products by REAL paid-order revenue, grouped by (product, currency). */
function topProducts(
  orders: MerchantOrderView[],
): { name: string; minor: number; currency: string; sold: number }[] {
  const map = new Map<string, { name: string; minor: number; currency: string; sold: number }>();
  orders
    .filter((o) => o.status === 'paid')
    .forEach((o) => {
      const currency = o.pricing_currency || 'UNKNOWN';
      const key = `${o.product_name}::${currency}`;
      const prev = map.get(key) ?? { name: o.product_name, minor: 0, currency, sold: 0 };
      prev.minor += o.amount_minor;
      prev.sold += 1;
      map.set(key, prev);
    });
  return [...map.values()].sort((a, b) => b.sold - a.sold).slice(0, 5);
}

export default function DashboardPage() {
  const router = useRouter();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [data, setData] = useState<MerchantOverview | null>(null);
  const [products, setProducts] = useState<ProductView[]>([]);
  const [orders, setOrders] = useState<MerchantOrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const who = await me();
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard');
        return;
      }
      setIdentity(who.data);
      const [ov, pr, od] = await Promise.all([overview(), listProducts(), listMerchantOrders()]);
      if (!isOk(ov)) {
        setError({ message: ov.error.message, code: ov.error.code });
        return;
      }
      if (!isOk(pr)) {
        setError({ message: pr.error.message, code: pr.error.code });
        return;
      }
      if (!isOk(od)) {
        setError({ message: od.error.message, code: od.error.code });
        return;
      }
      setData(ov.data);
      setProducts(pr.data);
      setOrders(od.data);
    } catch (e) {
      setError({ message: e instanceof Error ? e.message : '无法连接服务' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [router]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  const activeProducts = products.filter((p) => p.status === 'active').length;
  const paidOrders = orders.filter((o) => o.status === 'paid').length;
  const pendingDelivery = orders.filter((o) => o.status === 'paid' && !o.has_entitlement).length;
  const series = revenueSeries(orders);
  const ranking = topProducts(orders);
  const hasRevenue = paidOrders > 0;

  const rankColumns: Column<{ name: string; minor: number; currency: string; sold: number }>[] = [
    { title: '商品', key: 'name', render: (r) => <span className="ui-cell-main">{r.name}</span> },
    { title: '已售订单', key: 'sold' },
    {
      title: '币种',
      render: (r) => <span className="ui-cell-sub">{r.currency}</span>,
    },
    {
      title: '累计金额',
      render: (r) => <span className="ui-cell-strong">{formatMoney(r.minor, r.currency)}</span>,
    },
    {
      title: '当前状态',
      render: (r) => {
        const product = products.find((p) => p.name === r.name);
        return product ? (
          <StatusBadge s={product.status} human />
        ) : (
          <span className="ui-cell-sub">商品已移除</span>
        );
      },
    },
  ];

  return (
    <MerchantShell email={identity?.email ?? ''} role={identity?.role} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">经营仪表板</h1>
          <p className="ui-subtitle">
            {data?.merchant_name || identity?.tenant_name || '—'} · 一眼看清经营状况，核心数据直达
          </p>
        </div>
        <div className="ui-head-actions">
          {error ? (
            <Badge tone="red" dot>
              数据加载失败
            </Badge>
          ) : loading ? (
            <Badge tone="gray">检查中…</Badge>
          ) : (
            <Badge tone="mint" dot>
              已连接
            </Badge>
          )}
          <Badge tone="brand">{identity?.role || 'MERCHANT'}</Badge>
        </div>
      </div>

      <AsyncBoundary
        loading={loading}
        error={error?.message ?? null}
        errorCode={error?.code}
        onRetry={() => void load()}
      >
        <>
          <div className="ui-stat-grid">
            <StatCard
              label="在售商品"
              value={activeProducts}
              sub={`共 ${products.length} 件商品`}
              icon={<IconPackage size={20} />}
              tone="brand"
            />
            <StatCard
              label="订单总数"
              value={orders.length}
              sub="本租户全部订单"
              icon={<IconShoppingBag size={20} />}
              tone="blue"
            />
            <StatCard
              label="已支付订单"
              value={paidOrders}
              sub="模拟支付环境，非真实收款"
              icon={<IconCheck size={20} />}
              tone="mint"
            />
            <StatCard
              label="待交付订单"
              value={pendingDelivery}
              sub="已支付但尚未生成交付权益"
              icon={<IconStore size={20} />}
              tone="amber"
            />
          </div>

          <div className="alert alert-amber" style={{ marginBottom: 20 }}>
            当前交易均为 <strong>模拟支付（Mock Payment）</strong>
            ，不代表真实收入。所有指标来自本租户的真实订单与商品数据。
          </div>

          <Card title="快捷操作">
            <div className="ui-quick-grid">
              <Link href="/dashboard/products/new" className="ui-quick">
                <span
                  className="ui-stat-icon tone-brand"
                  style={{
                    width: 40,
                    height: 40,
                    background: 'var(--brand-50)',
                    color: 'var(--brand)',
                  }}
                >
                  <IconPlus size={18} />
                </span>
                <span className="ui-quick-label">新增商品</span>
                <IconChevronRight size={15} className="ui-quick-arrow" />
              </Link>
              <Link href="/dashboard/orders" className="ui-quick">
                <span
                  className="ui-stat-icon"
                  style={{
                    width: 40,
                    height: 40,
                    background: 'var(--brand-50)',
                    color: 'var(--blue)',
                  }}
                >
                  <IconShoppingBag size={18} />
                </span>
                <span className="ui-quick-label">查看订单</span>
                <IconChevronRight size={15} className="ui-quick-arrow" />
              </Link>
              <Link href="/dashboard/store" className="ui-quick">
                <span
                  className="ui-stat-icon"
                  style={{
                    width: 40,
                    height: 40,
                    background: 'var(--ok-bg)',
                    color: 'var(--ok-fg)',
                  }}
                >
                  <IconStore size={18} />
                </span>
                <span className="ui-quick-label">店铺设置</span>
                <IconChevronRight size={15} className="ui-quick-arrow" />
              </Link>
              <Link href="/dashboard/website" className="ui-quick">
                <span
                  className="ui-stat-icon"
                  style={{
                    width: 40,
                    height: 40,
                    background: 'var(--warn-bg)',
                    color: 'var(--warn-fg)',
                  }}
                >
                  <IconLogo size={18} />
                </span>
                <span className="ui-quick-label">店铺装修</span>
                <IconChevronRight size={15} className="ui-quick-arrow" />
              </Link>
            </div>
          </Card>

          <div className="ui-two-col">
            <Card
              title="近 7 日营收样本"
              extra={<span className="subtle">基于最近已支付订单样本，非完整历史汇总</span>}
            >
              {hasRevenue ? (
                <div className="bar-chart-wrap">
                  {/* Recharts-free CSS bar chart, data derived from real orders */}
                  <div className="ui-bar-chart">
                    {(() => {
                      const max = Math.max(1, ...series.map((d) => d.value));
                      return series.map((d, i) => (
                        <div className="ui-bar-col" key={i} title={`${d.label}：${d.display}`}>
                          <div className="ui-bar-value">{d.value > 0 ? d.display : '0'}</div>
                          <div
                            className="ui-bar"
                            style={{ height: `${Math.max(2, Math.round((d.value / max) * 100))}%` }}
                          />
                          <div className="ui-bar-label">{d.label}</div>
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              ) : (
                <Empty text="暂无已支付订单，待产生真实交易后展示营收趋势" />
              )}
            </Card>

            <Card title="通知与待办">
              <div className="ui-todo-wrap">
                <Link href="/dashboard/orders" className="ui-todo">
                  <span
                    className="ui-todo-ico"
                    style={{ background: 'var(--brand-50)', color: 'var(--blue)' }}
                  >
                    <IconShoppingBag size={17} />
                  </span>
                  <span style={{ flex: 1 }}>
                    <span className="ui-todo-t" style={{ display: 'block' }}>
                      {pendingDelivery} 笔订单待交付
                    </span>
                    <span className="ui-todo-d">已支付但尚未生成交付权益</span>
                  </span>
                </Link>
                <Link href="/dashboard/products" className="ui-todo">
                  <span
                    className="ui-todo-ico"
                    style={{ background: 'var(--ok-bg)', color: 'var(--ok-fg)' }}
                  >
                    <IconPackage size={17} />
                  </span>
                  <span style={{ flex: 1 }}>
                    <span className="ui-todo-t" style={{ display: 'block' }}>
                      {products.length} 件商品在库
                    </span>
                    <span className="ui-todo-d">其中 {activeProducts} 件在售</span>
                  </span>
                </Link>
                <div
                  className="ui-todo"
                  title="资金状态受平台审批约束，尚未开放"
                  aria-disabled="true"
                  style={{ opacity: 0.55, cursor: 'not-allowed' }}
                >
                  <span
                    className="ui-todo-ico"
                    style={{ background: 'var(--warn-bg)', color: 'var(--warn-fg)' }}
                  >
                    <IconLock size={17} />
                  </span>
                  <span style={{ flex: 1 }}>
                    <span className="ui-todo-t" style={{ display: 'block' }}>
                      资金与结算
                    </span>
                    <span className="ui-todo-d">Provider 来源状态待正式支持后开放</span>
                  </span>
                </div>
              </div>
            </Card>
          </div>

          <Card
            title="商品销售排行"
            extra={
              <Link href="/dashboard/products" className="btn btn-sm btn-ghost">
                管理商品 →
              </Link>
            }
            flush
          >
            <Table
              columns={rankColumns}
              rows={ranking}
              empty="暂无已支付订单，待产生真实销售后展示排行"
            />
          </Card>

          <p className="subtle">
            入驻审核、制裁筛查、可提现余额与退款率等维度依赖尚未开放的正式
            API，当前不展示，避免呈现未经核实的数据。
          </p>
        </>
      </AsyncBoundary>
    </MerchantShell>
  );
}
