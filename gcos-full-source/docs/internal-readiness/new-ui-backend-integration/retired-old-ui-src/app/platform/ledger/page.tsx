'use client';

import { WorkspaceIntro } from '../../../components/workspace-ui';

import { useEffect, useState } from 'react';
import {
  platformApi,
  type PlatformLedgerProjection,
  type PlatformLedgerResponse,
} from '../../../lib/platform-api';

export default function PlatformLedgerPage() {
  const [data, setData] = useState<PlatformLedgerResponse | null>(null);
  const [projection, setProjection] = useState<PlatformLedgerProjection | null>(null);
  const [projectionError, setProjectionError] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    (async () => {
      const [index, dedicated] = await Promise.all([
        platformApi.ledger(),
        platformApi.ledgerProjection(),
      ]);
      if (index.ok) setData(index.data);
      else setError(index.error.message);
      if (dedicated.ok) setProjection(dedicated.data);
      else setProjectionError(dedicated.error.message);
      setLoading(false);
    })();
  }, []);

  async function loadMoreProjection() {
    if (!projection || loadingMore) return;
    setLoadingMore(true);
    setProjectionError('');
    const afterEvents = projection.events[projection.events.length - 1]?.eventId;
    const afterJournals = projection.journals[projection.journals.length - 1]?.journalId;
    const r = await platformApi.ledgerProjection(afterEvents, afterJournals);
    if (!r.ok) setProjectionError(r.error.message);
    else {
      const seenEvents = new Set(projection.events.map((e) => e.eventId));
      const seenJournals = new Set(projection.journals.map((j) => j.journalId));
      setProjection({
        events: [...projection.events, ...r.data.events.filter((e) => !seenEvents.has(e.eventId))],
        journals: [
          ...projection.journals,
          ...r.data.journals.filter((j) => !seenJournals.has(j.journalId)),
        ],
      });
    }
    setLoadingMore(false);
  }

  if (error) return <div className="alert alert-error">{error}</div>;
  if (loading || !data)
    return (
      <p className="loading">
        <span className="spinner" /> 加载中…
      </p>
    );

  return (
    <div>
      <WorkspaceIntro
        eyebrow="财务与资金观察"
        title="账务查询"
        lede="财务事件与退款账务关联的只读索引，由受控 DEFINER 函数提供投影；不提供修改入口。"
      />
      <div className="alert alert-amber">
        本页为财务事件与退款账务关联的只读索引。Migration 0026 通过专用 DEFINER 函数暴露受控 event /
        journal 投影，不提供任何修改入口，也不暴露 journal_line 明细。
      </div>
      <div className="metric-grid">
        <div className="metric-card">
          <div className="metric-label">索引条目</div>
          <div className="metric-value">{data.items.length}</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">财务事件</div>
          <div className="metric-value">
            {data.items.filter((i) => i.source === 'FINANCIAL_EVENT').length}
          </div>
        </div>
        <div className="metric-card">
          <div className="metric-label">退款账务</div>
          <div className="metric-value">
            {data.items.filter((i) => i.source === 'REFUND').length}
          </div>
        </div>
      </div>
      <section className="card">
        <div className="card-head">
          <h2>可追溯账务关联</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>租户</th>
                <th>来源</th>
                <th>订单</th>
                <th>状态</th>
                <th>金额</th>
                <th>事件 ID</th>
                <th>Digest</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={`${item.tenant_id}:${item.source}:${item.reference}`}>
                  <td>
                    <code>{item.tenant_id}</code>
                  </td>
                  <td>{item.source}</td>
                  <td>
                    <code>{item.order_no}</code>
                  </td>
                  <td>
                    <span className="badge badge-brand">{item.status}</span>
                  </td>
                  <td>
                    {Number(item.amount_minor) / 100} {item.currency}
                  </td>
                  <td>{item.event_id ? <code>{item.event_id}</code> : '—'}</td>
                  <td>{item.digest ? <code>{item.digest.slice(0, 12)}…</code> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.items.length === 0 && (
            <p className="muted" style={{ padding: 16 }}>
              暂无账务事件索引。
            </p>
          )}
        </div>
      </section>

      {projectionError && (
        <p className="alert alert-error" style={{ marginTop: 18 }}>
          专用账务投影不可用：{projectionError}
        </p>
      )}
      {projection && (
        <>
          <div className="metric-grid" style={{ marginTop: 18 }}>
            <div className="metric-card">
              <div className="metric-label">0026 事件投影</div>
              <div className="metric-value">{projection.events.length}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">0026 Journal 投影</div>
              <div className="metric-value">{projection.journals.length}</div>
            </div>
          </div>
          <section className="card">
            <div className="card-head">
              <h2>0026 财务事件投影</h2>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>事件 ID</th>
                    <th>租户</th>
                    <th>类型</th>
                    <th>状态</th>
                    <th>金额</th>
                    <th>Digest</th>
                    <th>生效时间</th>
                  </tr>
                </thead>
                <tbody>
                  {projection.events.map((e) => (
                    <tr key={e.eventId}>
                      <td>
                        <code>{e.eventId}</code>
                      </td>
                      <td>
                        <code>{e.tenantId}</code>
                      </td>
                      <td>{e.eventType}</td>
                      <td>{e.recordedState}</td>
                      <td>
                        {Number(e.amountMinor) / 100} {e.currency}
                      </td>
                      <td>{e.digest ? <code>{e.digest.slice(0, 12)}…</code> : '—'}</td>
                      <td>{e.effectiveAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {projection.events.length === 0 && (
                <p className="muted" style={{ padding: 16 }}>
                  暂无财务事件投影。
                </p>
              )}
            </div>
          </section>
          <section className="card" style={{ marginTop: 18 }}>
            <div className="card-head">
              <h2>0026 Journal 投影</h2>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Journal ID</th>
                    <th>租户</th>
                    <th>类型</th>
                    <th>币种</th>
                    <th>业务日期</th>
                    <th>来源事件</th>
                    <th>Digest</th>
                  </tr>
                </thead>
                <tbody>
                  {projection.journals.map((j) => (
                    <tr key={j.journalId}>
                      <td>
                        <code>{j.journalId}</code>
                      </td>
                      <td>
                        <code>{j.tenantId}</code>
                      </td>
                      <td>{j.journalType}</td>
                      <td>{j.currency}</td>
                      <td>{j.businessDate}</td>
                      <td>{j.sourceEventId ? <code>{j.sourceEventId}</code> : '—'}</td>
                      <td>
                        {j.journalDigest ? <code>{j.journalDigest.slice(0, 12)}…</code> : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {projection.journals.length === 0 && (
                <p className="muted" style={{ padding: 16 }}>
                  暂无 Journal 投影。
                </p>
              )}
            </div>
          </section>
          <div style={{ marginTop: 14 }}>
            <button
              className="btn btn-ghost"
              disabled={loadingMore}
              onClick={() => void loadMoreProjection()}
            >
              {loadingMore ? '加载中…' : '加载更多投影'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
