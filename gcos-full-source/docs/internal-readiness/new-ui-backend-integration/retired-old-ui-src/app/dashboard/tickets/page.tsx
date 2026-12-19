'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { me, logout, isOk } from '../../../lib/auth-api';
import { MerchantShell } from '../../../components/merchant-shell';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import { Badge, Card } from '../../../components/merchant-ui';
import { merchantOpsApi, type TicketView } from '../../../lib/ops-api';

export default function MerchantTicketsPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [rows, setRows] = useState<TicketView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [reply, setReply] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(await merchantOpsApi.tickets());
    } catch (e) {
      setError(e instanceof Error ? e.message : '工单加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/tickets');
        return;
      }
      setEmail(who.data.email);
      await load();
    })();
    return () => {
      active = false;
    };
  }, [router, load]);

  async function create(): Promise<void> {
    if (subject.trim().length < 2 || body.trim().length < 3) {
      setError('请填写主题和至少 3 个字符的描述');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await merchantOpsApi.createTicket(subject.trim(), body.trim());
      setSubject('');
      setBody('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '工单创建失败');
    } finally {
      setBusy(false);
    }
  }

  async function sendReply(id: string): Promise<void> {
    const text = (reply[id] ?? '').trim();
    if (!text) {
      setError('请先填写回复');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await merchantOpsApi.replyTicket(id, text);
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
      await merchantOpsApi.reopenTicket(id, '商户需要继续处理');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '重开失败');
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
          <h1 className="ui-title">客服工单</h1>
          <p className="ui-subtitle">仅本店可见；回复 append-only 并产生内部通知意图</p>
        </div>
        <Badge tone="brand" dot>
          INTERNAL_SIMULATION
        </Badge>
      </div>
      {error && <AsyncError message={error} onRetry={() => void load()} />}

      <Card title="新建工单">
        <label className="field">
          主题
          <input value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <label className="field" style={{ marginTop: 12 }}>
          问题描述
          <textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        <div style={{ marginTop: 12 }}>
          <button
            className="btn btn-primary"
            type="button"
            disabled={busy}
            onClick={() => void create()}
          >
            {busy ? '提交中…' : '提交工单'}
          </button>
        </div>
      </Card>

      <Card title="工单列表">
        {loading ? (
          <AsyncLoading label="工单加载中…" />
        ) : rows.length === 0 ? (
          <AsyncEmpty message="暂无工单" />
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
                  {t.replies.map((r) => (
                    <p key={r.id} className="ui-cell-sub">
                      [{r.authorScope}] {r.body}
                    </p>
                  ))}
                  {!['RESOLVED', 'CLOSED'].includes(t.status) ? (
                    <div className="form-grid">
                      <label>
                        回复
                        <input
                          value={reply[t.id] ?? ''}
                          onChange={(e) =>
                            setReply((prev) => ({ ...prev, [t.id]: e.target.value }))
                          }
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
                  ) : (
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
    </MerchantShell>
  );
}
