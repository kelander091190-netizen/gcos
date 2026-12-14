'use client';

/**
 * TEN-007 租户级导出与关闭 —— 严格区别于个人 account-lifecycle。
 *
 * 接线契约（backend-lead 同步交付）：
 *   GET  /merchant/tenant-lifecycle/closure-eligibility → { code, eligible, deletionPerformed:false, reasons:[] }
 *   POST /merchant/tenant-lifecycle/export-request
 *   POST /merchant/tenant-lifecycle/closure-request
 *
 * 硬性约束：
 *  1. 这是【租户级】操作，绝不复用/冒充个人账户生命周期。
 *  2. 本阶段 deletionPerformed 恒为 false：不执行任何真实删除，UI 明示。
 *  3. 所有动作走真实 API 并显示服务端事实；后端未就位时如实显示错误态，不用静态数据冒充。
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
  deletionPerformed?: boolean;
  reasons?: string[];
};

export default function TenantLifecyclePage() {
  const [reason, setReason] = useState('');
  const [lastResult, setLastResult] = useState<string | null>(null);
  const eligibility = useApiDetail<Eligibility>(
    API_PATHS.tenantLifecycle.merchant_tenant_lifecycle_closure_eligibility_get,
  );

  const reasonOk = reason.trim().length >= 8;

  return (
    <>
      <PageHeader
        title="租户导出与关闭（TEN-007）"
        desc="租户级数据导出与关闭申请。与「账户安全」中的个人账户生命周期相互独立，不可混用。"
        breadcrumb={['商户后台', '设置', '租户导出与关闭']}
        actions={<Badge tone="amber">NOT_LIVE · 不执行真实删除</Badge>}
      />
      <CapabilityBanner
        cap="ENTITLEMENT"
        detail="租户级能力为 INTERNAL_SIMULATION：本阶段仅受理导出/关闭申请并展示资格判定；deletionPerformed 恒为 false，不执行任何真实租户删除。真实关闭需创始人授权与独立流程。"
      />

      <Card className="max-w-3xl">
        <CardHeader
          title="关闭资格（服务端判定）"
          desc="GET /merchant/tenant-lifecycle/closure-eligibility · eligible 与 reasons 均由服务端返回"
          action={<Badge tone={eligibility.data?.eligible ? 'green' : 'slate'}>{eligibility.data?.eligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE'}</Badge>}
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
                <span className="font-mono text-ink">{eligibility.data?.code ?? '—'}</span>
              </div>
              <div className="flex justify-between border-b border-surface-line/60 pb-2">
                <span className="font-mono text-[11px] text-slate-500">eligible</span>
                <span className="text-ink">{String(eligibility.data?.eligible ?? '—')}</span>
              </div>
              <div className="flex justify-between border-b border-surface-line/60 pb-2">
                <span className="font-mono text-[11px] text-slate-500">deletionPerformed</span>
                <span>
                  <Badge tone="amber">{String(eligibility.data?.deletionPerformed ?? false)}</Badge>
                </span>
              </div>
              <div>
                <div className="mb-1 font-mono text-[11px] text-slate-500">reasons</div>
                {(eligibility.data?.reasons?.length ?? 0) === 0 ? (
                  <div className="text-[12px] text-slate-400">服务端未返回原因</div>
                ) : (
                  <ul className="list-inside list-disc space-y-1 text-slate-600">
                    {eligibility.data!.reasons!.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                )}
              </div>
            </div>
          </ResourceState>
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            明确告知：本阶段 <strong>deletionPerformed = false</strong>，不执行真实删除，也不会清除任何租户数据。
          </div>
        </CardBody>
      </Card>

      <Card className="mt-5 max-w-3xl">
        <CardHeader title="申请操作" desc="导出与关闭均为真实 API 申请；关闭需填写理由（至少 8 字符，写入审计）" />
        <CardBody className="space-y-4">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-500">操作理由（写入审计，至少 8 字符）</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="例如：按公司数据保留政策申请导出"
              className="h-10 w-full max-w-lg rounded-lg border border-surface-line px-3 text-sm"
            />
          </label>
          <div className="flex flex-wrap gap-3">
            <AsyncButton
              variant="secondary"
              disabled={!reasonOk}
              action={() => apiPost(API_PATHS.tenantLifecycle.merchant_tenant_lifecycle_export_request_post, { reason: reason.trim() })}
              onSuccess={() => setLastResult('导出申请已提交（服务端受理结果为准）')}
            >
              申请数据导出
            </AsyncButton>
            <AsyncButton
              variant="danger"
              disabled={!reasonOk}
              confirmText="确认提交租户关闭申请？本阶段不会执行真实删除。"
              action={() => apiPost(API_PATHS.tenantLifecycle.merchant_tenant_lifecycle_closure_request_post, { reason: reason.trim() })}
              onSuccess={() => setLastResult('关闭申请已提交（deletionPerformed 仍为 false）')}
            >
              申请关闭租户
            </AsyncButton>
          </div>
          {lastResult && <div className="text-[12px] text-slate-600" role="status">{lastResult}</div>}
          <div className="text-[11px] leading-5 text-slate-400">
            事实来源：apps/api/src/identity/account-lifecycle.controller.ts 之外的独立租户级端点
            （merchant/tenant-lifecycle/*）。本页不复用个人账户生命周期，也不冒充真实删除能力。
          </div>
        </CardBody>
      </Card>
    </>
  );
}
