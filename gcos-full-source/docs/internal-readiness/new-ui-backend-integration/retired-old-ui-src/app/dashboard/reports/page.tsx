'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { isOk, logout, me } from '../../../lib/auth-api';
import { MerchantShell } from '../../../components/merchant-shell';
import { Badge, Card, StatCard } from '../../../components/merchant-ui';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import {
  REPORTING_MOCK_WARNING,
  defaultUtcRange,
  reportingResult,
  type MerchantReportOverview,
  type ReportPeriod,
} from '../../../lib/reporting-api';

// Mirror the currency vocabulary the merchant can actually configure on a
// product (product-form.tsx). An empty entry means "all currencies".
const CURRENCIES = ['', 'TWD', 'USD', 'CNY', 'HKD', 'JPY', 'EUR', 'SGD', 'GBP'] as const;

function fmtMoney(value: string | null): string {
  return value ?? '无数据';
}

export default function MerchantReportsPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [range, setRange] = useState<ReportPeriod>({ from: '', to: '' });
  const [currency, setCurrency] = useState('');
  const [data, setData] = useState<MerchantReportOverview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    setRange(defaultUtcRange());
  }, []);

  const load = useCallback(async () => {
    if (!range.from || !range.to) return;
    setLoading(true);
    setError('');
    const result = await reportingResult.merchantOverview({
      from: range.from,
      to: range.to,
      ...(currency ? { currency: currency as 'CNY' | 'USD' | 'EUR' } : {}),
    });
    if (result.ok) {
      setData(result.data);
    } else {
      setData(null);
      setError(`${result.error.code}: ${result.error.message}`);
    }
    setLoading(false);
  }, [range, currency]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/reports');
        return;
      }
      setEmail(who.data.email);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    void load();
  }, [load, reload]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  const moneyRows = data?.metrics.orders.paidAmountByCurrency ?? [];
  const refundRows = data?.metrics.refunds.amountByCurrency ?? [];
  const series = data?.series ?? [];
  const sales = data?.metrics.productSales ?? [];

  return (
    <MerchantShell email={email} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">经营报表（只读）</h1>
          <p className="ui-subtitle">UTC 半开区间 · 按币种分组 · 服务端模拟事实</p>
        </div>
        <Badge tone="amber" dot>
          {data?.factMode ?? 'SIMULATED_MOCK_ONLY'}
        </Badge>
      </div>

      <div className="alert alert-amber">{REPORTING_MOCK_WARNING}</div>

      <Card title="查询条件">
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
          <label>
            <span className="ui-stat-label">from（UTC ISO Z，含）</span>
            <input
              className="input"
              value={range.from}
              onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
              placeholder="2026-12-01T00:00:00Z"
            />
          </label>
          <label>
            <span className="ui-stat-label">to（UTC ISO Z，不含）</span>
            <input
              className="input"
              value={range.to}
              onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
              placeholder="2026-12-08T00:00:00Z"
            />
          </label>
          <label>
            <span className="ui-stat-label">币种</span>
            <select
              className="input"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {CURRENCIES.map((c) => (
                <option key={c || 'ALL'} value={c}>
                  {c || '全部（按币种分组）'}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => setReload((n) => n + 1)}
          >
            刷新
          </button>
        </div>
        {data ? (
          <p className="subtle">
            timezone: {data.timezone} · period: {data.period.from} → {data.period.to} · paymentMode:{' '}
            {data.paymentMode}
          </p>
        ) : null}
      </Card>

      <div style={{ height: 20 }} />

      {loading ? <AsyncLoading label="报表加载中…" /> : null}
      {error ? <AsyncError message={error} onRetry={() => setReload((n) => n + 1)} /> : null}
      {!loading && !error && !data ? (
        <AsyncEmpty message="无数据" hint="接口未返回可确认的报表事实" />
      ) : null}

      {data ? (
        <>
          <div className="ui-stat-grid">
            <StatCard
              label="商品总数"
              value={data.metrics.products.total}
              sub={`active ${data.metrics.products.active}`}
            />
            <StatCard
              label="成交订单数"
              value={data.metrics.orders.paidOrderCount}
              sub="UTC · status=paid"
              tone="mint"
            />
            <StatCard
              label="数字交付数"
              value={data.metrics.fulfillment.digitalDeliveries}
              sub="active entitlement"
            />
            <StatCard
              label="退款成功数"
              value={data.metrics.refunds.succeededCount}
              sub="is_mock_refund"
              tone="amber"
            />
            <StatCard
              label="账务观察数"
              value={data.metrics.financialObservation.observationCount}
              sub="observation only"
              tone="blue"
            />
            <StatCard
              label="结算状态"
              value={
                data.metrics.settlementStatus.availability === 'AVAILABLE' ? '可观察' : '未开放'
              }
              sub={
                data.metrics.settlementStatus.reason || data.metrics.settlementStatus.availability
              }
              tone={data.metrics.settlementStatus.availability === 'AVAILABLE' ? 'mint' : 'gray'}
            />
          </div>

          <div style={{ height: 20 }} />

          <Card title="成交金额（minor，按币种分组）">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>币种</th>
                    <th>金额（minor）</th>
                    <th>订单数</th>
                  </tr>
                </thead>
                <tbody>
                  {moneyRows.map((row) => (
                    <tr key={row.currency}>
                      <td>
                        <code>{row.currency}</code>
                      </td>
                      <td>{fmtMoney(row.amountMinor)}</td>
                      <td>{row.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {moneyRows.length === 0 ? (
                <AsyncEmpty message="无数据" hint="区间内没有可确认的成交事实" />
              ) : null}
            </div>
          </Card>

          <div style={{ height: 20 }} />

          <Card title="退款金额（minor，按币种分组）">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>币种</th>
                    <th>SUCCEEDED 金额（minor）</th>
                    <th>退款数</th>
                  </tr>
                </thead>
                <tbody>
                  {refundRows.map((row) => (
                    <tr key={row.currency}>
                      <td>
                        <code>{row.currency}</code>
                      </td>
                      <td>{fmtMoney(row.amountMinor)}</td>
                      <td>{row.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {refundRows.length === 0 ? <AsyncEmpty message="无数据" /> : null}
            </div>
          </Card>

          <div style={{ height: 20 }} />

          <Card title="UTC 日趋势（按币种分组）">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>UTC 日</th>
                    <th>币种</th>
                    <th>订单数</th>
                    <th>成交金额（minor）</th>
                    <th>退款数</th>
                    <th>退款金额（minor）</th>
                  </tr>
                </thead>
                <tbody>
                  {series.map((point) => (
                    <tr key={`${point.utcDay}:${point.currency}`}>
                      <td>
                        <code>{point.utcDay}</code>
                      </td>
                      <td>{point.currency}</td>
                      <td>{point.orderCount}</td>
                      <td>{fmtMoney(point.paidAmountMinor)}</td>
                      <td>{point.refundCount}</td>
                      <td>{fmtMoney(point.refundAmountMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {series.length === 0 ? <AsyncEmpty message="无数据" /> : null}
            </div>
          </Card>

          <div style={{ height: 20 }} />

          <Card title="商品销售表现">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>商品</th>
                    <th>币种</th>
                    <th>订单数</th>
                    <th>金额（minor）</th>
                  </tr>
                </thead>
                <tbody>
                  {sales.map((row) => (
                    <tr key={`${row.productId}:${row.currency}`}>
                      <td>{row.productName}</td>
                      <td>{row.currency}</td>
                      <td>{row.orderCount}</td>
                      <td>{fmtMoney(row.amountMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {sales.length === 0 ? <AsyncEmpty message="无数据" /> : null}
            </div>
          </Card>

          <div style={{ height: 20 }} />

          <Card title="来源标识">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>来源</th>
                    <th>关系 / 函数</th>
                    <th>角色</th>
                    <th>可用性</th>
                    <th>factMode</th>
                    <th>说明</th>
                  </tr>
                </thead>
                <tbody>
                  {data.sources.map((source) => (
                    <tr key={source.id}>
                      <td>
                        <code>{source.id}</code>
                      </td>
                      <td>
                        <code>{source.relation}</code>
                      </td>
                      <td>{source.role}</td>
                      <td>{source.availability}</td>
                      <td>{source.factMode}</td>
                      <td>{source.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="subtle">dedupe: {data.dedupe.rule}</p>
          </Card>
        </>
      ) : null}
    </MerchantShell>
  );
}
