'use client';

/**
 * 订阅中心：全部走 apps/api/src/unified/subscription.controller.ts 的真实 operationId。
 * 套餐目录（plans）无独立端点，只展示当前订阅的 plan 快照，并明确标注目录接口 BLOCKED。
 */
import { useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardHeader, CardBody, Badge } from '@/components/ui/primitives';
import { ResourceState } from '@/components/ui/ResourceState';
import { AsyncButton } from '@/components/ui/AsyncButton';
import { Tabs } from '@/components/ui/Tabs';
import { ApiTable } from '@/components/domain/ApiTable';
import { SubscriptionLifecycleActions } from '@/components/domain/SubscriptionLifecycleActions';
import { CapabilityBanner, CapabilityBadge } from '@/components/ui/Capability';
import { apiGet, apiPost, API_PATHS, csrfHeaders } from '@/lib/api-client';
import { useApiDetail, useApiList } from '@/lib/use-api-list';
import { describeStatus } from '@/lib/phase33-facts';

function Facts({ data }: { data: Record<string, unknown> | null }) {
  if (!data) return null;
  return (
    <>
      {Object.entries(data)
        .filter(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v))
        .map(([k, v]) => (
          <div
            key={k}
            className="flex justify-between gap-3 border-b border-surface-line/60 pb-2 last:border-0"
          >
            <span className="font-mono text-[11px] text-slate-500">{k}</span>
            <span className="break-all text-right text-[12px] text-ink">
              {k.toLowerCase().includes('status') || k.toLowerCase() === 'state'
                ? describeStatus(v).label
                : String(v)}
            </span>
          </div>
        ))}
    </>
  );
}

export default function SubscriptionPage() {
  const current = useApiDetail<Record<string, unknown>>(
    API_PATHS.subscription.merchant_subscription_get,
  );
  const events = useApiList<Record<string, unknown>>(
    API_PATHS.subscription.merchant_subscription_events_get,
  );
  const [feature, setFeature] = useState('');
  const [entitlement, setEntitlement] = useState<Record<string, unknown> | null>(null);
  const [entError, setEntError] = useState<string | null>(null);
  const [planId, setPlanId] = useState('starter');
  const [transition, setTransition] = useState<
    'ACTIVATE' | 'PAUSE' | 'RESUME' | 'CANCEL' | 'EXPIRE'
  >('ACTIVATE');

  async function checkEntitlement() {
    setEntError(null);
    const res = await apiGet<Record<string, unknown>>(
      `${API_PATHS.subscription.merchant_subscription_entitlement_get}?feature=${encodeURIComponent(feature)}`,
    );
    if (!res.ok) {
      setEntitlement(null);
      setEntError(`${res.error.code}: ${res.error.message}`);
      return;
    }
    setEntitlement(res.data);
  }

  return (
    <>
      <PageHeader
        title="订阅与权益"
        desc="订阅状态、权益判定与事件流水来自真实 unified API；套餐快照与账单能力按服务端事实标注。"
        breadcrumb={['商户后台', '设置', '订阅与权益']}
        actions={
          <>
            <Badge tone="amber">INTERNAL_SIMULATION</Badge>
            <Badge tone="slate">NOT_LIVE（计费）</Badge>
          </>
        }
      />
      <CapabilityBanner
        cap="COMMERCIAL"
        detail="订阅生命周期为 INTERNAL_SIMULATION：不收费、不开票、不按此页面推导权益。权益一律由 GET /merchant/subscription/entitlement 服务端裁决，前端不绕过。"
      />
      <Tabs
        items={[
          {
            id: 'current',
            label: '当前订阅',
            content: (
              <Card className="max-w-2xl">
                <CardHeader title="GET /merchant/subscription" desc="当前租户订阅事实" />
                <ResourceState
                  status={current.status}
                  error={current.error}
                  requestId={current.requestId ?? undefined}
                  onRetry={current.reload}
                >
                  <CardBody className="space-y-3">
                    <div className="space-y-2">
                      <Facts data={current.data} />
                    </div>
                    <div className="flex flex-wrap gap-3 border-t border-surface-line pt-3">
                      <input
                        value={planId}
                        onChange={(e) => setPlanId(e.target.value)}
                        className="h-9 rounded-lg border border-surface-line px-3 text-sm"
                        placeholder="planId"
                      />
                      <AsyncButton
                        size="sm"
                        variant="secondary"
                        action={() =>
                          apiPost(
                            API_PATHS.subscription.merchant_subscription_post,
                            {
                              planId,
                              planVersion: 'v1',
                              features: [],
                              entitlements: [],
                              trialDays: 14,
                              reason: 'console trial',
                            },
                            csrfHeaders(),
                          )
                        }
                        onSuccess={() => current.reload()}
                      >
                        创建试用
                      </AsyncButton>
                      <select
                        value={transition}
                        onChange={(e) => setTransition(e.target.value as typeof transition)}
                        className="h-9 rounded-lg border border-surface-line px-3 text-sm"
                      >
                        {['ACTIVATE', 'PAUSE', 'RESUME', 'CANCEL', 'EXPIRE'].map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                      <AsyncButton
                        size="sm"
                        action={() =>
                          apiPost(
                            API_PATHS.subscription.merchant_subscription_transitions_post,
                            { event: transition, reason: 'console transition' },
                            csrfHeaders(),
                          )
                        }
                        onSuccess={() => current.reload()}
                      >
                        应用流转
                      </AsyncButton>
                    </div>
                  </CardBody>
                </ResourceState>
              </Card>
            ),
          },
          {
            id: 'plans',
            label: '套餐目录',
            content: (
              <Card className="max-w-2xl">
                <CardHeader
                  title="套餐快照"
                  desc="仅来自 GET /merchant/subscription 的当前 plan 快照，不代表完整目录"
                  action={<CapabilityBadge cap="PLAN_CATALOG" />}
                />
                <CardBody className="space-y-3">
                  <CapabilityBanner
                    cap="PLAN_CATALOG"
                    detail="后端尚无独立套餐目录只读端点；POST /merchant/subscription/plan-preview 是变更预览而非目录。不提供本地写死的套餐列表冒充真实目录，也不展示任何默认费率。"
                  />
                  {current.data?.plan ? (
                    <Facts data={current.data.plan as Record<string, unknown>} />
                  ) : (
                    <div className="text-[12px] text-slate-400">
                      服务端尚未返回套餐快照（不代表无套餐）
                    </div>
                  )}
                </CardBody>
              </Card>
            ),
          },
          {
            id: 'billing',
            label: '账单历史',
            content: (
              <Card className="max-w-2xl">
                <CardHeader
                  title="订阅账单历史"
                  desc="端点未接入，当前不展示任何账单/发票/扣费记录"
                  action={<CapabilityBadge cap="BILLING_HISTORY" />}
                />
                <CardBody>
                  <CapabilityBanner
                    cap="BILLING_HISTORY"
                    detail="订阅生命周期当前为 INTERNAL_SIMULATION，不收费、不开票；后端账单历史只读端点尚未提供。禁止硬编码账单数组或用订阅事件流水冒充账单。"
                  />
                  <div className="text-[11px] leading-5 text-slate-500">
                    接口依赖：后端账单历史只读端点尚未登记契约，当前不发起任何请求。
                  </div>
                </CardBody>
              </Card>
            ),
          },
          {
            id: 'lifecycle',
            label: '续费与变更',
            content: (
              <SubscriptionLifecycleActions
                onChanged={() => {
                  current.reload();
                  events.reload();
                }}
              />
            ),
          },
          {
            id: 'entitlement',
            label: '权益判定',
            content: (
              <Card className="max-w-2xl">
                <CardHeader
                  title="GET /merchant/subscription/entitlement"
                  desc="按 feature 查询服务端裁决"
                />
                <CardBody className="space-y-3">
                  <div className="flex gap-2">
                    <input
                      value={feature}
                      onChange={(e) => setFeature(e.target.value)}
                      placeholder="feature key"
                      className="h-10 flex-1 rounded-lg border border-surface-line px-3 text-sm"
                    />
                    <AsyncButton action={checkEntitlement} disabled={!feature}>
                      查询
                    </AsyncButton>
                  </div>
                  {entError && (
                    <div className="text-[12px] text-up" role="alert">
                      {entError}
                    </div>
                  )}
                  {entitlement && (
                    <div className="space-y-2 rounded-lg border border-surface-line p-3">
                      <Facts data={entitlement} />
                    </div>
                  )}
                </CardBody>
              </Card>
            ),
          },
          {
            id: 'events',
            label: '事件流水',
            content: (
              <ApiTable
                path={API_PATHS.subscription.merchant_subscription_events_get}
                labels={['事件', '状态', '原因', '时间']}
                fields={['event', 'status', 'reason', 'created_at']}
              />
            ),
          },
        ]}
      />
      <div className="mt-4 text-[11px] text-slate-400">
        写操作以 x-csrf-token 双提交；request_id 与错误码由组件原样呈现。
      </div>
    </>
  );
}
