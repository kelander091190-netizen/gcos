'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { me, logout, isOk } from '../../../lib/auth-api';
import { MerchantShell } from '../../../components/merchant-shell';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import { Badge, Card } from '../../../components/merchant-ui';
import { notificationApi, type OpsNotificationView } from '../../../lib/notification-api';

export default function MerchantNotificationsPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [rows, setRows] = useState<OpsNotificationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(await notificationApi.merchant.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : '通知加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const who = await me();
        if (!active) return;
        if (!isOk(who)) {
          router.replace('/login?next=/dashboard/notifications');
          return;
        }
        setEmail(who.data.email);
        await load();
      } catch (e) {
        if (active) {
          setError(e instanceof Error ? e.message : '身份校验失败');
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [router, load]);

  async function markRead(id: string): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await notificationApi.merchant.markRead(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '标记已读失败');
    } finally {
      setBusy(false);
    }
  }

  async function signOut(): Promise<void> {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  if (loading && !email)
    return (
      <div className="auth-page">
        <AsyncLoading label="加载中…" />
      </div>
    );

  return (
    <MerchantShell email={email} onLogout={() => void signOut()}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">通知中心</h1>
          <p className="ui-subtitle">LOCAL_DELIVERED · 通知仅本地投送，不发送邮件/短信/HTTP</p>
        </div>
        <Badge tone="brand" dot>
          {rows.filter((n) => !n.readAt).length} 未读
        </Badge>
      </div>
      {error && <AsyncError message={error} onRetry={() => void load()} />}
      <Card title="全部通知">
        {loading ? (
          <AsyncLoading label="通知加载中…" />
        ) : rows.length === 0 ? (
          <AsyncEmpty message="暂无通知" hint="争议或工单状态变化会在此显示" />
        ) : (
          <ul className="stack">
            {rows.map((n) => (
              <li key={n.id}>
                <strong>{n.title}</strong> · {n.body}
                <span className="ui-cell-sub">
                  {' '}
                  · {new Date(n.createdAt).toLocaleString('zh-CN')}
                </span>
                {!n.readAt && (
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    disabled={busy}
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
    </MerchantShell>
  );
}
