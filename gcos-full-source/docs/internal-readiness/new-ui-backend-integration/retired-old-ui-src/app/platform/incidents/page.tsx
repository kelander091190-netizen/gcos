'use client';

import { useCallback, useEffect, useState } from 'react';
import { platformApi, type PlatformIncident } from '../../../lib/platform-api';
import { WorkspaceIntro, WorkspaceEmpty } from '../../../components/workspace-ui';

const STATE_LABEL: Record<string, string> = {
  DETECTED: '已发现',
  ACKNOWLEDGED: '已确认',
  INVESTIGATING: '排查中',
  MITIGATING: '缓解中',
  RESOLVED: '已解决',
  POSTMORTEM: '复盘中',
  CLOSED: '已关闭',
};

const ALLOWED_NEXT: Record<string, string[]> = {
  DETECTED: ['ACKNOWLEDGED'],
  ACKNOWLEDGED: ['INVESTIGATING'],
  INVESTIGATING: ['MITIGATING'],
  MITIGATING: ['RESOLVED'],
  RESOLVED: ['POSTMORTEM'],
  POSTMORTEM: ['CLOSED'],
  CLOSED: [],
};

const SLA_LABEL: Record<string, string> = {
  WITHIN_TARGET: '目标内',
  RESPONSE_BREACHED: '响应超时',
  RESOLUTION_BREACHED: '解决超时',
  CLOSED: '已关闭',
};

function fmt(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = Date.parse(value);
  return Number.isFinite(parsed)
    ? new Date(parsed).toLocaleString('zh-CN', { hour12: false })
    : value;
}

/**
 * Platform incident workbench backed by /platform/ops/incidents.
 *
 * Each row carries a server-derived SLA state computed from the append-only
 * event log, so a breach stays visible after a restart. Writes are limited to
 * PLATFORM_OWNER / PLATFORM_ADMIN by the API; the UI mirrors that rule but the
 * server remains the authority.
 */
export default function PlatformIncidentsPage() {
  const [rows, setRows] = useState<PlatformIncident[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState('');
  const [severity, setSeverity] = useState<'SEV1' | 'SEV2' | 'SEV3' | 'SEV4'>('SEV3');

  const reload = useCallback(async () => {
    const result = await platformApi.incidents(50);
    if (result.ok) {
      setRows(result.data);
      setError('');
    } else {
      setError(result.error.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function create() {
    if (title.trim().length < 2) {
      setError('标题至少 2 个字符');
      return;
    }
    setBusy(true);
    const result = await platformApi.createIncident({ title: title.trim(), severity });
    if (result.ok) {
      setTitle('');
      await reload();
    } else {
      setError(result.error.message);
    }
    setBusy(false);
  }

  async function advance(id: string, to: string) {
    setBusy(true);
    const result = await platformApi.transitionIncident(id, to, `UI_${to}`);
    if (result.ok) await reload();
    else setError(result.error.message);
    setBusy(false);
  }

  return (
    <div>
      <WorkspaceIntro
        eyebrow="运维与可靠性"
        title="事故与 SLA"
        lede="事故状态机与 SLA 由 PostgreSQL 中的事故事件日志派生；此页不代替真实值班流程，也不会触发任何外部通知。"
        actions={
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => {
              setLoading(true);
              void reload();
            }}
          >
            刷新
          </button>
        }
      />

      {error ? (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      ) : null}

      <section className="card">
        <h2 className="card-title">登记事故</h2>
        <div className="form-row">
          <label>
            标题
            <input
              value={title}
              maxLength={160}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="例如：对账 worker 停止推进"
            />
          </label>
          <label>
            等级
            <select
              value={severity}
              onChange={(event) => setSeverity(event.target.value as typeof severity)}
            >
              <option value="SEV1">SEV1</option>
              <option value="SEV2">SEV2</option>
              <option value="SEV3">SEV3</option>
              <option value="SEV4">SEV4</option>
            </select>
          </label>
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy}
            onClick={() => void create()}
          >
            登记
          </button>
        </div>
        <p className="muted">
          默认 SLA：SEV1 响应 15 分钟 / 解决 240 分钟；SEV2 60 / 480；SEV3 240 / 1440；SEV4 480 /
          2880。
        </p>
      </section>

      {loading ? (
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      ) : rows.length === 0 ? (
        <WorkspaceEmpty
          title="当前没有事故记录"
          description="登记一条事故后，SLA 状态会由此派生。"
        />
      ) : (
        <section className="card">
          <h2 className="card-title">事故列表</h2>
          <table className="data-table">
            <thead>
              <tr>
                <th>标题</th>
                <th>等级</th>
                <th>状态</th>
                <th>SLA</th>
                <th>升级</th>
                <th>响应截止</th>
                <th>解决截止</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.incident.id}>
                  <td>{row.incident.title}</td>
                  <td>{row.incident.severity}</td>
                  <td>{STATE_LABEL[row.incident.state] ?? row.incident.state}</td>
                  <td>
                    <span
                      className={row.sla?.breached ? 'badge badge-danger' : 'badge badge-neutral'}
                    >
                      {row.sla ? (SLA_LABEL[row.sla.state] ?? row.sla.state) : '—'}
                    </span>
                  </td>
                  <td>{row.escalation}</td>
                  <td>{fmt(row.sla?.responseDueAt)}</td>
                  <td>{fmt(row.sla?.resolutionDueAt)}</td>
                  <td>
                    {(ALLOWED_NEXT[row.incident.state] ?? []).length === 0 ? (
                      <span className="muted">终态</span>
                    ) : (
                      (ALLOWED_NEXT[row.incident.state] ?? []).map((next) => (
                        <button
                          key={next}
                          className="btn btn-outline btn-sm"
                          type="button"
                          disabled={busy}
                          onClick={() => void advance(row.incident.id, next)}
                        >
                          {STATE_LABEL[next] ?? next}
                        </button>
                      ))
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
