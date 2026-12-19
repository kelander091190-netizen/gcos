'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BuyerShell } from '../../../components/buyer-shell';
import { OpsBuyerGate } from '../../../components/ops-buyer-gate';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import { Badge, Card } from '../../../components/merchant-ui';
import { buyerOpsApi, type TicketView } from '../../../lib/ops-api';
import { notificationApi, type OpsNotificationView } from '../../../lib/notification-api';

function TicketList({ csrfToken }: { csrfToken: string }) {
  const [rows, setRows] = useState<TicketView[]>([]);
  const [notifications, setNotifications] = useState<OpsNotificationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reply, setReply] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [tickets, notes] = await Promise.all([
        buyerOpsApi.tickets(csrfToken),
        notificationApi.buyer.list(csrfToken),
      ]);
      setRows(tickets);
      setNotifications(notes);
    } catch (e) {
      setError(e instanceof Error ? e.message : '工单加载失败');
    } finally {
      setLoading(false);
    }
  }, [csrfToken]);

  useEffect(() => {
    void load();
  }, [load]);

  async function sendReply(id: string): Promise<void> {
    const body = (reply[id] ?? '').trim();
    if (!body) {
      setError('请先填写回复内容');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await buyerOpsApi.replyTicket(csrfToken, id, body);
      setReply((prev) => ({ ...prev, [id]: '' }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '回复失败');
    } finally {
      setBusy(false);
    }
  }

  async function reopen(id: string): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await buyerOpsApi.reopenTicket(csrfToken, id, '买家需要继续处理');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '重开失败');
    } finally {
      setBusy(false);
    }
  }

  async function markRead(id: string): Promise<void> {
    setError('');
    try {
      await notificationApi.buyer.markRead(csrfToken, id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '标记已读失败');
    }
  }

  return (
    <BuyerShell subtitle="客服工单 · 内部模拟">
      <div className="ui-page-head">
        <div>
          <h1>我的客服工单</h1>
          <p className="ui-subtitle">
            INTERNAL_SIMULATION / LOCAL_ONLY · 工单回复生成内部 outbox 通知
          </p>
        </div>
        <Link className="btn btn-primary" href="/support/new">
          新建工单
        </Link>
      </div>
      {error && <AsyncError message={error} onRetry={() => void load()} />}

      <Card
        title="我的通知"
        extra={
          <span className="badge badge-brand">
            {notifications.filter((n) => !n.readAt).length} 未读
          </span>
        }
      >
        {notifications.length === 0 ? (
          <AsyncEmpty message="暂无通知" />
        ) : (
          <ul>
            {notifications.map((n) => (
              <li key={n.id}>
                <strong>{n.title}</strong> · {n.body}
                {!n.readAt && (
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    onClick={() => void markRead(n.id)}
                  >
                    标为已读
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="工单列表">
        {loading ? (
          <AsyncLoading label="工单加载中…" />
        ) : rows.length === 0 ? (
          <AsyncEmpty message="暂无工单" hint="创建工单后可在此回复与重开" />
        ) : (
          <div className="stack">
            {rows.map((t) => (
              <div className="card" key={t.id}>
                <div className="card-head">
                  <strong>{t.subject}</strong>
                  <Badge tone="brand">{t.status}</Badge>
                </div>
                <div className="card-body">
                  <p className="ui-cell-sub">
                    {t.id} · {t.body}
                  </p>
                  {t.replies.length === 0 ? (
                    <p className="ui-cell-sub">暂无回复</p>
                  ) : (
                    <ul>
                      {t.replies.map((r) => (
                        <li key={r.id}>
                          [{r.authorScope}] {r.body}
                        </li>
                      ))}
                    </ul>
                  )}
                  {!['RESOLVED', 'CLOSED'].includes(t.status) && (
                    <div className="form-grid">
                      <label>
                        回复
                        <input
                          value={reply[t.id] ?? ''}
                          onChange={(e) =>
                            setReply((prev) => ({ ...prev, [t.id]: e.target.value }))
                          }
                          placeholder="输入回复内容"
                        />
                      </label>
                      <div className="row-actions">
                        <button
                          className="btn btn-sm"
                          type="button"
                          disabled={busy}
                          onClick={() => void sendReply(t.id)}
                        >
                          回复
                        </button>
                      </div>
                    </div>
                  )}
                  {['RESOLVED', 'CLOSED'].includes(t.status) && (
                    <button
                      className="btn btn-sm btn-outline"
                      type="button"
                      disabled={busy}
                      onClick={() => void reopen(t.id)}
                    >
                      重开工单
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </BuyerShell>
  );
}

export default function BuyerSupportTicketsPage() {
  return <OpsBuyerGate>{(csrfToken) => <TicketList csrfToken={csrfToken} />}</OpsBuyerGate>;
}
