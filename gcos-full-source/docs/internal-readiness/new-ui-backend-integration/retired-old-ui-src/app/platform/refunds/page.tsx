'use client';

import { WorkspaceIntro } from '../../../components/workspace-ui';

import { useEffect, useState } from 'react';
import {
  platformApi,
  platformMe,
  hasPlatformPermission,
  fmtDate,
  type PlatformIdentity,
  type PlatformRefundView,
} from '../../../lib/platform-api';

export default function PlatformRefundsPage() {
  const [rows, setRows] = useState<PlatformRefundView[]>([]);
  const [identity, setIdentity] = useState<PlatformIdentity | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<string>('');
  const [password, setPassword] = useState('');
  const [reasonCode, setReasonCode] = useState('PLATFORM_REVIEW_COMPLETED');
  const [scenario, setScenario] = useState<
    'SUCCESS' | 'FAIL' | 'UNKNOWN' | 'DUPLICATE' | 'CONFLICT'
  >('SUCCESS');
  const [resolution, setResolution] = useState<'PROCESSING' | 'SUCCEEDED' | 'FAILED'>('SUCCEEDED');
  const [evidence, setEvidence] = useState('');

  async function load() {
    setLoading(true);
    const [who, list] = await Promise.all([platformMe(), platformApi.refunds()]);
    if (who.ok) setIdentity(who.data);
    if (list.ok) {
      setRows(list.data);
      const refundId = new URLSearchParams(window.location.search).get('refundId');
      if (refundId && list.data.some((r) => r.refundId === refundId)) setSelected(refundId);
    } else setError(list.error.message);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function run(action: 'review' | 'approve' | 'reject' | 'submit' | 'resolve') {
    if (!selected) {
      setError('请选择退款单');
      return;
    }
    if (!password) {
      setError('敏感操作必须输入平台账号密码进行二次授权');
      return;
    }
    const selectedRefund = rows.find((r) => r.refundId === selected);
    const evidenceReady = selectedRefund?.authoritativeEvidenceAvailable === true;
    if ((action === 'submit' || action === 'resolve') && !evidenceReady) {
      setError('不可退款：该退款单缺少订单权威 Binding 与支付凭证，禁止提交或恢复 UNKNOWN。');
      return;
    }
    if (action === 'resolve' && !/^[a-f0-9]{64}$/.test(evidence.trim())) {
      setError('恢复 UNKNOWN 必须填写 64 位小写十六进制权威证据 SHA-256。');
      return;
    }
    setError('');
    setNotice('');
    let result;
    const expectedGeneration = selectedRefund?.generation;
    if (action === 'review') result = await platformApi.refundReview(selected, password);
    else if (action === 'approve')
      result = await platformApi.refundDecision(
        selected,
        'APPROVED',
        reasonCode,
        password,
        expectedGeneration,
      );
    else if (action === 'reject')
      result = await platformApi.refundDecision(
        selected,
        'REJECTED',
        reasonCode,
        password,
        expectedGeneration,
      );
    else if (action === 'submit')
      result = await platformApi.refundSubmit(selected, scenario, password, expectedGeneration);
    else
      result = await platformApi.refundResolveUnknown(
        selected,
        resolution,
        evidence.trim(),
        reasonCode,
        password,
        expectedGeneration,
      );
    if (result.ok) {
      setNotice(`${action} 已完成；generation=${result.data.generation}`);
      await load();
    } else setError(result.error.message);
    setPassword('');
  }

  const selectedRefund = rows.find((r) => r.refundId === selected);
  const evidenceReady = selectedRefund?.authoritativeEvidenceAvailable === true;
  const canDecide = hasPlatformPermission(identity, 'platform:refund:decide');
  const canSubmit = hasPlatformPermission(identity, 'platform:refund:submit') && evidenceReady;
  const canResolve =
    hasPlatformPermission(identity, 'platform:refund:resolve') &&
    evidenceReady &&
    /^[a-f0-9]{64}$/.test(evidence.trim());

  return (
    <div>
      <WorkspaceIntro
        eyebrow="交易与订单 · 退款"
        title="退款审核"
        lede="平台专属审批与 Mock 处理。商户端仅有申请与进度查看入口，无审批权限；真实 Provider 通道未接入。"
      />
      {error && <p className="alert alert-error">{error}</p>}
      {notice && <p className="alert alert-success">{notice}</p>}
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-head">
          <h2>敏感操作面板</h2>
        </div>
        <div className="card-body">
          <div className="form-grid">
            <label>
              退款单
              <select value={selected} onChange={(e) => setSelected(e.target.value)}>
                <option value="">请选择</option>
                {rows.map((r) => (
                  <option key={r.refundId} value={r.refundId}>
                    {r.refundId} · {r.status}
                  </option>
                ))}
              </select>
            </label>
            <label>
              二次授权密码
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入平台账号密码"
              />
            </label>
            <label>
              原因码
              <input value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} />
            </label>
            <label>
              Mock 场景
              <select
                value={scenario}
                onChange={(e) => setScenario(e.target.value as typeof scenario)}
              >
                <option>SUCCESS</option>
                <option>FAIL</option>
                <option>UNKNOWN</option>
                <option>DUPLICATE</option>
                <option>CONFLICT</option>
              </select>
            </label>
            <label>
              UNKNOWN 结果
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value as typeof resolution)}
              >
                <option>PROCESSING</option>
                <option>SUCCEEDED</option>
                <option>FAILED</option>
              </select>
            </label>
            <label>
              权威证据 SHA-256
              <input
                value={evidence}
                onChange={(e) => setEvidence(e.target.value)}
                placeholder="64 位小写十六进制"
              />
            </label>
          </div>
          <div className="filter-bar" style={{ marginTop: 14 }}>
            <button className="btn" disabled={!canDecide} onClick={() => void run('review')}>
              开始审核
            </button>
            <button className="btn" disabled={!canDecide} onClick={() => void run('approve')}>
              批准
            </button>
            <button
              className="btn btn-ghost"
              disabled={!canDecide}
              onClick={() => void run('reject')}
            >
              拒绝
            </button>
            <button className="btn" disabled={!canSubmit} onClick={() => void run('submit')}>
              提交 Mock 退款
            </button>
            <button className="btn" disabled={!canResolve} onClick={() => void run('resolve')}>
              恢复 UNKNOWN
            </button>
          </div>
          {selected && !evidenceReady && (
            <p className="alert alert-amber" style={{ marginTop: 12 }}>
              不可退款：所选退款单缺少订单权威 Binding 与支付凭证，提交与 UNKNOWN 恢复已禁用。
            </p>
          )}
          {selectedRefund?.statusHistory && selectedRefund.statusHistory.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <h3>状态历史</h3>
              <ul>
                {selectedRefund.statusHistory.map((h, i) => (
                  <li key={`${h.createdAt ?? ''}:${i}`}>
                    {h.createdAt ? new Date(h.createdAt).toLocaleString('zh-CN') : '—'} ·{' '}
                    {h.action ?? '状态变更'} · {h.reasonCode ?? '—'}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!canDecide && <p className="subtle">当前角色不具备敏感退款操作权限。</p>}
        </div>
      </div>
      <section className="card">
        <div className="card-head">
          <h2>全部退款</h2>
          <button className="btn btn-sm btn-ghost" onClick={() => void load()}>
            刷新
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>退款单</th>
                <th>金额</th>
                <th>状态</th>
                <th>权威凭证</th>
                <th>Provider</th>
                <th>Ledger</th>
                <th>代次</th>
                <th>时间</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.refundId}>
                  <td>
                    <code>{r.refundId}</code>
                  </td>
                  <td>
                    {Number(r.amountMinor) / 100} {r.currency}
                  </td>
                  <td>
                    <span className="badge badge-brand">{r.status}</span>
                  </td>
                  <td>
                    <span
                      className={`badge ${r.authoritativeEvidenceAvailable === true ? 'badge-mint' : 'badge-amber'}`}
                    >
                      {r.authoritativeEvidenceAvailable === true ? '具备' : '缺失 / 未知'}
                    </span>
                  </td>
                  <td>{r.providerStatus}</td>
                  <td>{r.ledgerStatus}</td>
                  <td>{r.generation}</td>
                  <td>{fmtDate(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && rows.length === 0 && (
            <p className="muted" style={{ padding: 16 }}>
              暂无退款记录。
            </p>
          )}
          {loading && (
            <p className="loading">
              <span className="spinner" /> 加载中…
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
