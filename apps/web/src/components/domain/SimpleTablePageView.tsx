'use client';

import { PageHeader } from '@/components/layout/PageHeader';
import { Card, Badge } from '@/components/ui/primitives';
import { DataTable, TableRow } from '@/components/ui/DataTable';
import { CapabilityBadge, CapabilityBanner } from '@/components/ui/Capability';
import { ResourceState } from '@/components/ui/ResourceState';
import type { SimpleTablePage } from '@/lib/admin-pages';
import { DEMO_MODE } from '@/lib/api-client';
import { useApiList } from '@/lib/use-api-list';
import { describeStatus } from '@/lib/phase33-facts';

/** 真实端点，均来自 apps/api 的 @Controller/@Get 路由与 api-endpoints 契约。 */
const REAL_ENDPOINTS: Record<string, { path: string; labels: string[]; fields: string[] }> = {
  客户管理: {
    path: '/merchant/customers',
    labels: ['买家邮箱', '订单数', '累计金额(分)', '币种', '最近下单'],
    fields: [
      'buyer_email',
      'order_count',
      'total_amount_minor',
      'pricing_currency',
      'latest_order_at',
    ],
  },
  争议处理: {
    path: '/merchant/ops/disputes',
    labels: ['编号', '订单', '原因', '状态', '创建时间'],
    fields: ['id', 'order_id', 'reason', 'status', 'created_at'],
  },
  数字文件: {
    path: '/files',
    labels: ['文件', '用途', '状态', '扫描状态', '大小'],
    fields: ['filename', 'purpose', 'status', 'scan_status', 'size_bytes'],
  },
  售后工单: {
    path: '/merchant/ops/tickets',
    labels: ['主题', '状态', '创建时间'],
    fields: ['subject', 'status', 'created_at'],
  },
  // Phase33: 字段按 apps/api/src/merchant/merchant-operations.service.ts 的 MerchantTransactionView 校正；
  // 原 id / pricing_currency 并非服务端返回字段，会显示假「—」。
  交易与财务: {
    path: '/merchant/transactions',
    labels: ['参考号', '类型', '金额(minor)', '币种', '状态', '账本记录'],
    fields: ['reference', 'type', 'amount_minor', 'currency', 'status', 'ledger_status'],
  },
  身份认证: {
    path: '/merchant/kyb/status',
    labels: ['状态', '来源', '更新时间'],
    fields: ['status', 'source', 'updated_at'],
  },
  团队权限: {
    path: '/merchant/team/members',
    labels: ['用户', '角色', '状态', '创建时间'],
    fields: ['user_id', 'role', 'status', 'created_at'],
  },
  通知中心: {
    path: '/merchant/ops/notifications',
    labels: ['标题', '状态', '创建时间'],
    fields: ['title', 'status', 'created_at'],
  },
  身份合规: {
    path: '/platform/identity/cases',
    labels: ['编号', '主体', '状态', '创建时间'],
    fields: ['id', 'subject', 'status', 'created_at'],
  },
  店铺监管: {
    path: '/platform/stores',
    labels: ['店铺', 'slug', '状态'],
    fields: ['name', 'slug', 'status'],
  },
  商品监管: {
    path: '/platform/products',
    labels: ['商品', '状态', '币种'],
    fields: ['name', 'status', 'pricing_currency'],
  },
  交易管理: {
    path: '/platform/orders',
    labels: ['订单号', '金额', '币种', '状态', '创建时间'],
    fields: ['order_no', 'amount_minor', 'pricing_currency', 'status', 'created_at'],
  },
  工单争议: {
    path: '/platform/ops/tickets',
    labels: ['主题', '状态', '创建时间'],
    fields: ['subject', 'status', 'created_at'],
  },
  风险中心: {
    path: '/platform/risk',
    labels: ['对象', '等级', '状态'],
    fields: ['subject', 'severity', 'status'],
  },
  财务账本: {
    path: '/platform/ledger',
    labels: ['编号', '金额', '币种', '状态'],
    fields: ['id', 'amount_minor', 'currency', 'status'],
  },
  用户管理: {
    path: '/platform/ops/users',
    labels: ['用户', '角色', '状态'],
    fields: ['email', 'role', 'status'],
  },
  权限审计: {
    path: '/platform/audit',
    labels: ['动作', '对象', '结果', '时间'],
    fields: ['action', 'target', 'result', 'created_at'],
  },
  通知管理: {
    path: '/platform/ops/notifications',
    labels: ['标题', '状态', '创建时间'],
    fields: ['title', 'status', 'created_at'],
  },
  商户资料: {
    path: '/merchant/profile',
    labels: ['字段', '值'],
    fields: ['display_name', 'contact_email'],
  },
  'Provider 账户': {
    path: '/merchant/provider-account',
    labels: ['字段', '值'],
    fields: ['status', 'provider'],
  },
  运营报表: { path: '/platform/dashboard', labels: ['字段', '值'], fields: [] },
  角色权限: {
    path: '/platform/ops/users',
    labels: ['用户', '角色', '状态'],
    fields: ['email', 'role', 'status'],
  },
  工单处理: {
    path: '/platform/ops/tickets',
    labels: ['主题', '状态', '创建时间'],
    fields: ['subject', 'status', 'created_at'],
  },
  商户管理: {
    path: '/platform/merchants',
    labels: ['商户', 'slug', '状态', '创建时间'],
    fields: ['name', 'slug', 'status', 'created_at'],
  },
  对账观察: { path: '/platform/reconciliation', labels: ['字段', '值'], fields: [] },
};

function cell(row: Record<string, unknown>, field: string): string {
  const v = row?.[field];
  if (v === undefined || v === null || v === '') return '—';
  // Phase33: 状态字段一律同时给出文字（不靠颜色），未登记状态码落「未知」。
  if (field.toLowerCase().includes('status')) return describeStatus(v).label;
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 60);
  return String(v);
}

/** 无字段映射时用服务端实际返回的键渲染，避免演示字段伪装为真实字段。 */
function genericRows(rows: Record<string, unknown>[], maxCols = 5): string[][] {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0])
    .filter((k) => typeof rows[0][k] !== 'object')
    .slice(0, maxCols);
  return rows.map((r) => keys.map((k) => cell(r, k)));
}

export function SimpleTablePageView({ cfg }: { cfg: SimpleTablePage }) {
  const spec = REAL_ENDPOINTS[cfg.title];
  const realMode = !DEMO_MODE && Boolean(spec);
  const { rows, status, error, requestId, reload } = useApiList<Record<string, unknown>>(
    realMode ? spec!.path : null,
  );
  const columns =
    realMode && spec && spec.fields.length
      ? spec.labels
      : realMode && rows.length
        ? Object.keys(rows[0])
            .filter((k) => typeof rows[0][k] !== 'object')
            .slice(0, 5)
        : cfg.columns;
  const tableRows = realMode
    ? spec && spec.fields.length
      ? rows.map((r) => spec.fields.map((f) => cell(r, f)))
      : genericRows(rows)
    : cfg.rows;
  const sourceLabel = DEMO_MODE
    ? '示例数据 · 未连接运行态接口，不代表真实业务结果'
    : !spec
      ? '此页面尚无经核实的真实后端列表接口，未展示演示数据，也未伪装为已完成。'
      : '真实后端数据 · 仅显示服务端返回字段';

  return (
    <>
      <PageHeader
        title={cfg.title}
        desc={cfg.desc}
        breadcrumb={cfg.breadcrumb}
        cap={cfg.cap}
        actions={cfg.cap ? <CapabilityBadge cap={cfg.cap} /> : undefined}
      />
      {cfg.banner && cfg.cap && <CapabilityBanner cap={cfg.cap} detail={cfg.banner} />}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cfg.stats.map((s) => (
          <Card key={s.label} className="p-4">
            <div className="text-[11px] text-slate-500">{s.label}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-ink">
              {realMode ? '以服务端返回为准' : s.value}
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <ResourceState
          status={
            realMode ? (status === 'ready' && tableRows.length === 0 ? 'empty' : status) : 'ready'
          }
          error={error}
          requestId={requestId ?? undefined}
          onRetry={reload}
          emptyLabel="服务端暂无数据"
        >
          <DataTable columns={columns.map((c) => ({ key: c, label: c }))}>
            {tableRows.map((row, i) => (
              <TableRow key={i}>
                {row.map((value, j) => (
                  <td
                    key={j}
                    className={`whitespace-nowrap px-5 py-3 ${j === 0 ? 'font-medium text-ink' : 'text-slate-600'}`}
                  >
                    {j === columns.length - 1 ? <Badge tone="slate">{value}</Badge> : value}
                  </td>
                ))}
              </TableRow>
            ))}
          </DataTable>
        </ResourceState>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-line px-5 py-3">
          <span className="text-[11px] text-slate-400">{sourceLabel}</span>
          <span className="text-[11px] text-slate-400">
            共 {tableRows.length} 条{DEMO_MODE ? '（示例）' : realMode ? '（服务端）' : ''}
          </span>
        </div>
      </Card>

      {cfg.apiDeps && cfg.apiDeps.length > 0 && (
        <Card className="mt-4 p-5">
          <div className="text-[12px] font-semibold text-ink">接口依赖（来自 API 契约）</div>
          <div className="mt-2 space-y-1">
            {cfg.apiDeps.map((d) => (
              <div key={d} className="font-mono text-[11px] text-slate-500">
                {d}
              </div>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}
