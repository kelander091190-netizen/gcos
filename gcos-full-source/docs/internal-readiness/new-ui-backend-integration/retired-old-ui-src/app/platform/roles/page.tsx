'use client';

import { useCallback, useEffect, useState } from 'react';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import { platformOpsApi, type PlatformRoleView } from '../../../lib/ops-api';

export default function PlatformRolesPage() {
  const [rows, setRows] = useState<PlatformRoleView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(await platformOpsApi.roles());
    } catch (e) {
      setError(e instanceof Error ? e.message : '角色列表加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <div className="ui-page-head">
        <div>
          <h1>平台角色</h1>
          <p className="muted">
            展示数据库当前角色权限位（gcos_platform_role_permissions）；本模块为只读视图，不新增权限位
          </p>
        </div>
        <button className="btn btn-outline btn-sm" type="button" onClick={() => void load()}>
          刷新
        </button>
      </div>
      {error && <AsyncError message={error} onRetry={() => void load()} />}
      {loading ? (
        <AsyncLoading label="角色加载中…" />
      ) : rows.length === 0 ? (
        <AsyncEmpty message="暂无角色" />
      ) : (
        <div className="stack">
          {rows.map((r) => (
            <div className="card" key={r.name}>
              <div className="card-head">
                <strong>{r.label}</strong>
                <span className="badge badge-brand">{r.name}</span>
              </div>
              <div className="card-body">
                <p className="ui-cell-sub">{r.permissions.join(' · ')}</p>
                {r.canManage && (
                  <p className="muted">该角色可执行平台用户/配置的最小变更（仍受 env 门控）。</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
