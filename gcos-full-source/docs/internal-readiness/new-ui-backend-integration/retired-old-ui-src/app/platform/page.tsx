'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AsyncError } from '../../components/async-state';
import { platformApi, formatMoney, fmtDate, type PlatformDashboard } from '../../lib/platform-api';
import { Card, Badge, StatusBadge, BarChart, StatCard } from '../../components/merchant-ui';
import {
  IconStore,
  IconPackage,
  IconShoppingBag,
  IconUsers,
  IconCheck,
  IconChevronRight,
} from '../../components/icons';

/**
 * SAMPLE trend from `recent_orders` (a bounded result set), NOT a complete
 * historical aggregate. UTC day keys match server `created_at` to avoid drift.
 */
function orderTrend(data: PlatformDashboard | null) {
  const orders = data?.recent_orders ?? [];
  const days: { label: string; value: number; display: string }[] = [];
  const now = new Date();
  const utcToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let i = 6; i >= 0; i -= 1) {
    const key = new Date(utcToday - i * 86400000).toISOString().slice(0, 10);
    const count = orders.filter((o) => o.created_at.slice(0, 10) === key).length;
    days.push({
      label: `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`,
      value: count,
      display: `${count}`,
    });
  }
  return days;
}

export default function PlatformDashboardPage() {
  const [data, setData] = useState<PlatformDashboard | null>(null);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await platformApi.dashboard();
      if (r.ok) setData(r.data);
      else setError({ message: r.error.message, code: r.error.code });
    } catch (e) {
      setError({ message: e instanceof Error ? e.message : '无法连接服务' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading)
    return (
      <div className="ui-page">
        <p className="loading">
          <span className="spinner" /> 正在加载运营数据…
        </p>
      </div>
    );
  if (error || !data)
    return (
      <div className="ui-page">
        <AsyncError
          message={error?.message ?? '运营数据不可用'}
          code={error?.code}
          onRetry={() => void load()}
        />
      </div>
    );

  const metrics = [
    { label: '商户总数', value: data.merchant_total, icon: IconStore, tone: 'brand' },
    { label: '正常商户', value: data.merchant_active, icon: IconCheck, tone: 'mint' },
    { label: '暂停商户', value: data.merchant_suspended, icon: IconUsers, tone: 'amber' },
    { label: '店铺总数', value: data.store_total, icon: IconStore, tone: 'blue' },
    { label: '已发布商品', value: data.product_published, icon: IconPackage, tone: 'brand' },
    { label: '订单总数', value: data.order_total, icon: IconShoppingBag, tone: 'blue' },
    { label: 'Mock 支付成功', value: data.order_mock_paid, icon: IconCheck, tone: 'mint' },
  ];

  // These are NAVIGATION ENTRIES with a scope count, NOT "pending work" totals.
  // No backend "pending review/dispute" endpoint exists yet, so the count is
  // explicitly labelled by its real meaning to avoid presenting stock metrics
  // as a to-do backlog.
  const todos = [
    {
      label: '商户管理',
      count: data.merchant_suspended,
      desc: `暂停商户存量（共 ${data.merchant_total} 家，入驻复核需后端待办接口）`,
      href: '/platform/merchants',
      tone: 'amber',
    },
    {
      label: '商品治理',
      count: data.product_published,
      desc: '已发布商品存量 · 合规巡检入口',
      href: '/platform/products',
      tone: 'brand',
    },
    {
      label: '订单与争议',
      count: data.order_total,
      desc: '订单总量 · 交易事实与纠纷入口',
      href: '/platform/orders',
      tone: 'blue',
    },
    {
      label: '财务观察',
      count: data.order_mock_paid,
      desc: 'Mock 支付成功样本 · 非真实资金',
      href: '/platform/reconciliation',
      tone: 'mint',
    },
  ];

  return (
    <div className="ui-page">
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">运营数据仪表板</h1>
          <p className="ui-subtitle">经营与合规风控全景 · 所有数据来自隔离环境真实接口</p>
        </div>
        <div className="ui-head-actions">
          <Badge tone="amber" dot>
            隔离环境 · Mock 支付
          </Badge>
          <Badge tone="brand">PLATFORM ADMIN</Badge>
        </div>
      </div>

      <div className="alert alert-amber">
        当前所有交易均为 <strong>模拟支付（Mock Payment）</strong>，不代表真实平台收入。
        {data.payment_notice}
      </div>

      <div className="ui-stat-grid">
        {metrics.map(({ label, value, icon: Icon, tone }) => (
          <StatCard
            key={label}
            label={label}
            value={value}
            icon={<Icon size={18} />}
            tone={tone as 'brand' | 'blue' | 'mint' | 'amber'}
          />
        ))}
      </div>

      <div className="dash-grid-3">
        <Card
          title="最近订单样本（近 7 日）"
          extra={<span className="subtle">仅来自最近订单样本，非完整历史趋势</span>}
        >
          <BarChart data={orderTrend(data)} />
        </Card>
        <Card
          title="运营工作区"
          extra={<span className="subtle">按工作域查看存量；真正的待办队列需后端待办接口支持</span>}
        >
          <div className="dash-todo">
            {todos.map((todo) => (
              <Link href={todo.href} key={todo.label}>
                <span className={`dash-todo-icon ${todo.tone}`}>
                  <IconChevronRight size={15} />
                </span>
                <span style={{ flex: 1 }}>
                  <strong>{todo.label}</strong>
                  <small>{todo.desc}</small>
                </span>
                <span className="dash-count">{todo.count}</span>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <div className="platform-two-col">
        <section className="card">
          <div className="card-head">
            <h2>最近注册商户</h2>
            <Link href="/platform/merchants" className="btn btn-sm btn-ghost">
              查看全部
            </Link>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>商户</th>
                  <th>状态</th>
                  <th>注册时间</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_merchants.map((m) => (
                  <tr key={m.id}>
                    <td>{m.name}</td>
                    <td>
                      <StatusBadge s={m.status} human />
                    </td>
                    <td>{fmtDate(m.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>最近订单</h2>
            <Link href="/platform/orders" className="btn btn-sm btn-ghost">
              查看全部
            </Link>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>订单号</th>
                  <th>商品</th>
                  <th>金额</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_orders.map((o) => (
                  <tr key={o.order_no}>
                    <td>
                      <code>{o.order_no}</code>
                    </td>
                    <td>{o.product_name_snapshot}</td>
                    <td>{formatMoney(o.amount_minor, o.pricing_currency)}</td>
                    <td>
                      <StatusBadge s={o.status} human />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
