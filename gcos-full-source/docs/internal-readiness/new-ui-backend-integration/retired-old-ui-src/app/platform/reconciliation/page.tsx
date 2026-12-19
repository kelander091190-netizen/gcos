'use client';

import { WorkspaceIntro } from '../../../components/workspace-ui';

import { useCallback, useEffect, useState } from 'react';
import { AsyncError } from '../../../components/async-state';
import {
  FACT_MODE_LABEL,
  FACT_MODE_ORDER,
  factModeLabel,
  type FactMode,
} from '../../../lib/fact-mode-label';
import {
  fetchFinancialObservation,
  fetchReconciliation,
  type ObservationResponse,
  type ReconciliationResponse,
} from '../../../lib/reconciliation-api';

export default function PlatformReconciliationPage() {
  const [reconciliation, setReconciliation] = useState<ReconciliationResponse | null>(null);
  const [observation, setObservation] = useState<ObservationResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [cases, rows] = await Promise.all([fetchReconciliation(), fetchFinancialObservation()]);
      if (!cases.ok) {
        setError(`对账数据：${cases.error.message}`);
        return;
      }
      if (!rows.ok) {
        setError(`资金观察：${rows.error.message}`);
        return;
      }
      setReconciliation(cases.data);
      setObservation(rows.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法连接服务');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function badge(mode: FactMode) {
    return <span className="badge badge-brand">{factModeLabel(mode)}</span>;
  }

  if (error)
    return (
      <div>
        <WorkspaceIntro eyebrow="财务与资金观察" title="对账工作台（只读）" />
        <AsyncError message={error} onRetry={() => void load()} />
      </div>
    );
  if (loading || !reconciliation || !observation)
    return (
      <p className="loading">
        <span className="spinner" /> 加载中…
      </p>
    );

  return (
    <div>
      <WorkspaceIntro
        eyebrow="财务与资金观察"
        title="对账工作台（只读）"
        lede="仅展示观察记录与比对事实，不提供变更入口；每条记录标注事实来源，平台不修改业务库。"
      />
      <div className="alert alert-amber">
        本页仅展示观察记录与比对事实，不提供任何变更入口。每条记录都带有事实标签；标签含义如下：
        {FACT_MODE_ORDER.map((mode) => (
          <span key={mode} style={{ marginLeft: 8 }}>
            {mode} = {FACT_MODE_LABEL[mode]}
          </span>
        ))}
      </div>

      <div className="metric-grid">
        <div className="metric-card">
          <div className="metric-label">观察记录</div>
          <div className="metric-value">{observation.rows.length}</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">比对条目</div>
          <div className="metric-value">{reconciliation.cases.length}</div>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>观察记录</h2>
          <span>整组标签：{badge(observation.factMode)}</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>记录 ID</th>
                <th>账户代码</th>
                <th>来源事件</th>
                <th>币种</th>
                <th>观察时间</th>
                <th>事实标签</th>
              </tr>
            </thead>
            <tbody>
              {observation.rows.map((row) => (
                <tr key={row.observationId}>
                  <td>
                    <code>{row.observationId}</code>
                  </td>
                  <td>{row.accountCode}</td>
                  <td>
                    <code>{row.sourceEventId}</code>
                  </td>
                  <td>{row.currency ?? '—'}</td>
                  <td>{row.observedAt}</td>
                  <td>{badge(row.factMode)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {observation.rows.length === 0 && (
            <p className="muted" style={{ padding: 16 }}>
              暂无可用的观察记录。
            </p>
          )}
        </div>
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <div className="card-head">
          <h2>比对条目</h2>
          <span>整组标签：{badge(reconciliation.factMode)}</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>条目 ID</th>
                <th>来源事件</th>
                <th>原因代码</th>
                <th>币种</th>
                <th>事实标签</th>
              </tr>
            </thead>
            <tbody>
              {reconciliation.cases.map((item) => (
                <tr key={item.caseId}>
                  <td>
                    <code>{item.caseId}</code>
                  </td>
                  <td>{item.sourceEventId ? <code>{item.sourceEventId}</code> : '—'}</td>
                  <td>{item.reasonCode}</td>
                  <td>{item.currency}</td>
                  <td>{badge(item.factMode)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {reconciliation.cases.length === 0 && (
            <p className="muted" style={{ padding: 16 }}>
              暂无可用的比对条目。
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
