'use client';

import { WorkspaceIntro } from '../../../../components/workspace-ui';

import { useCallback, useEffect, useState } from 'react';
import {
  identityApi,
  identityResult,
  INTERNAL_SIMULATION_NOTICE,
  type PlatformIdentityCaseSummary,
  type MerchantKybHistoryEntry,
} from '../../../../lib/identity-api';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../../components/async-state';

type Outcome = 'APPROVED' | 'REJECTED' | 'NEEDS_INFO' | 'VERIFIED' | 'WITHDRAWN';

export default function PlatformIdentityCasesPage() {
  const [cases, setCases] = useState<PlatformIdentityCaseSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [history, setHistory] = useState<MerchantKybHistoryEntry[]>([]);
  const [type, setType] = useState<'KYB' | 'KYC' | ''>('');
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [outcome, setOutcome] = useState<Outcome>('NEEDS_INFO');
  const [reasonCode, setReasonCode] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await identityResult.platform.cases(type || undefined);
    if (!result.ok) {
      setError(result.error.message);
      setCases([]);
      setLoading(false);
      return;
    }
    setCases(result.data);
    setLoading(false);
  }, [type]);

  useEffect(() => {
    void load();
  }, [load, reload]);

  const loadHistory = useCallback(async (caseId: string) => {
    setHistoryLoading(true);
    setSelected(caseId);
    const result = await identityResult.platform.caseHistory(caseId);
    if (!result.ok) {
      setMessage(`历史加载失败：${result.error.message}`);
      setHistory([]);
    } else {
      setHistory(result.data);
    }
    setHistoryLoading(false);
  }, []);

  async function decide() {
    if (!selected) return;
    setBusy(true);
    setMessage(null);
    try {
      await identityApi.platform.decide(selected, {
        outcome,
        reasonCode: reasonCode || null,
        confirmPassword,
      });
      setConfirmPassword('');
      setMessage('人工复核决定已记录（INTERNAL_SIMULATION）');
      setReload((n) => n + 1);
      await loadHistory(selected);
    } catch (e) {
      setMessage(`复核失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <WorkspaceIntro
        eyebrow="风险与合规 · 身份"
        title="身份个案人工复核"
        lede="跨租户只读个案索引 + 密码 step-up 复核决定。所有摘要均明确标注 INTERNAL_SIMULATION。"
      />
      <div className="alert alert-amber">{INTERNAL_SIMULATION_NOTICE}</div>
      {message ? <div className="alert alert-info">{message}</div> : null}

      <div className="filter-bar">
        <select value={type} onChange={(e) => setType(e.target.value as 'KYB' | 'KYC' | '')}>
          <option value="">全部类型</option>
          <option value="KYB">KYB</option>
          <option value="KYC">KYC</option>
        </select>
        <button className="btn" onClick={() => setReload((n) => n + 1)}>
          刷新
        </button>
      </div>

      {loading ? <AsyncLoading /> : null}
      {!loading && error ? (
        <AsyncError message={error} onRetry={() => setReload((n) => n + 1)} />
      ) : null}
      {!loading &&
        !error &&
        (cases.length === 0 ? (
          <AsyncEmpty message="暂无身份个案" />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>case_id</th>
                  <th>租户</th>
                  <th>类型</th>
                  <th>状态</th>
                  <th>审核模式</th>
                  <th>第三方核验</th>
                  <th>复核权限</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => (
                  <tr key={c.id}>
                    <td>{c.id}</td>
                    <td>{c.tenant_id}</td>
                    <td>{c.type}</td>
                    <td>{c.state}</td>
                    <td>{c.verification_mode}</td>
                    <td>{c.provider_verification}</td>
                    <td>{c.review_authority_label}</td>
                    <td>
                      <button
                        className="btn btn-sm btn-ghost"
                        onClick={() => void loadHistory(c.id)}
                      >
                        查看历史 / 复核
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

      {selected ? (
        <div className="card" style={{ marginTop: 20 }}>
          <div className="card-head">
            <h2>个案 {selected}</h2>
          </div>
          <div className="card-body">
            {historyLoading ? (
              <AsyncLoading label="加载历史…" />
            ) : history.length === 0 ? (
              <AsyncEmpty message="暂无审核历史" />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>动作</th>
                    <th>从</th>
                    <th>到</th>
                    <th>原因</th>
                    <th>操作者</th>
                    <th>时间</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td>{h.action}</td>
                      <td>{h.from_state ?? '—'}</td>
                      <td>{h.to_state ?? '—'}</td>
                      <td>{h.reason_code ?? '—'}</td>
                      <td>{h.actor_ref}</td>
                      <td>{new Date(h.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="form-grid" style={{ marginTop: 16 }}>
              <label>
                复核结论
                <select value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)}>
                  <option value="NEEDS_INFO">需要补充资料</option>
                  <option value="APPROVED">批准（仅 KYB）</option>
                  <option value="REJECTED">拒绝</option>
                  <option value="VERIFIED">已验证（仅 KYC）</option>
                  <option value="WITHDRAWN">撤回（仅 KYC）</option>
                </select>
              </label>
              <label>
                原因（REJECTED / NEEDS_INFO 必填）
                <input
                  value={reasonCode}
                  maxLength={200}
                  onChange={(e) => setReasonCode(e.target.value)}
                />
              </label>
              <label>
                确认密码（step-up）
                <input
                  type="password"
                  value={confirmPassword}
                  maxLength={200}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </label>
              <button
                className="btn btn-primary"
                disabled={busy || !confirmPassword}
                onClick={() => void decide()}
              >
                提交人工复核决定
              </button>
            </div>
            <p className="muted">
              复核只改变内部模拟状态，不改变商户运营状态，不触发任何真实第三方核验或资金动作。
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
