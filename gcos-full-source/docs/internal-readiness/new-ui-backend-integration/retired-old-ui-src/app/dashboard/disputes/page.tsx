'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { me, logout, isOk } from '../../../lib/auth-api';
import { MerchantShell } from '../../../components/merchant-shell';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import { Badge, Card } from '../../../components/merchant-ui';
import { merchantOpsApi, type DisputeView } from '../../../lib/ops-api';

export default function MerchantDisputesPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [rows, setRows] = useState<DisputeView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(await merchantOpsApi.disputes());
    } catch (e) {
      setError(e instanceof Error ? e.message : '争议列表加载失败');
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
        router.replace('/login?next=/dashboard/disputes');
        return;
      }
      setEmail(who.data.email);
      await load();
    })();
    return () => {
      active = false;
    };
  }, [router, load]);

  async function respond(id: string): Promise<void> {
    const content = (evidence[id] ?? '').trim();
    if (!content) {
      setError('请先填写回应内容');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await merchantOpsApi.respondDispute(id, content);
      setEvidence((prev) => ({ ...prev, [id]: '' }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '回应提交失败');
    } finally {
      setBusy(false);
    }
  }

  async function signOut(): Promise<void> {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  if (loading && !email) {
    return (
      <div className="auth-page">
        <AsyncLoading label="加载中…" />
      </div>
    );
  }

  return (
    <MerchantShell email={email} onLogout={() => void signOut()}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">争议管理</h1>
          <p className="ui-subtitle">
            仅展示本店争议；商户不可裁决，证据回应为 append-only（sha256）
          </p>
        </div>
        <Badge tone="brand" dot>
          INTERNAL_SIMULATION
        </Badge>
      </div>
      {error && <AsyncError message={error} onRetry={() => void load()} />}

      <Card title="本店争议">
        {loading ? (
          <AsyncLoading label="争议加载中…" />
        ) : rows.length === 0 ? (
          <AsyncEmpty message="暂无争议" hint="买家提交争议后，平台要求证据时商户可在此回应" />
        ) : (
          <div className="stack">
            {rows.map((d) => (
              <div className="card" key={d.id}>
                <div className="card-head">
                  <strong>{d.orderNo}</strong>
                  <Badge tone="brand">{d.status}</Badge>
                </div>
                <div className="card-body">
                  <p className="ui-cell-sub">
                    {d.id} · {d.reason}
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
                  {d.status === 'EVIDENCE_REQUESTED' && (
                    <div className="form-grid">
                      <label>
                        提交回应证据
                        <input
                          value={evidence[d.id] ?? ''}
                          onChange={(e) =>
                            setEvidence((prev) => ({ ...prev, [d.id]: e.target.value }))
                          }
                          placeholder="请填写回应说明"
                        />
                      </label>
                      <div className="row-actions">
                        <button
                          className="btn btn-sm btn-primary"
                          type="button"
                          disabled={busy}
                          onClick={() => void respond(d.id)}
                        >
                          提交回应
                        </button>
                      </div>
                    </div>
                  )}
                  {d.resolutionReason && (
                    <p className="alert alert-amber">平台裁决：{d.resolutionReason}</p>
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
