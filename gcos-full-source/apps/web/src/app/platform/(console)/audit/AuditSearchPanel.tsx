'use client';

/**
 * SEC-005 — platform audit search over the real unified API.
 * Replaces the static demo rows previously rendered by SimpleTablePageView.
 * No fake events, no client-derived tenant/scope; backend RLS + frozen
 * platform:audit:read bit decide visibility.
 */
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Badge, Button, Card, CardBody } from '@/components/ui/primitives';
import { apiGet, DEMO_MODE } from '@/lib/api-client';
import { describeError } from '@/lib/errors';
import { AUDIT_SOURCE_IDS, buildAuditSearchPath } from './audit-search-path';

interface AuditRecord {
  source: string;
  id: string;
  tenantId: string | null;
  actorScope: string;
  actorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  result: string | null;
  reason: string | null;
  requestId: string | null;
  occurredAt: string;
}

type Status = 'loading' | 'ready' | 'error';

function formatOccurredAt(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function AuditSearchPanel() {
  const [status, setStatus] = useState<Status>(DEMO_MODE ? 'ready' : 'loading');
  const [rows, setRows] = useState<AuditRecord[]>([]);
  const [error, setError] = useState<{ code: string; message: string; requestId: string } | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [source, setSource] = useState<string>('ALL');
  const [action, setAction] = useState('');
  const [cursor, setCursor] = useState<{ at: string; id: string } | null>(null);
  const [nonce, setNonce] = useState(0);

  const load = useCallback(async () => {
    if (DEMO_MODE) {
      setRows([]);
      setStatus('ready');
      return;
    }
    setStatus('loading');
    const res = await apiGet<{ data: AuditRecord[] }>(
      buildAuditSearchPath({
        sources: source === 'ALL' ? undefined : [source],
        action: action.trim() || undefined,
        limit: 50,
        cursorAt: cursor?.at,
        cursorId: cursor?.id,
      }),
    );
    if (!res.ok) {
      setError({
        code: res.error.code,
        message: describeError(res.error.code, res.error.message).message,
        requestId: res.error.request_id,
      });
      setStatus('error');
      return;
    }
    setRows(res.data?.data ?? []);
    setRequestId(res.request_id);
    setError(null);
    setStatus('ready');
  }, [action, cursor, source]);

  useEffect(() => {
    void load();
  }, [load, nonce]);

  const last = rows.at(-1);

  return (
    <Card>
      <CardBody>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-[11px] text-slate-500">
            来源
            <select
              value={source}
              onChange={(e) => { setSource(e.target.value); setCursor(null); }}
              className="ml-2 rounded-lg border border-surface-line px-2 py-1 text-[12px]"
              data-testid="audit-source-filter"
            >
              <option value="ALL">全部（已授权来源）</option>
              {AUDIT_SOURCE_IDS.map((id) => <option key={id} value={id}>{id}</option>)}
            </select>
          </label>
          <label className="text-[11px] text-slate-500">
            动作
            <input
              value={action}
              onChange={(e) => { setAction(e.target.value); setCursor(null); }}
              placeholder="action 前缀/通配符"
              className="ml-2 rounded-lg border border-surface-line px-2 py-1 text-[12px]"
              data-testid="audit-action-filter"
            />
          </label>
          <Button variant="secondary" size="sm" onClick={() => setNonce((n) => n + 1)} data-testid="audit-reload">
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> 刷新
          </Button>
          {cursor && (
            <Button variant="secondary" size="sm" onClick={() => setCursor(null)}>回到第一页</Button>
          )}
        </div>

        {status === 'loading' && <div className="mt-4 text-[12px] text-slate-500" role="status">正在读取服务端审计记录…</div>}
        {status === 'error' && error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-[12px] text-red-700" role="alert">
            <AlertTriangle className="mr-1.5 inline h-3.5 w-3.5" />
            {error.code}: {error.message} · request_id: {error.requestId}
          </div>
        )}
        {status === 'ready' && rows.length === 0 && (
          <p className="mt-4 text-[12px] text-slate-500" data-testid="audit-empty">
            {DEMO_MODE ? '演示模式未连接运行态接口，不展示示例审计记录。' : '服务端暂无可访问的审计记录（不代表无事件）。'}
          </p>
        )}
        {status === 'ready' && rows.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-[11.5px]" data-testid="audit-rows">
              <thead className="text-slate-400">
                <tr><th className="py-2">时间</th><th>来源</th><th>操作者</th><th>动作</th><th>资源</th><th>结果</th></tr>
              </thead>
              <tbody className="divide-y divide-surface-line">
                {rows.map((row) => (
                  <tr key={`${row.source}:${row.id}`}>
                    <td className="py-2 whitespace-nowrap">{formatOccurredAt(row.occurredAt)}</td>
                    <td className="font-mono">{row.source}</td>
                    <td>{row.actorScope}:{row.actorId ?? '—'}</td>
                    <td className="font-mono">{row.action}</td>
                    <td>{row.targetType ?? '—'}:{row.targetId ?? '—'}</td>
                    <td><Badge tone="slate">{row.result ?? '—'}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {last && (
              <div className="mt-3 flex justify-end">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setCursor({ at: last.occurredAt, id: last.id })}
                  data-testid="audit-next-page"
                >
                  下一页（keyset）
                </Button>
              </div>
            )}
          </div>
        )}
        <p className="mt-4 text-[10.5px] text-slate-400">
          真实接口 · GET /platform/ops/audit/search · request_id: {requestId ?? '—'}
        </p>
      </CardBody>
    </Card>
  );
}

export default AuditSearchPanel;
