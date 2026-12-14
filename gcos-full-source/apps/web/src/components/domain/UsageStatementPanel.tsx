'use client';

/**
 * Phase36 BILLING_HISTORY 接线口径（team-lead 决策 2026-12-13）：
 *   只接为「用量对账单 / unpriced statement」，绝不命名为账单或支付历史。
 *
 * 接线契约：GET /merchant/usage/bill
 *   operationId = merchantUsageBill（usage.controller.ts:58）
 *   返回 UsageBill：{ tenantId, from, to, unitsByMetric, chargeStatus:'NOT_PRICED',
 *                     monetaryEffect:'NONE', mode:'INTERNAL_SIMULATION' }
 *
 * 硬性约束：
 *  1. 该端点无价格、无货币效果、不开票、不扣款；前端不展示任何金额、不推断扣费。
 *  2. 只展示服务端返回的用量单位（unitsByMetric）与事实标记，中文标签明确「不收费/不开票」。
 *  3. from/to 为查询窗口参数，默认当前月份，用户可调整；from 必须早于 to，否则本组件不发起请求。
 */
import { useEffect, useState } from 'react';
import { Card, CardHeader, CardBody, Badge } from '@/components/ui/primitives';
import { ResourceState } from '@/components/ui/ResourceState';
import { CapabilityBadge } from '@/components/ui/Capability';
import { useApiDetail } from '@/lib/use-api-list';
import { API_PATHS } from '@/lib/api-client';

type UsageBill = {
  tenantId?: string;
  from?: string;
  to?: string;
  unitsByMetric?: Record<string, number>;
  chargeStatus?: string;
  monetaryEffect?: string;
  mode?: string;
};

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function UsageStatementPanel() {
  // 初始为空，挂载后按当前月份设置查询窗口，避免 SSR/CSR 水合不一致。
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [metrics, setMetrics] = useState('');

  useEffect(() => {
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
    setFrom(isoDate(monthStart));
    setTo(isoDate(monthEnd));
  }, []);

  const valid = from.length > 0 && to.length > 0 && from < to;
  const query = new URLSearchParams({
    from: `${from}T00:00:00.000Z`,
    to: `${to}T23:59:59.999Z`,
  });
  if (metrics.trim()) query.set('metrics', metrics.trim());
  const path = valid
    ? `${API_PATHS.usage.merchant_usage_bill_get}?${query.toString()}`
    : null;

  const bill = useApiDetail<UsageBill>(path);

  const units = bill.data?.unitsByMetric ?? {};
  const unitEntries = Object.entries(units);

  return (
    <Card className="max-w-3xl">
      <CardHeader
        title="用量对账单（unpriced statement）"
        desc="GET /merchant/usage/bill · 服务端无价格的最小用量单位汇总"
        action={<CapabilityBadge cap="BILLING_HISTORY" />}
      />
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
          <Badge tone="amber">INTERNAL_SIMULATION</Badge>
          <Badge tone="slate">NOT_PRICED</Badge>
          <Badge tone="slate">monetaryEffect: NONE</Badge>
          <span className="text-[12px] text-amber-800">
            这是对账性质的用量单位汇总，不收费、不开票、不是账单或支付历史，也不代表任何扣款已发生。
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-500">起始日期（UTC）</span>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="h-10 rounded-lg border border-surface-line px-3 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-500">结束日期（UTC）</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="h-10 rounded-lg border border-surface-line px-3 text-sm"
            />
          </label>
          <label className="flex min-w-[180px] flex-1 flex-col gap-1">
            <span className="text-[11px] text-slate-500">指标过滤（可选，逗号分隔）</span>
            <input
              value={metrics}
              onChange={(e) => setMetrics(e.target.value)}
              placeholder="例如 FILE_STORAGE_MB"
              className="h-10 rounded-lg border border-surface-line px-3 text-sm"
            />
          </label>
        </div>
        {!valid && (
          <div className="text-[12px] text-up">起始日期必须早于结束日期；修正后才查询服务端。</div>
        )}

        <ResourceState
          status={valid ? bill.status : 'empty'}
          error={bill.error}
          requestId={bill.requestId ?? undefined}
          onRetry={bill.reload}
          emptyLabel={
            valid
              ? '该窗口服务端未返回用量单位（不代表无用量，以服务端为准）'
              : '请设置有效的查询窗口'
          }
        >
          <div className="space-y-2 rounded-lg border border-surface-line p-4 text-[12px]">
            <div className="flex justify-between border-b border-surface-line/60 pb-2">
              <span className="font-mono text-[11px] text-slate-500">tenantId</span>
              <span className="font-mono text-ink">{bill.data?.tenantId ?? '—'}</span>
            </div>
            <div className="flex justify-between border-b border-surface-line/60 pb-2">
              <span className="font-mono text-[11px] text-slate-500">from / to</span>
              <span className="font-mono text-ink">
                {bill.data?.from ?? '—'} ~ {bill.data?.to ?? '—'}
              </span>
            </div>
            <div className="flex justify-between border-b border-surface-line/60 pb-2">
              <span className="font-mono text-[11px] text-slate-500">chargeStatus</span>
              <span className="text-ink">{bill.data?.chargeStatus ?? '—'}</span>
            </div>
            <div className="flex justify-between border-b border-surface-line/60 pb-2">
              <span className="font-mono text-[11px] text-slate-500">monetaryEffect</span>
              <span className="text-ink">{bill.data?.monetaryEffect ?? '—'}</span>
            </div>
            <div className="flex justify-between border-b border-surface-line/60 pb-2">
              <span className="font-mono text-[11px] text-slate-500">mode</span>
              <span className="text-ink">{bill.data?.mode ?? '—'}</span>
            </div>
            <div className="pt-1">
              <div className="mb-1 font-mono text-[11px] text-slate-500">unitsByMetric</div>
              {unitEntries.length === 0 ? (
                <div className="text-[12px] text-slate-400">服务端未返回任何用量单位</div>
              ) : (
                <div className="space-y-1">
                  {unitEntries.map(([metric, units]) => (
                    <div key={metric} className="flex justify-between">
                      <span className="font-mono text-[12px] text-slate-600">{metric}</span>
                      <span className="tabular-nums text-[12px] text-ink">{String(units)} 单位</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </ResourceState>
        <div className="text-[11px] leading-5 text-slate-400">
          事实来源：apps/api/src/unified/usage.controller.ts（merchantUsageBill）。仅展示服务端事实字段，
          前端不计算金额、不推断扣费、不生成发票。订阅生命周期始终为 INTERNAL_SIMULATION。
        </div>
      </CardBody>
    </Card>
  );
}
