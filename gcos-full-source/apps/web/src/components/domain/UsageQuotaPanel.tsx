'use client';

/**
 * USAGE-002 额度、警告与超额 —— 前端只读展示面板。
 *
 * 接线契约：GET /merchant/usage/quota
 *   operationId = merchantUsageQuota（usage.controller.ts:42）
 *   查询参数：metric（[a-z0-9_.:-]{1,64}）、from/to（ISO-8601）、limit（非负整数字符串，必填）
 *   返回 QuotaDecision：{ state: 'OK'|'WARNING'|'EXCEEDED', used, limit, threshold }
 *
 * 硬性约束（与 UsageStatementPanel 同口径）：
 *  1. 只读判定，不收费、不开票、不产生任何资金动作；monetaryEffect 无。
 *  2. 只展示服务端返回的 used/limit/state，前端不重新计算 quota 判定，只做可视化。
 *  3. from/to/limit 无效时不发起请求；所有值来自服务端，不伪造。
 */
import { useEffect, useState } from 'react';
import { Card, CardHeader, CardBody, Badge } from '@/components/ui/primitives';
import { ResourceState } from '@/components/ui/ResourceState';
import { useApiDetail } from '@/lib/use-api-list';
import { API_PATHS } from '@/lib/api-client';

type QuotaDecision = {
  state?: 'OK' | 'WARNING' | 'EXCEEDED' | string;
  used?: number;
  limit?: number;
  threshold?: number;
};

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function stateTone(state?: string): 'green' | 'amber' | 'red' | 'slate' {
  if (state === 'OK') return 'green';
  if (state === 'WARNING') return 'amber';
  if (state === 'EXCEEDED') return 'red';
  return 'slate';
}

export function UsageQuotaPanel() {
  // 挂载后设定默认窗口（当月）与默认 metric/limit，避免 SSR/CSR 水合不一致。
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [metric, setMetric] = useState('api_requests');
  const [limit, setLimit] = useState('1000');

  useEffect(() => {
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
    setFrom(isoDate(monthStart));
    setTo(isoDate(monthEnd));
  }, []);

  const metricOk = /^[a-z0-9_.:-]{1,64}$/.test(metric);
  const limitOk = /^[0-9]{1,12}$/.test(limit);
  const rangeOk = from.length > 0 && to.length > 0 && from < to;
  const valid = metricOk && limitOk && rangeOk;

  const query = new URLSearchParams({
    metric,
    from: `${from}T00:00:00.000Z`,
    to: `${to}T23:59:59.999Z`,
    limit,
  });
  const path = valid ? `${API_PATHS.usage.merchant_usage_quota_get}?${query.toString()}` : null;
  const quota = useApiDetail<QuotaDecision>(path);

  const pct =
    typeof quota.data?.used === 'number' && typeof quota.data?.limit === 'number' && quota.data.limit > 0
      ? Math.min(100, Math.round((quota.data.used / quota.data.limit) * 100))
      : 0;

  return (
    <Card className="max-w-3xl">
      <CardHeader
        title="额度、警告与超额（quota）"
        desc="GET /merchant/usage/quota · 服务端只读判定，前端不参与额度计算"
        action={<Badge tone={stateTone(quota.data?.state)}>{quota.data?.state ?? 'UNKNOWN'}</Badge>}
      />
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
          <Badge tone="amber">NOT_PRICED</Badge>
          <span className="text-[12px] text-amber-800">
            额度判定仅为用量观察，不收费、不开票，超额不产生任何扣款；真实计费属 BLOCKED（资金授权）。
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-[160px] flex-col gap-1">
            <span className="text-[11px] text-slate-500">指标（metric）</span>
            <input
              value={metric}
              onChange={(e) => setMetric(e.target.value)}
              className="h-10 rounded-lg border border-surface-line px-3 text-sm font-mono"
              placeholder="api_requests"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-500">起始（UTC）</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 rounded-lg border border-surface-line px-3 text-sm" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-500">结束（UTC）</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-10 rounded-lg border border-surface-line px-3 text-sm" />
          </label>
          <label className="flex w-[120px] flex-col gap-1">
            <span className="text-[11px] text-slate-500">额度（limit）</span>
            <input value={limit} onChange={(e) => setLimit(e.target.value)} inputMode="numeric" className="h-10 rounded-lg border border-surface-line px-3 text-sm tabular-nums" />
          </label>
        </div>
        {!valid && (
          <div className="text-[12px] text-up">
            metric 需匹配 [a-z0-9_.:-] 1-64 位、limit 需为非负整数、起始日期须早于结束日期；修正后才查询服务端。
          </div>
        )}

        <ResourceState
          status={valid ? quota.status : 'empty'}
          error={quota.error}
          requestId={quota.requestId ?? undefined}
          onRetry={quota.reload}
          emptyLabel={valid ? '服务端未返回额度判定' : '请填写合法的 metric / limit / 日期窗口'}
        >
          <div className="space-y-3 rounded-lg border border-surface-line p-4 text-[12px]">
            <div className="flex justify-between border-b border-surface-line/60 pb-2">
              <span className="font-mono text-[11px] text-slate-500">state</span>
              <span><Badge tone={stateTone(quota.data?.state)}>{quota.data?.state ?? '—'}</Badge></span>
            </div>
            <div className="flex justify-between border-b border-surface-line/60 pb-2">
              <span className="font-mono text-[11px] text-slate-500">used / limit</span>
              <span className="font-mono tabular-nums text-ink">
                {quota.data?.used ?? '—'} / {quota.data?.limit ?? '—'}
              </span>
            </div>
            <div className="flex justify-between border-b border-surface-line/60 pb-2">
              <span className="font-mono text-[11px] text-slate-500">threshold</span>
              <span className="font-mono tabular-nums text-ink">{quota.data?.threshold ?? '—'}</span>
            </div>
            <div>
              <div className="mb-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full ${
                    quota.data?.state === 'EXCEEDED'
                      ? 'bg-up'
                      : quota.data?.state === 'WARNING'
                        ? 'bg-amber-500'
                        : 'bg-brand-500'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="text-[11px] text-slate-400">用量占比（前端仅按服务端 used/limit 做宽度可视化，不改变判定结果） {pct}%</div>
            </div>
          </div>
        </ResourceState>
        <div className="text-[11px] leading-5 text-slate-400">
          事实来源：apps/api/src/unified/usage.controller.ts（merchantUsageQuota）。state 由服务端裁决，
          前端只展示；不收费、不开票、不生成发票。
        </div>
      </CardBody>
    </Card>
  );
}
