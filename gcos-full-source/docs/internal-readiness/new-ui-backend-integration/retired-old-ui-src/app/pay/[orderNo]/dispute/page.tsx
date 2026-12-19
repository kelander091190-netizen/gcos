'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { BuyerShell } from '../../../../components/buyer-shell';
import { OpsBuyerGate } from '../../../../components/ops-buyer-gate';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../../components/async-state';
import { Badge, Card } from '../../../../components/merchant-ui';
import { buyerOpsApi, type DisputeView } from '../../../../lib/ops-api';

function DisputeWorkspace({ csrfToken, orderNo }: { csrfToken: string; orderNo: string }) {
  const [rows, setRows] = useState<DisputeView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(await buyerOpsApi.disputes(csrfToken));
    } catch (e) {
      setError(e instanceof Error ? e.message : '争议列表加载失败');
    } finally {
      setLoading(false);
    }
  }, [csrfToken]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(): Promise<void> {
    if (reason.trim().length < 3) {
      setError('请填写至少 3 个字符的争议原因');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const created = await buyerOpsApi.createDispute(csrfToken, orderNo, reason.trim());
      setNotice(`争议已提交：${created.id}`);
      setReason('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '争议提交失败');
    } finally {
      setBusy(false);
    }
  }

  async function append(id: string): Promise<void> {
    const content = (evidence[id] ?? '').trim();
    if (!content) {
      setError('请先填写证据内容');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const updated = await buyerOpsApi.disputeEvidence(csrfToken, id, content);
      setNotice(`证据已追加：${updated.evidence.at(-1)?.sha256.slice(0, 12) ?? ''}`);
      setEvidence((prev) => ({ ...prev, [id]: '' }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '证据提交失败');
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await buyerOpsApi.cancelDispute(csrfToken, id, '买家主动撤回争议');
      setNotice(`争议已撤回：${id}`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '撤回失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <BuyerShell subtitle="订单争议 · 内部模拟">
      <h1>订单争议</h1>
      <p className="ui-subtitle">
        订单 <code>{orderNo}</code> · INTERNAL_SIMULATION / LOCAL_ONLY
      </p>
      {error && <AsyncError message={error} onRetry={() => void load()} />}
      {notice && (
        <p className="alert alert-success" role="status">
          {notice}
        </p>
      )}

      <Card title="提交新争议">
        <label className="field">
          争议原因
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            placeholder="请描述订单问题"
          />
        </label>
        <div style={{ marginTop: 12 }}>
          <button
            className="btn btn-primary"
            type="button"
            disabled={busy}
            onClick={() => void submit()}
          >
            {busy ? '提交中…' : '提交争议'}
          </button>
        </div>
      </Card>

      <Card title="我的争议">
        {loading ? (
          <AsyncLoading label="争议列表加载中…" />
        ) : rows.length === 0 ? (
          <AsyncEmpty message="暂无争议记录" hint="提交后将在此显示处理进度" />
        ) : (
          <div className="stack">
            {rows.map((d) => (
              <div className="card" key={d.id}>
                <div className="card-head">
                  <strong>{d.orderNo}</strong>
                  <Badge
                    tone={
                      ['RESOLVED_BUYER', 'RESOLVED_MERCHANT', 'CANCELLED', 'CLOSED'].includes(
                        d.status,
                      )
                        ? 'gray'
                        : 'brand'
                    }
                  >
                    {d.status}
                  </Badge>
                </div>
                <div className="card-body">
                  <p className="ui-cell-sub">
                    编号 {d.id} · 提交原因：{d.reason}
                  </p>
                  {d.evidence.length === 0 ? (
                    <p className="ui-cell-sub">尚无证据</p>
                  ) : (
                    <ul>
                      {d.evidence.map((e) => (
                        <li key={e.id}>
                          <code>{e.sha256.slice(0, 16)}…</code> · {e.authorScope} · {e.content}
                        </li>
                      ))}
                    </ul>
                  )}
                  {d.resolutionReason && (
                    <p className="alert alert-amber">平台裁决：{d.resolutionReason}</p>
                  )}
                  {!['RESOLVED_BUYER', 'RESOLVED_MERCHANT', 'CANCELLED', 'CLOSED'].includes(
                    d.status,
                  ) && (
                    <div className="form-grid">
                      <label>
                        补充证据
                        <input
                          value={evidence[d.id] ?? ''}
                          onChange={(e) =>
                            setEvidence((prev) => ({ ...prev, [d.id]: e.target.value }))
                          }
                          placeholder="证据说明（append-only，自动计算 sha256）"
                        />
                      </label>
                      <div className="row-actions">
                        <button
                          className="btn btn-sm"
                          type="button"
                          disabled={busy}
                          onClick={() => void append(d.id)}
                        >
                          追加证据
                        </button>
                        <button
                          className="btn btn-sm btn-outline"
                          type="button"
                          disabled={busy}
                          onClick={() => void cancel(d.id)}
                        >
                          撤回争议
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      <p className="subtle">
        <Link href="/support/tickets">前往客服工单</Link>
      </p>
    </BuyerShell>
  );
}

export default function BuyerDisputePage() {
  const params = useParams<{ orderNo: string }>();
  return (
    <OpsBuyerGate>
      {(csrfToken) => <DisputeWorkspace csrfToken={csrfToken} orderNo={params.orderNo} />}
    </OpsBuyerGate>
  );
}
