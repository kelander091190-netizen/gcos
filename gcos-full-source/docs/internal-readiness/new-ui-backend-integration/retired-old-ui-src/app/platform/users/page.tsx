'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  hasPlatformPermission,
  platformMe,
  type PlatformIdentity,
} from '../../../lib/platform-api';
import { AsyncError, AsyncLoading, AsyncEmpty } from '../../../components/async-state';
import { platformOpsApi, type PlatformUserView } from '../../../lib/ops-api';

const ROLES = ['PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_VIEWER'];

export default function PlatformUsersPage() {
  const [identity, setIdentity] = useState<PlatformIdentity | null>(null);
  const [rows, setRows] = useState<PlatformUserView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reason, setReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(await platformOpsApi.users());
    } catch (e) {
      setError(e instanceof Error ? e.message : '平台用户加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const who = await platformMe();
      if (!active) return;
      if (who.ok) setIdentity(who.data);
      await load();
    })();
    return () => {
      active = false;
    };
  }, [load]);

  // UI mirror only. PlatformGuard + RequirePlatform re-check the permission
  // bit on every request; hiding a button here is NOT an authorization control.
  const canMutate = hasPlatformPermission(identity, 'platform:role:manage');

  async function change(id: string, kind: 'status' | 'role', value: string): Promise<void> {
    const text = (reason[id] ?? '').trim();
    if (text.length < 3) {
      setError('请填写至少 3 个字符的变更理由');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (kind === 'status') {
        await platformOpsApi.changeUserStatus(id, value as 'ACTIVE' | 'SUSPENDED', text);
      } else {
        await platformOpsApi.changeUserRole(id, value, text);
      }
      setReason((prev) => ({ ...prev, [id]: '' }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '变更失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="ui-page-head">
        <div>
          <h1>平台用户</h1>
          <p className="muted">
            OWNER-only 最小变更 · 最后一个活跃 OWNER 不可撤销 · 默认 env 门控 fail-closed 403
          </p>
        </div>
        <button className="btn btn-outline btn-sm" type="button" onClick={() => void load()}>
          刷新
        </button>
      </div>
      {error && <AsyncError message={error} onRetry={() => void load()} />}
      <p className="muted">
        操作由服务端权限校验（PlatformGuard + platform:role:manage），界面仅按当前
        identity.permissions 隐藏按钮；隐藏不构成授权，越权请求由服务端 403 拒绝。
      </p>
      {!canMutate && (
        <p className="alert alert-amber">
          当前身份无 platform:role:manage 权限（角色 {identity?.role ?? '未知'}），列表为只读。
        </p>
      )}
      {loading ? (
        <AsyncLoading label="用户加载中…" />
      ) : rows.length === 0 ? (
        <AsyncEmpty message="暂无平台用户" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>用户</th>
                <th>邮箱</th>
                <th>角色</th>
                <th>状态</th>
                <th>变更理由</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td>
                    {u.displayName}
                    <br />
                    <code>{u.id}</code>
                  </td>
                  <td>{u.email}</td>
                  <td>{u.role}</td>
                  <td>{u.status}</td>
                  <td>
                    <input
                      value={reason[u.id] ?? ''}
                      disabled={!canMutate}
                      onChange={(e) => setReason((prev) => ({ ...prev, [u.id]: e.target.value }))}
                      placeholder="变更理由"
                    />
                  </td>
                  <td>
                    {canMutate && (
                      <div className="row-actions">
                        <button
                          className="btn btn-sm"
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void change(
                              u.id,
                              'status',
                              u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                            )
                          }
                        >
                          {u.status === 'ACTIVE' ? '停用' : '启用'}
                        </button>
                        <select
                          aria-label={`变更 ${u.id} 角色`}
                          value={u.role}
                          disabled={busy}
                          onChange={(e) => void change(u.id, 'role', e.target.value)}
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
