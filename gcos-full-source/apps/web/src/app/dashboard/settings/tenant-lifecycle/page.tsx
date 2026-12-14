'use client';

/**
 * TEN-007 租户级导出与关闭 —— 严格区别于个人 account-lifecycle。
 *
 * 接线契约（backend-lead fail-closed 交付）：
 *   GET  /merchant/tenant-lifecycle/closure-eligibility（无参数）
 *        → { code:'UNVERIFIED', eligible:false, authoritative:false,
 *            deletionPerformed:false, reason:'NO_AUTHORITATIVE_SOURCE' }
 *   POST /merchant/tenant-lifecycle/export-request
 *        → { status:'NOT_IMPLEMENTED', persisted:false, reason:'NO_APPROVED_PERSISTENCE_PATH', scopes }
 *   POST /merchant/tenant-lifecycle/closure-request
 *
 * 硬性约束：
 *  1. 这是【租户级】操作，绝不复用/冒充个人账户生命周期。
 *  2. 资格查询 GET 不带任何客户端伪造字段（legalHold/openOrders/... 一律不提交）。
 *  3. 如实展示 fail-closed：UNVERIFIED / NOT_IMPLEMENTED / NO_AUTHORITATIVE_SOURCE，
 *     不得显示绿色「可关闭」或「已提交审核/等待处理」等暗示已持久化/已核验的文案。
 *  4. eligible !== true 时关闭申请按钮禁用；deletionPerformed 恒为 false，不执行真实删除。
 */
import { useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardHeader, CardBody, Badge } from '@/components/ui/primitives';
import { ResourceState } from '@/components/ui/ResourceState';
import { AsyncButton } from '@/components/ui/AsyncButton';
import { CapabilityBanner } from '@/components/ui/Capability';
import { useApiDetail } from '@/lib/use-api-list';
import { apiPost, API_PATHS } from '@/lib/api-client';

type Eligibility = {
  code?: string;
  eligible?: boolean;
  authoritative?: boolean;
  deletionPerformed?: boolean;
  reason?: string;
  reasons?: string[];
  [key: string]: unknown;
};

type RequestResult = {
  status?: string;
  persisted?: boolean;
  reason?: string;
  scopes?: string[];
  [key: string]: unknown;
};

// 与后端 TENANT_EXPORT_SCOPES 对齐（ORDERS/PRODUCTS/CUSTOMERS/FINANCIAL_OBSERVATION/AUDIT）
const TENANT_EXPORT_SCOPES = ['ORDERS', 'PRODUCTS', 'CUSTOMERS', 'FINANCIAL_OBSERVATION', 'AUDIT'] as const;

function toneForEligibility(code?: string): 'amber' | 'slate' {
  if (code === 'UNVERIFIED') return 'amber';
  return 'slate';
}

export default function TenantLifecyclePage() {
  const [reason, setReason] = useState('');
  const [lastResult, setLastResult] = useState<RequestResult | null>(null);
  const [resultKind, setResultKind] = useState<'export' | 'closure' | null>(null);
  // GET 不提交任何 query（无客户端伪造资格字段）
  const eligibility = useApiDetail<Eligibility>(
    API_PATHS.tenantLifecycle.merchant_tenant_lifecycle_closure_eligibility_get,
  );

  const reasonOk = reason.trim().length >= 8;
  const code = eligibility.data?.code;
  const unverified = code === 'UNVERIFIED' || eligibility.data?.authoritative === false;
  const eligibleTrue = eligibility.data?.eligible === true;

  return (
    <>
      <PageHeader
        title="租户导出与关闭（TEN-007）"
        desc="租户级数据导出与关闭申请。与「账户安全」中的个人账户生命周期相互独立，不可混用。"
        breadcrumb={['商户后台', '设置', '租户导出与关闭']}
        actions={<Badge tone="amber">NOT_LIVE · 未执行任何删除</Badge>}
      />
      <CapabilityBanner
        cap="ENTITLEMENT"
        detail="租户级能力当前 fail-closed：服务端无权威数据源时资格判定为 UNVERIFIED，导出/关闭申请不被记录（NOT_IMPLEMENTED）。不执行任何真实租户删除，真实关闭需创始人授权与独立流程。"
      />

      <Card className="max-w-3xl">
        <CardHeader
          title="关闭资格（服务端判定）"
          desc="GET /merchant/tenant-lifecycle/closure-eligibility（无参数） · 全部字段由服务端返回"
          action={
            <Badge tone={unverified ? 'amber' : toneForEligibility(code)}>
              {unverified ? 'UNVERIFIED' : (code ?? 'UNKNOWN')}
            </Badge>
          }
        />
        <CardBody>
          <ResourceState
            status={eligibility.status}
            error={eligibility.error}
            requestId={eligibility.requestId ?? undefined}
            onRetry={eligibility.reload}
            emptyLabel="服务端未返回资格判定"
          >
            <div className="space-y-2 rounded-lg border border-surface-line p-4 text-[12px]">
              <div className="flex justify-between border-b border-surface-line/60 pb-2">
                <span className="font-mono text-[11px] text-slate-500">code</span>
                <span className="font-mono text-ink">{code ?? '—'}</span>
              </div>
              <div className="flex justify-between border-b border-surface-line/60 pb-2">
                <span className="font-mono text-[11px] text-slate-500">eligible</span>
                <span className="text-ink">{String(eligibility.data?.eligible ?? '—')}</span>
              </div>
              <div className="flex justify-between border-b border-surface-line/60 pb-2">
                <span className="font-mono text-[11px] text-slate-500">authoritative</span>
                <span className="text-ink">{String(eligibility.data?.authoritative ?? '—')}</span>
              </div>
              <div className="flex justify-between border-b border-surface-line/60 pb-2">
                <span className="font-mono text-[11px] text-slate-500">deletionPerformed</span>
                <span><Badge tone="amber">{String(eligibility.data?.deletionPerformed ?? false)}</Badge></span>
              </div>
              <div className="flex justify-between border-b border-surface-line/60 pb-2">
                <span className="font-mono text-[11px] text-slate-500">reason</span>
                <span className="font-mono text-ink">{eligibility.data?.reason ?? '—'}</span>
              </div>
              {(eligibility.data?.reasons?.length ?? 0) > 0 && (
                <div>
                  <div className="mb-1 font-mono text-[11px] text-slate-500">reasons</div>
                  <ul className="list-inside list-disc space-y-1 text-slate-600">
                    {eligibility.data!.reasons!.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                </div>
              )}
            </div>
          </ResourceState>
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            {unverified ? (
              <>
                服务端暂无权威数据源，<strong>无法判定关闭资格（UNVERIFIED）</strong>
                ，未执行任何删除。请勿将本页视为「可关闭」结论；资格需权威数据源接入后由服务端重新判定。
              </>
            ) : (
              <>
                明确告知：<strong>deletionPerformed = false</strong>，不执行真实删除，也不会清除任何租户数据。
              </>
            )}
          </div>
        </CardBody>
      </Card>

      <Card className="mt-5 max-w-3xl">
        <CardHeader title="申请操作" desc="导出/关闭申请当前 fail-closed：服务端不提供已获准的持久化路径" />
        <CardBody className="space-y-4">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-500">操作理由（至少 8 字符）</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="例如：按公司数据保留政策申请导出"
              className="h-10 w-full max-w-lg rounded-lg border border-surface-line px-3 text-sm"
            />
          </label>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11.5px] text-slate-600">
            导出租 Scope（与后端 TENANT_EXPORT_SCOPES 一致）：{TENANT_EXPORT_SCOPES.join(' / ')}。
            当前不提供已获准的持久化路径，提交后服务端返回 NOT_IMPLEMENTED。
          </div>
          <div className="flex flex-wrap gap-3">
            <AsyncButton
              variant="secondary"
              disabled={!reasonOk}
              action={() =>
                apiPost<RequestResult>(API_PATHS.tenantLifecycle.merchant_tenant_lifecycle_export_request_post, {
                  reason: reason.trim(),
                  scopes: [...TENANT_EXPORT_SCOPES],
                })
              }
              onSuccess={(data) => { setLastResult(data as RequestResult); setResultKind('export'); }}
            >
              申请数据导出
            </AsyncButton>
            <AsyncButton
              variant="danger"
              disabled={!reasonOk || !eligibleTrue}
              confirmText="确认提交租户关闭申请？当前不会执行真实删除。"
              action={() =>
                apiPost<RequestResult>(API_PATHS.tenantLifecycle.merchant_tenant_lifecycle_closure_request_post, {
                  reason: reason.trim(),
                })
              }
              onSuccess={(data) => { setLastResult(data as RequestResult); setResultKind('closure'); }}
            >
              申请关闭租户{!eligibleTrue ? '（资格 UNVERIFIED，已禁用）' : ''}
            </AsyncButton>
          </div>
          {lastResult && (
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[12px] text-amber-800">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="amber">{lastResult.status ?? 'NOT_IMPLEMENTED'}</Badge>
                <span>{lastResultKindLabel(resultKind)}</span>
              </div>
              <div>
                {lastResult.persisted === false || lastResult.reason === 'NO_APPROVED_PERSISTENCE_PATH'
                  ? '当前无获准持久化路径，申请未被记录（persisted:false / NO_APPROVED_PERSISTENCE_PATH）。'
                  : '以服务端返回字段为准；本页不声明申请已持久化或已进入审核流程。'}
              </div>
              {lastResult.reason && <div className="font-mono text-[11px]">reason: {lastResult.reason}</div>}
            </div>
          )}
          <div className="text-[11px] leading-5 text-slate-400">
            事实来源：merchant/tenant-lifecycle/*（独立于 apps/api/src/identity/account-lifecycle.controller.ts 的个人账户生命周期）。
            本页不复用个人账户生命周期，不冒充真实删除或真实持久化能力；后端未就位时显示服务端错误态。
          </div>
        </CardBody>
      </Card>
    </>
  );
}

function lastResultKindLabel(kind: 'export' | 'closure' | null): string {
  if (kind === 'export') return '导出申请';
  if (kind === 'closure') return '关闭申请';
  return '申请';
}
