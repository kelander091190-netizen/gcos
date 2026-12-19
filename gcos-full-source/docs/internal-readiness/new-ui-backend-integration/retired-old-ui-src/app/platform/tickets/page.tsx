'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import { platformOpsApi, type TicketView } from '../../../lib/ops-api';

export default function PlatformTicketsPage() {
  const [rows, setRows] = useState<TicketView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(await platformOpsApi.tickets());
    } catch (e) {
      setError(e instanceof Error ? e.message : '工单列表加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <div className="ui-page-head">
        <div>
          <h1>客服工单</h1>
          <p className="muted">INTERNAL_SIMULATION / LOCAL_ONLY · 回复产生内部 outbox 通知意图</p>
        </div>
        <button className="btn btn-outline btn-sm" type="button" onClick={() => void load()}>
          刷新
        </button>
      </div>
      {error && <AsyncError message={error} onRetry={() => void load()} />}
      {loading ? (
        <AsyncLoading label="工单加载中…" />
      ) : rows.length === 0 ? (
        <AsyncEmpty message="暂无工单" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>编号</th>
                <th>主题</th>
                <th>归属</th>
                <th>状态</th>
                <th>受理人</th>
                <th>回复数</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td>
                    <code>{t.id}</code>
                  </td>
                  <td>{t.subject}</td>
                  <td>{t.ownerScope}</td>
                  <td>{t.status}</td>
                  <td>{t.assigneeId ?? '—'}</td>
                  <td>{t.replies.length}</td>
                  <td>
                    <Link href={`/platform/tickets/${encodeURIComponent(t.id)}`}>处理</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
