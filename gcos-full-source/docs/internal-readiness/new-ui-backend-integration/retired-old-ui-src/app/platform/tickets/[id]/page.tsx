'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AsyncError, AsyncLoading } from '../../../../components/async-state';
import { platformOpsApi, type TicketView } from '../../../../lib/ops-api';

export default function PlatformTicketDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [row, setRow] = useState<TicketView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [assignee, setAssignee] = useState('');
  const [reply, setReply] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    setError('');
    try {
      setRow(await platformOpsApi.ticket(id));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : '工单详情加载失败');
      return false;
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<TicketView>, success: string): Promise<void> {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      setAssignee('');
      setReply('');
      setReason('');
      const refreshed = await load();
      if (refreshed) setNotice(success || '操作已生效');
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p>
        <Link href="/platform/tickets">← 返回工单列表</Link>
      </p>
      <div className="ui-page-head">
        <div>
          <h1>工单处理</h1>
          <p className="muted">INTERNAL_SIMULATION / LOCAL_ONLY</p>
        </div>
      </div>
      {error && <AsyncError message={error} onRetry={() => void load()} />}
      {notice && (
        <p className="alert alert-success" role="status">
          {notice}
        </p>
      )}
      {loading ? (
        <AsyncLoading label="详情加载中…" />
      ) : !row ? (
        <p className="muted">未找到工单。</p>
      ) : (
        <>
          <div className="card">
            <div className="card-head">
              <strong>{row.subject}</strong>
              <span className="badge badge-brand">{row.status}</span>
            </div>
            <div className="card-body">
              <p className="ui-cell-sub">
                {row.id} · 归属 {row.ownerScope} · 受理 {row.assigneeId ?? '—'}
              </p>
              <p>{row.body}</p>
              <ul>
                {row.replies.map((r) => (
                  <li key={r.id}>
                    [{r.authorScope}] {r.body}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <div className="card-head">
              <strong>平台操作</strong>
            </div>
            <div className="card-body">
              <div className="form-grid">
                <label>
                  受理人编号
                  <input
                    value={assignee}
                    onChange={(e) => setAssignee(e.target.value)}
                    placeholder="例如 support-01"
                  />
                </label>
                <div className="row-actions">
                  <button
                    className="btn btn-sm"
                    type="button"
                    disabled={busy || !assignee.trim()}
                    onClick={() => void run(() => platformOpsApi.assign(id, assignee.trim()), '')}
                  >
                    分派
                  </button>
                  <button
                    className="btn btn-sm"
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => platformOpsApi.start(id), '')}
                  >
                    开始处理
                  </button>
                </div>
              </div>
              <label className="field" style={{ marginTop: 12 }}>
                回复
                <textarea rows={3} value={reply} onChange={(e) => setReply(e.target.value)} />
              </label>
              <div className="row-actions" style={{ marginTop: 8 }}>
                <button
                  className="btn btn-sm btn-primary"
                  type="button"
                  disabled={busy || !reply.trim()}
                  onClick={() => void run(() => platformOpsApi.reply(id, reply.trim()), '')}
                >
                  回复
                </button>
              </div>
              <label className="field" style={{ marginTop: 12 }}>
                处理理由
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="办结/关闭/重开理由"
                />
              </label>
              <div className="row-actions" style={{ marginTop: 8 }}>
                <button
                  className="btn btn-sm"
                  type="button"
                  disabled={busy || reason.trim().length < 3}
                  onClick={() =>
                    void run(() => platformOpsApi.resolveTicket(id, reason.trim()), '')
                  }
                >
                  办结
                </button>
                <button
                  className="btn btn-sm"
                  type="button"
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => void run(() => platformOpsApi.closeTicket(id, reason.trim()), '')}
                >
                  关闭
                </button>
                <button
                  className="btn btn-sm btn-outline"
                  type="button"
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => void run(() => platformOpsApi.reopenTicket(id, reason.trim()), '')}
                >
                  重开
                </button>
              </div>
              <p className="muted" style={{ marginTop: 8 }}>
                非法状态转换会被服务端拒绝；回复与状态变更均写入统一审计。
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
