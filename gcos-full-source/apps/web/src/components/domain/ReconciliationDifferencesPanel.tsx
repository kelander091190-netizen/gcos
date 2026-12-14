'use client';

/**
 * Phase36 CR-19：三方对账差异只读面板。
 *
 * 接线契约：GET /platform/reconciliation/differences
 *   operationId = platformReconciliationDifferences（reconciliation-differences.controller.ts:27）
 *   权限 = PlatformGuard + platform:ledger:read
 *
 * 硬性约束（team-lead 决策 2026-12-13）：
 *  1. tenantId 必须由平台页面显式选择/路由参数提供；未选择租户时不发请求，
 *     显示「请先选择租户」空态，禁止隐式跨租户默认查询。
 *  2. OBSERVATION_ONLY：只读观察差异，永不修正、不放行、不开工单、不产生资金动作。
 *  3. 金额以「整数 minor + 显式币种」原样展示，前端不做除法、不跨币种相加。
 *  4. 状态码文字化，颜色仅辅助。
 */
import { useState } from 'react';
import { Card, CardHeader, CardBody, Badge, Button } from '@/components/ui/primitives';
import { DataTable, TableRow } from '@/components/ui/DataTable';
import { ResourceState } from '@/components/ui/ResourceState';
import { CapabilityBadge } from '@/components/ui/Capability';
import { useApiList } from '@/lib/use-api-list';
import { API_PATHS } from '@/lib/api-client';
import { describeStatus } from '@/lib/phase33-facts';

type DifferenceRow = {
  caseId?: string;
  tenantId?: string | null;
  sourceEventId?: string | null;
  currency?: string;
  expectedMinor?: string;
  actualMinor?: string;
  differenceMinor?: string;
  code?: string;
  differences?: unknown;
  reasonCode?: string;
  factMode?: string;
  correctionApplied?: boolean;
};

function minor(row: DifferenceRow, key: 'expectedMinor' | 'actualMinor' | 'differenceMinor'): string {
  const value = row[key];
  if (value === undefined || value === null || value === '') return '未提供';
  return `${String(value)} ${row.currency ?? '币种未提供'}`;
}

export function ReconciliationDifferencesPanel({ initialTenantId = '' }: { initialTenantId?: string }) {
  const [tenantId, setTenantId] = useState(initialTenantId);
  const [appliedTenantId, setAppliedTenantId] = useState(initialTenantId.trim());
  const selected = appliedTenantId.length > 0;

  // 未显式选择租户时 path=null：useApiList 不发任何请求，返回 empty 态。
  const path = selected
    ? `${API_PATHS.observation.platform_reconciliation_differences_get}?tenantId=${encodeURIComponent(appliedTenantId)}&limit=100`
    : null;
  const { rows, status, error, requestId, reload } = useApiList<DifferenceRow>(path, {
    listKeys: ['differences'],
  });

  const search = () => setAppliedTenantId(tenantId.trim());
  const clear = () => {
    setTenantId('');
    setAppliedTenantId('');
  };

  return (
    <Card className="mt-5">
      <CardHeader
        title="三方对账差异（只读观察）"
        desc="GET /platform/reconciliation/differences · 必须显式选择租户作用域，未选择时不发起跨租户查询"
        action={<CapabilityBadge cap="RECONCILIATION" showRef />}
      />
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
          <Badge tone="amber">OBSERVATION_ONLY</Badge>
          <Badge tone="slate">NOT_LIVE</Badge>
          <span className="text-[12px] text-amber-800">
            差异为观察到的不一致事实，不代表资金已划拨；本面板不提供修正、放行或工单动作。
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-[260px] flex-1 flex-col gap-1">
            <span className="text-[11px] text-slate-500">
              租户 ID（必填，显式作用域；不会使用默认值）
            </span>
            <input
              value={tenantId}
              onChange={(e) => setTenantId(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') search();
              }}
              placeholder="输入要查询的 tenantId"
              className="h-10 rounded-lg border border-surface-line px-3 font-mono text-[13px]"
            />
          </label>
          <Button size="sm" onClick={search} disabled={tenantId.trim().length === 0}>
            查询该租户差异
          </Button>
          {selected && (
            <Button size="sm" variant="secondary" onClick={clear}>
              清除作用域
            </Button>
          )}
        </div>

        {!selected ? (
          <ResourceState status="empty" emptyLabel="请先选择租户后再查询差异（未选择租户时不会发起任何请求）">
            <div />
          </ResourceState>
        ) : (
          <>
            <div className="text-[11px] text-slate-500">
              当前作用域：<span className="font-mono text-ink">{appliedTenantId}</span>
              <span className="ml-2">request_id 与错误码在失败时原样呈现</span>
            </div>
            <ResourceState
              status={status}
              error={error}
              requestId={requestId ?? undefined}
              onRetry={reload}
              emptyLabel="该租户当前无观察到的差异（不代表三方一致，仍需以服务端为准）"
            >
              <div className="overflow-x-auto">
                <DataTable
                  columns={[
                    { key: 'caseId', label: '差异案号' },
                    { key: 'code', label: '差异码' },
                    { key: 'expected', label: '期望(minor+币种)' },
                    { key: 'actual', label: '实际(minor+币种)' },
                    { key: 'delta', label: '差额(minor+币种)' },
                    { key: 'reasonCode', label: '原因码' },
                    { key: 'factMode', label: '事实模式' },
                    { key: 'correction', label: '是否已修正' },
                  ]}
                >
                  {rows.map((row, i) => (
                    <TableRow key={i}>
                      <td className="whitespace-nowrap px-5 py-3 font-mono text-[12px] text-brand-700">
                        {row.caseId ?? '—'}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-[12px] text-ink">
                        {row.code ? describeStatus(row.code).label : '—'}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 tabular-nums text-[12px] text-slate-600">
                        {minor(row, 'expectedMinor')}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 tabular-nums text-[12px] text-slate-600">
                        {minor(row, 'actualMinor')}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 tabular-nums text-[12px] text-slate-600">
                        {minor(row, 'differenceMinor')}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-[12px] text-slate-600">
                        {row.reasonCode ?? '—'}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-[12px] text-slate-600">
                        {row.factMode ?? 'OBSERVATION_ONLY'}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-[12px] text-slate-600">
                        {row.correctionApplied === true ? '是' : '否'}
                      </td>
                    </TableRow>
                  ))}
                </DataTable>
              </div>
            </ResourceState>
          </>
        )}
        <div className="text-[11px] leading-5 text-slate-400">
          契约来源：apps/api/src/financial-ledger/observation/reconciliation-differences.controller.ts
          （platform:ledger:read）。tenantId 作为显式作用域过滤随请求发送，服务端仍按平台 DEFINER 边界裁决，
          前端不缓存差异、不推断资金结论。
        </div>
      </CardBody>
    </Card>
  );
}
