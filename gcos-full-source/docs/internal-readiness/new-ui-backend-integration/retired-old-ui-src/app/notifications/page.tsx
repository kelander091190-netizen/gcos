'use client';

import { useCallback, useEffect, useState } from 'react';
import { BuyerShell } from '../../components/buyer-shell';
import { OpsBuyerGate } from '../../components/ops-buyer-gate';
import { AsyncError, AsyncLoading } from '../../components/async-state';
import { notificationApi, type OpsNotificationView } from '../../lib/notification-api';

function NotificationList({ csrfToken }: { csrfToken: string }) {
  const [items, setItems] = useState<OpsNotificationView[]>([]);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setItems(
        unreadOnly
          ? await notificationApi.buyer.unread(csrfToken)
          : await notificationApi.buyer.list(csrfToken),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '消息加载失败，请重试');
    } finally {
      setLoading(false);
    }
  }, [csrfToken, unreadOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  async function markRead(id: string) {
    setBusyId(id);
    setError('');
    try {
      await notificationApi.buyer.markRead(csrfToken, id);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '标记已读失败，请重试');
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="card">
      <div className="card-head">
        <h2>消息通知</h2>
        <button className="btn btn-outline" type="button" onClick={() => setUnreadOnly((v) => !v)}>
          {unreadOnly ? '显示全部' : '仅看未读'}
        </button>
      </div>
      <div className="card-body">
        <div className="alert alert-amber">
          INTERNAL_SIMULATION / LOCAL_ONLY · 通知由内部 Outbox 生成，NOOP
          投递，不代表真实邮件或短信已发送。
        </div>
        {error && <AsyncError message={error} onRetry={() => void load()} retryLabel="重试" />}
        {loading ? (
          <AsyncLoading label="消息加载中…" />
        ) : items.length === 0 ? (
          <div className="empty">
            <p>暂无消息。</p>
          </div>
        ) : (
          <ul className="notification-list">
            {items.map((item) => (
              <li key={item.id} className="notification-item">
                <div>
                  <strong>{item.title}</strong>
                  <span className={`badge ${item.readAt ? '' : 'badge-amber'}`}>
                    {item.readAt ? '已读' : '未读'}
                  </span>
                </div>
                <p>{item.body}</p>
                <div className="subtle">
                  {item.type} · {new Date(item.createdAt).toLocaleString()}
                </div>
                {!item.readAt && (
                  <button
                    className="btn btn-outline"
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void markRead(item.id)}
                  >
                    标记已读
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function BuyerNotificationsPage() {
  return (
    <BuyerShell subtitle="消息通知">
      <h1>消息通知</h1>
      <p className="muted">查看与买家会话关联的内部通知记录。</p>
      <OpsBuyerGate>{(csrfToken) => <NotificationList csrfToken={csrfToken} />}</OpsBuyerGate>
    </BuyerShell>
  );
}
