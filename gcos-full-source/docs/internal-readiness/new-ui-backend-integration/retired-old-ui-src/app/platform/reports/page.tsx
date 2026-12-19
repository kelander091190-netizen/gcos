'use client';

import { useCallback, useEffect, useState } from 'react';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import {
  REPORTING_MOCK_WARNING,
  defaultUtcRange,
  reportingResult,
  type OpsGovernanceView,
  type PlatformReportOverview,
  type ReportPeriod,
} from '../../../lib/reporting-api';

const CURRENCIES = ['', 'CNY', 'USD', 'EUR'] as const;

function distribution(rows: Readonly<Record<string, number>>): string {
  const entries = Object.entries(rows);
  return entries.length ? entries.map(([k, v]) => `${k}:${v}`).join(' · ') : '无数据';
}

export default function PlatformReportsPage() {
  const [range, setRange] = useState<ReportPeriod>({ from: '', to: '' });
  const [currency, setCurrency] = useState('');
  const [data, setData] = useState<PlatformReportOverview | null>(null);
  const [governance, setGovernance] = useState<OpsGovernanceView | null>(null);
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
    try {
      const [overview, gov] = await Promise.all([
        reportingResult.platformOverview({
          from: range.from,
          to: range.to,
          ...(currency ? { currency: currency as 'CNY' | 'USD' | 'EUR' } : {}),
        }),
        reportingResult.governance(),
      ]);
      if (!overview.ok) {
        setError(`${overview.error.code}: ${overview.error.message}`);
        setData(null);
        setGovernance(null);
        return;
      }
      if (!gov.ok) {
        setError(`${gov.error.code}: ${gov.error.message}`);
        setData(null);
        setGovernance(null);
        return;
      }
      setData(overview.data);
      setGovernance(gov.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法连接服务');
      setData(null);
      setGovernance(null);
    } finally {
      setLoading(false);
    }
  }, [range, currency]);

  useEffect(() => {
    void load();
  }, [load, reload]);

  const moneyRows = data?.metrics.orders.amountByCurrency ?? [];
  const trends = data?.metrics.trends ?? [];

  return (
    <div>
      <div className="ui-page-head">
        <div>
          <h1>平台经营报表与治理（只读）</h1>
          <p className="muted">UTC 半开区间 · 按币种分组 · 现有 dashboard:read 权限 · 无外部投递</p>
        </div>
        <button
          className="btn btn-outline btn-sm"
          type="button"
          onClick={() => setReload((n) => n + 1)}
        >
          刷新
        </button>
      </div>

      <div className="alert alert-amber">{REPORTING_MOCK_WARNING}</div>

      <section className="card">
        <div className="card-head">
          <h2>查询条件</h2>
        </div>
        <div className="card-body">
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
          </div>
          {data ? (
            <p className="subtle">
              timezone: {data.timezone} · period: {data.period.from} → {data.period.to} · readModel:{' '}
              {data.readModelMode}
            </p>
          ) : null}
        </div>
      </section>

      <div style={{ height: 20 }} />

      {loading ? <AsyncLoading label="平台报表加载中…" /> : null}
      {error ? <AsyncError message={error} onRetry={() => setReload((n) => n + 1)} /> : null}
      {!loading && !error && !data ? (
        <AsyncEmpty message="无数据" hint="接口未返回可确认的平台报表事实" />
      ) : null}

      {data ? (
        <>
          <div className="metric-grid">
            <div className="metric-card">
              <div className="metric-label">商户总数</div>
              <div className="metric-value">{data.metrics.merchants.total}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">活跃商户</div>
              <div className="metric-value">{data.metrics.merchants.active}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">商品总量</div>
              <div className="metric-value">{data.metrics.products.total}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">订单总量</div>
              <div className="metric-value">{data.metrics.orders.total}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Mock 已支付订单</div>
              <div className="metric-value">{data.metrics.orders.mockPaid}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">风险事件（观察）</div>
              <div className="metric-value">{data.metrics.riskEvents.total}</div>
            </div>
          </div>

          <div style={{ height: 20 }} />

          <section className="card">
            <div className="card-head">
              <h2>状态分布与边界</h2>
            </div>
            <div className="card-body">
              <p>
                商户状态：<code>{distribution(data.metrics.merchants.statusDistribution)}</code>
              </p>
              <p>
                订单状态（区间内，“近期订单”上限 {data.boundedRead.platformOrders}）：
                <code>{distribution(data.metrics.orders.statusDistribution)}</code>
              </p>
              <p>
                争议：<code>{distribution(data.metrics.disputes)}</code>
              </p>
              <p>
                Outbox：<code>{distribution(data.metrics.outbox.byStatus)}</code> ·
                externalDelivery: <code>{data.metrics.outbox.externalDelivery}</code>
              </p>
              <p>
                退款：<strong>{data.metrics.refunds.availability}</strong> —{' '}
                {data.metrics.refunds.reason}
              </p>
              <p>
                Provider 状态：<strong>{data.metrics.providerStatus.availability}</strong> —{' '}
                {data.metrics.providerStatus.reason}
              </p>
              <p>
                任务状态：<strong>{data.metrics.tasks.availability}</strong> —{' '}
                {data.metrics.tasks.reason}
              </p>
            </div>
          </section>

          <div style={{ height: 20 }} />

          <section className="card">
            <div className="card-head">
              <h2>订单金额（minor，按币种分组）</h2>
            </div>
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
                      <td>{row.amountMinor ?? '无数据'}</td>
                      <td>{row.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {moneyRows.length === 0 ? <AsyncEmpty message="无数据" /> : null}
            </div>
          </section>

          <div style={{ height: 20 }} />

          <section className="card">
            <div className="card-head">
              <h2>UTC 业务趋势（按币种分组）</h2>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>UTC 日</th>
                    <th>币种</th>
                    <th>订单数</th>
                    <th>金额（minor）</th>
                    <th>退款数</th>
                  </tr>
                </thead>
                <tbody>
                  {trends.map((p) => (
                    <tr key={`${p.utcDay}:${p.currency}`}>
                      <td>
                        <code>{p.utcDay}</code>
                      </td>
                      <td>{p.currency}</td>
                      <td>{p.orderCount}</td>
                      <td>{p.orderAmountMinor ?? '无数据'}</td>
                      <td>{p.refundCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {trends.length === 0 ? (
                <AsyncEmpty message="无数据" hint="近期订单投影中无落在区间内的记录" />
              ) : null}
            </div>
          </section>

          <div style={{ height: 20 }} />

          <section className="card">
            <div className="card-head">
              <h2>来源标识</h2>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>来源</th>
                    <th>关系 / 函数</th>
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
                      <td>{source.availability}</td>
                      <td>{source.factMode}</td>
                      <td>{source.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="subtle">dedupe: {data.dedupe.rule}</p>
          </section>
        </>
      ) : null}

      <div style={{ height: 20 }} />

      <section className="card">
        <div className="card-head">
          <h2>Ops 治理视图（只读）</h2>
          <code className="subtle">/platform/ops/governance</code>
        </div>
        <div className="card-body">
          {!governance ? (
            <AsyncEmpty message="无数据" hint="未取得可确认的治理视图" />
          ) : (
            <>
              <p>
                persistenceMode: <code>{governance.persistenceMode}</code> · outboxMode:{' '}
                <code>{governance.outboxMode}</code> · readModelMode:{' '}
                <code>{governance.readModelMode}</code>
              </p>
              <p>
                externalDelivery: <code>{governance.externalDelivery}</code> · tasks:{' '}
                <strong>{governance.tasks.availability}</strong>
              </p>
              <p>
                Outbox：<code>{distribution(governance.outbox.byStatus)}</code>
              </p>
              <p>
                失败原因：
                {governance.outbox.lastErrorReasons.length
                  ? governance.outbox.lastErrorReasons
                      .map((r) => `${r.reason}:${r.count}`)
                      .join(' · ')
                  : '无数据'}
              </p>
              <p>
                争议：<code>{distribution(governance.disputes)}</code> · 工单：
                <code>{distribution(governance.tickets)}</code>
              </p>
              <ul>
                {governance.notes.map((note) => (
                  <li key={note} className="subtle">
                    {note}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
