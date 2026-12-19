'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AsyncError, AsyncLoading } from '../../../../components/async-state';
import { platformOpsApi, type DisputeView } from '../../../../lib/ops-api';

const TERMINAL = ['RESOLVED_BUYER', 'RESOLVED_MERCHANT', 'CANCELLED', 'CLOSED'];

export default function PlatformDisputeDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [row, setRow] = useState<DisputeView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [tenantInput, setTenantInput] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRow(await platformOpsApi.dispute(id));
    } catch (e) {
      setError(e instanceof Error ? e.message : '争议详情加载失败');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(
    kind: 'link' | 'evidence' | 'review' | 'buyer' | 'merchant' | 'close',
  ): Promise<void> {
    if (reason.trim().length < 3) {
      setError('请填写至少 3 个字符的处理理由');
      return;
    }
    if (kind === 'link' && !tenantInput.trim()) {
      setError('请填写要关联的商户 tenant id');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (kind === 'link') await platformOpsApi.linkTenant(id, tenantInput.trim(), reason.trim());
      if (kind === 'evidence') await platformOpsApi.requestEvidence(id, reason.trim());
      if (kind === 'review') await platformOpsApi.underReview(id, reason.trim());
      if (kind === 'buyer') await platformOpsApi.resolve(id, 'RESOLVED_BUYER', reason.trim());
      if (kind === 'merchant') await platformOpsApi.resolve(id, 'RESOLVED_MERCHANT', reason.trim());
      if (kind === 'close') await platformOpsApi.closeDispute(id, reason.trim());
      setReason('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p>
        <Link href="/platform/disputes">← 返回争议列表</Link>
      </p>
      <div className="ui-page-head">
        <div>
          <h1>争议复核详情</h1>
          <p className="muted">INTERNAL_SIMULATION / LOCAL_ONLY</p>
        </div>
      </div>
      {error && <AsyncError message={error} onRetry={() => void load()} />}
      {loading ? (
        <AsyncLoading label="详情加载中…" />
      ) : !row ? (
        <p className="muted">未找到争议。</p>
      ) : (
        <>
          <div className="card">
            <div className="card-head">
              <strong>{row.orderNo}</strong>
              <span className="badge badge-brand">{row.status}</span>
            </div>
            <div className="card-body">
              <p className="ui-cell-sub">
                编号 <code>{row.id}</code> · 租户 {row.tenantId ?? '—'} · 买家 {row.buyerRef}
              </p>
              <p>原因：{row.reason}</p>
              {row.resolutionReason && (
                <p className="alert alert-amber">
                  裁决理由：{row.resolutionReason} · 裁决人 {row.resolvedBy}
                </p>
              )}
            </div>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <div className="card-head">
              <strong>证据（append-only + sha256）</strong>
            </div>
            <div className="card-body">
              {row.evidence.length === 0 ? (
                <p className="muted">尚无证据</p>
              ) : (
                <ul>
                  {row.evidence.map((e) => (
                    <li key={e.id}>
                      <code>{e.sha256}</code> · {e.authorScope} · {e.content}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          {!TERMINAL.includes(row.status) && (
            <div className="card" style={{ marginTop: 16 }}>
              <div className="card-head">
                <strong>平台处置</strong>
              </div>
              <div className="card-body">
                <label className="field">
                  处理理由
                  <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
                </label>
                <label className="field" style={{ marginTop: 12 }}>
                  关联商户 tenant id
                  <input
                    value={tenantInput}
                    onChange={(e) => setTenantInput(e.target.value)}
                    placeholder="商户 tenant id（平台复核时绑定）"
                  />
                </label>
                <div className="row-actions" style={{ marginTop: 12 }}>
                  <button
                    className="btn btn-sm"
                    type="button"
                    disabled={busy}
                    onClick={() => void act('link')}
                  >
                    关联商户
                  </button>
                  <button
                    className="btn btn-sm"
                    type="button"
                    disabled={busy}
                    onClick={() => void act('evidence')}
                  >
                    要求证据
                  </button>
                  <button
                    className="btn btn-sm"
                    type="button"
                    disabled={busy}
                    onClick={() => void act('review')}
                  >
                    进入复核
                  </button>
                  <button
                    className="btn btn-sm btn-primary"
                    type="button"
                    disabled={busy}
                    onClick={() => void act('buyer')}
                  >
                    裁决买家
                  </button>
                  <button
                    className="btn btn-sm btn-primary"
                    type="button"
                    disabled={busy}
                    onClick={() => void act('merchant')}
                  >
                    裁决商户
                  </button>
                  <button
                    className="btn btn-sm btn-outline"
                    type="button"
                    disabled={busy}
                    onClick={() => void act('close')}
                  >
                    关闭
                  </button>
                </div>
                <p className="muted" style={{ marginTop: 8 }}>
                  非法状态转换由服务端状态机拒绝；裁决后记录进入终态，不可再追加或修改证据。
                </p>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
