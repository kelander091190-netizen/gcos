'use client';

import { useCallback, useEffect, useState } from 'react';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import {
  notificationApi,
  type OpsNotificationView,
  type OpsOutboxRelayResult,
  type OpsOutboxStatus,
  type OpsOutboxView,
} from '../../../lib/notification-api';

// The active sink is NOOP (LOCAL_DELIVERED): SENT means the outbox entry was
// consumed locally, NOT that any external email/SMS/HTTP was delivered.
const STATUS_LABEL: Record<OpsOutboxStatus, string> = {
  PENDING: '待处理',
  SENT: '本地处理（未外发）',
  DEAD_LETTER: '死信',
};

type OutboxFilter = OpsOutboxStatus | 'ALL';

export default function PlatformNotificationsPage() {
  const [rows, setRows] = useState<OpsNotificationView[]>([]);
  const [outbox, setOutbox] = useState<OpsOutboxView[]>([]);
  const [filter, setFilter] = useState<OutboxFilter>('ALL');
  const [limit, setLimit] = useState(20);
  const [loading, setLoading] = useState(true);
  const [outboxLoading, setOutboxLoading] = useState(true);
  const [error, setError] = useState('');
  const [outboxError, setOutboxError] = useState('');
  const [notice, setNotice] = useState('');
  const [relayResult, setRelayResult] = useState<OpsOutboxRelayResult | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(await notificationApi.platform.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : '通知加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadOutbox = useCallback(async () => {
    setOutboxLoading(true);
    setOutboxError('');
    try {
      setOutbox(await notificationApi.platform.outbox(filter === 'ALL' ? undefined : filter));
    } catch (e) {
      setOutboxError(e instanceof Error ? e.message : 'outbox 加载失败');
    } finally {
      setOutboxLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadOutbox();
  }, [loadOutbox]);

  async function markRead(id: string): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await notificationApi.platform.markRead(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '标记已读失败');
    } finally {
      setBusy(false);
    }
  }

  async function retry(id: string): Promise<void> {
    setBusy(true);
    setOutboxError('');
    setNotice('');
    try {
      const updated = await notificationApi.platform.retryOutbox(id, '平台后台人工重试');
      setNotice(`${updated.id} 重试结果：${STATUS_LABEL[updated.status]}`);
      await Promise.all([loadOutbox(), load()]);
    } catch (e) {
      setOutboxError(e instanceof Error ? e.message : '重试失败');
    } finally {
      setBusy(false);
    }
  }

  async function relay(): Promise<void> {
    setBusy(true);
    setOutboxError('');
    setNotice('');
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    try {
      const result = await notificationApi.platform.relayOutbox(safeLimit, '平台后台批量重投');
      setRelayResult(result);
      setNotice(
        `批量重投：尝试 ${result.attempted} 条，已投递 ${result.sent}，待投递 ${result.pending}，死信 ${result.deadLettered}`,
      );
      await Promise.all([loadOutbox(), load()]);
    } catch (e) {
      setOutboxError(e instanceof Error ? e.message : '批量重投失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="ui-page-head">
        <div>
          <h1>平台通知中心</h1>
          <p className="muted">LOCAL_DELIVERED · outbox NOOP sink，不外发邮件/短信/HTTP</p>
        </div>
        <button
          className="btn btn-outline btn-sm"
          type="button"
          disabled={busy}
          onClick={() => void Promise.all([load(), loadOutbox()])}
        >
          刷新
        </button>
      </div>

      {error && <AsyncError message={error} onRetry={() => void load()} />}
      {loading ? (
        <AsyncLoading label="通知加载中…" />
      ) : rows.length === 0 ? (
        <AsyncEmpty message="暂无通知" hint="争议与工单事件会生成内部通知意图" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>标题</th>
                <th>内容</th>
                <th>来源</th>
                <th>状态</th>
                <th>时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((n) => (
                <tr key={n.id}>
                  <td>{n.title}</td>
                  <td>{n.body}</td>
                  <td>
                    <code>{n.sourceId ?? '—'}</code>
                  </td>
                  <td>{n.readAt ? '已读' : '未读'}</td>
                  <td>{new Date(n.createdAt).toLocaleString('zh-CN')}</td>
                  <td>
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
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="ui-card" style={{ marginTop: 24 }}>
        <div className="ui-page-head">
          <div>
            <h2>Outbox 投递队列</h2>
            <p className="muted">失败记录可查；重试只作用于待投递/死信，已投递条目不可倒退</p>
          </div>
          <div>
            <label htmlFor="outbox-filter">状态筛选 </label>
            <select
              id="outbox-filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value as OutboxFilter)}
            >
              <option value="ALL">全部</option>
              <option value="PENDING">待投递</option>
              <option value="SENT">已投递</option>
              <option value="DEAD_LETTER">死信</option>
            </select>
            <label htmlFor="relay-limit" style={{ marginLeft: 12 }}>
              批量上限{' '}
            </label>
            <input
              id="relay-limit"
              type="number"
              min={1}
              max={100}
              value={limit}
              onChange={(event) => setLimit(Number(event.target.value))}
            />
            <button
              className="btn btn-outline btn-sm"
              type="button"
              disabled={busy}
              style={{ marginLeft: 12 }}
              onClick={() => void relay()}
            >
              批量重投 PENDING
            </button>
          </div>
        </div>

        {notice && <p className="muted">{notice}</p>}
        {relayResult && (
          <p className="muted">
            上次批次 batchSize={relayResult.batchSize} · attempted={relayResult.attempted} ·
            requestedLimit={relayResult.requestedLimit}
          </p>
        )}
        {outboxError && <AsyncError message={outboxError} onRetry={() => void loadOutbox()} />}
        {outboxLoading ? (
          <AsyncLoading label="outbox 加载中…" />
        ) : outbox.length === 0 ? (
          <AsyncEmpty message="该状态下暂无 outbox 条目" />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>标题</th>
                  <th>状态</th>
                  <th>尝试次数</th>
                  <th>失败原因</th>
                  <th>时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {outbox.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <code>{entry.id}</code>
                    </td>
                    <td>{entry.title}</td>
                    <td>{STATUS_LABEL[entry.status]}</td>
                    <td>{entry.attempts}</td>
                    <td>{entry.lastError ?? '—'}</td>
                    <td>{new Date(entry.updatedAt).toLocaleString('zh-CN')}</td>
                    <td>
                      {entry.status !== 'SENT' && (
                        <button
                          className="btn btn-sm btn-ghost"
                          type="button"
                          disabled={busy}
                          onClick={() => void retry(entry.id)}
                        >
                          重试
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
