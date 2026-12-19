'use client';

import { useEffect, useMemo, useState } from 'react';
import { platformApi, fmtDate, type AuditRow } from '../../../lib/platform-api';
import { WorkspaceIntro, WorkspaceOverview } from '../../../components/workspace-ui';
import {
  EMPTY_AUDIT_FILTERS,
  filterAuditRows,
  type AuditFilters,
} from '../../../lib/audit-filters';

export default function PlatformAuditPage() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_AUDIT_FILTERS);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [requestId, setRequestId] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      const r = await platformApi.audit(200);
      if (!active) return;
      if (r.ok) {
        setRows(r.data);
        setRequestId(r.request_id);
        setError('');
      } else setError(r.error.message);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const visible = useMemo(() => filterAuditRows(rows, filters), [rows, filters]);
  const activeFilters = Boolean(filters.actor || filters.target || filters.action);

  return (
    <div>
      <WorkspaceIntro
        eyebrow="安全与治理 · 审计"
        title="审计日志"
        lede="仅记录操作者、类型、对象、原因与结果，不含任何密码、Token 或访问凭证。日志为追加式，平台接口无法修改或删除。"
      />
      {!loading && !error && (
        <WorkspaceOverview
          items={[
            {
              label: '本次加载',
              value: rows.length,
              sub: '最多 200 条（服务端上限）',
              tone: 'brand',
            },
            {
              label: '当前可见',
              value: visible.length,
              sub: activeFilters ? '已应用过滤' : '未过滤',
              tone: 'blue',
            },
          ]}
        />
      )}
      {requestId && (
        <p className="subtle">
          本次查询 Request ID：<code>{requestId}</code>
        </p>
      )}
      {error && <div className="alert alert-error">{error}</div>}

      <div className="card" style={{ marginTop: 12 }}>
        <div className="card-head">
          <h2>过滤</h2>
          <button
            className="btn btn-outline btn-sm"
            type="button"
            disabled={!activeFilters}
            onClick={() => setFilters(EMPTY_AUDIT_FILTERS)}
          >
            清空过滤
          </button>
        </div>
        <div
          className="field-row"
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}
        >
          <label>
            操作者
            <input
              aria-label="按操作者过滤"
              value={filters.actor}
              onChange={(e) => setFilters((prev) => ({ ...prev, actor: e.target.value }))}
              placeholder="actor_user_id"
            />
          </label>
          <label>
            对象
            <input
              aria-label="按对象过滤"
              value={filters.target}
              onChange={(e) => setFilters((prev) => ({ ...prev, target: e.target.value }))}
              placeholder="target_id"
            />
          </label>
          <label>
            操作类型
            <input
              aria-label="按操作类型过滤"
              value={filters.action}
              onChange={(e) => setFilters((prev) => ({ ...prev, action: e.target.value }))}
              placeholder="action_type"
            />
          </label>
        </div>
      </div>

      {loading ? (
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      ) : (
        <>
          <p className="subtle" style={{ marginTop: 12 }}>
            显示 {visible.length} / {rows.length} 条
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>操作者</th>
                  <th>角色</th>
                  <th>操作类型</th>
                  <th>对象</th>
                  <th>对象 ID</th>
                  <th>原因</th>
                  <th>结果</th>
                  <th>时间</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <code>{a.actor_user_id}</code>
                    </td>
                    <td>{a.actor_role}</td>
                    <td>{a.action_type}</td>
                    <td>{a.target_type}</td>
                    <td>
                      <code>{a.target_id || '—'}</code>
                    </td>
                    <td>{a.reason || '—'}</td>
                    <td>{a.result}</td>
                    <td>{fmtDate(a.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visible.length === 0 && (
            <p className="muted" style={{ padding: 16 }}>
              没有匹配的审计记录。
            </p>
          )}
        </>
      )}
    </div>
  );
}
