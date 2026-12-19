'use client';

import { useCallback, useEffect, useState } from 'react';
import { platformMe, type PlatformIdentity } from '../../../lib/platform-api';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import { platformOpsApi, type SystemSettingView } from '../../../lib/ops-api';

export default function PlatformSettingsPage() {
  const [identity, setIdentity] = useState<PlatformIdentity | null>(null);
  const [rows, setRows] = useState<SystemSettingView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [reason, setReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const settings = await platformOpsApi.settings();
      setRows(settings);
      setDraft(Object.fromEntries(settings.map((s) => [s.key, s.value])));
    } catch (e) {
      setError(e instanceof Error ? e.message : '配置加载失败');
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

  const isOwner = identity?.role === 'PLATFORM_OWNER';

  async function save(key: string): Promise<void> {
    const text = (reason[key] ?? '').trim();
    if (text.length < 3) {
      setError('请填写至少 3 个字符的变更理由');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await platformOpsApi.setSetting(key, draft[key] ?? '', text);
      setReason((prev) => ({ ...prev, [key]: '' }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : '配置写入失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="ui-page-head">
        <div>
          <h1>系统配置</h1>
          <p className="muted">
            OWNER-only · 敏感键（password/secret/token/credential/api_key）拒绝 · 默认 env 门控
            fail-closed 403
          </p>
        </div>
        <button className="btn btn-outline btn-sm" type="button" onClick={() => void load()}>
          刷新
        </button>
      </div>
      {error && <AsyncError message={error} onRetry={() => void load()} />}
      {!isOwner && (
        <p className="alert alert-amber">当前角色无配置写入权限；变更将被服务端拒绝。</p>
      )}
      {loading ? (
        <AsyncLoading label="配置加载中…" />
      ) : rows.length === 0 ? (
        <AsyncEmpty message="暂无配置" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>配置键</th>
                <th>值</th>
                <th>变更理由</th>
                <th>更新时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.key}>
                  <td>
                    <code>{s.key}</code>
                  </td>
                  <td>
                    <input
                      value={draft[s.key] ?? ''}
                      disabled={!isOwner}
                      onChange={(e) => setDraft((prev) => ({ ...prev, [s.key]: e.target.value }))}
                    />
                  </td>
                  <td>
                    <input
                      value={reason[s.key] ?? ''}
                      disabled={!isOwner}
                      onChange={(e) => setReason((prev) => ({ ...prev, [s.key]: e.target.value }))}
                      placeholder="变更理由"
                    />
                  </td>
                  <td>{new Date(s.updatedAt).toLocaleString('zh-CN')}</td>
                  <td>
                    {isOwner && (
                      <button
                        className="btn btn-sm btn-primary"
                        type="button"
                        disabled={busy}
                        onClick={() => void save(s.key)}
                      >
                        保存
                      </button>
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
