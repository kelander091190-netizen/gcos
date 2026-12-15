'use client';

import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardHeader, CardBody, Badge } from '@/components/ui/primitives';
import { CapabilityBanner, CapabilityBadge } from '@/components/ui/Capability';
import { ResourceState } from '@/components/ui/ResourceState';
import { ApiTable } from '@/components/domain/ApiTable';
import { useApiDetail } from '@/lib/use-api-list';
import { API_PATHS } from '@/lib/api-client';

/** 结算中心 GET /merchant/settlement/center + 申请列表 GET /merchant/settlement/applications。 */
function Facts({ data }: { data: Record<string, unknown> }) {
  const entries = Object.entries(data).filter(
    ([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v),
  );
  if (entries.length === 0)
    return <div className="text-[12px] text-slate-400">服务端未返回可展示字段</div>;
  return (
    <div className="space-y-2">
      {entries.map(([k, v]) => (
        <div
          key={k}
          className="flex justify-between gap-3 border-b border-surface-line/60 pb-2 last:border-0"
        >
          <span className="font-mono text-[11px] text-slate-500">{k}</span>
          <span className="text-[12px] text-ink">{String(v)}</span>
        </div>
      ))}
    </div>
  );
}

export default function PayoutsPage() {
  const center = useApiDetail<Record<string, unknown>>(API_PATHS.settlement.merchant_settlement_center_get);
  return (
    <>
      <PageHeader
        title="收款结算"
        desc="Creator Payout Center —— 商户收入与结算状态的透明展示入口。不是 GCOS 钱包，不构成无条件付款承诺。"
        breadcrumb={['商户后台', '增长与资金', '收款结算']}
        cap="PAYOUT"
        actions={
          <>
            <Badge tone="slate">OBSERVATION_ONLY</Badge>
            <Badge tone="slate">NOT_LIVE</Badge>
            <Badge tone="slate">来源：Provider reported</Badge>
          </>
        }
      />
      <CapabilityBanner
        cap="PAYOUT"
        detail="所有资金状态只显示 Provider 实际提供的数据，缺字段时不显示、不自行计算。未批准 capability 一律 DISABLED。"
      />

      <Card className="mt-5">
        <CardHeader
          title="Provider 资金事实"
          desc="七状态观察：Provider 资金事实 / 履约状态 / 争议状态 / 观察期状态 / 结算资格 / 结算申请状态 / 资金执行状态"
          action={<Badge tone="slate">NOT_VERIFIED</Badge>}
        />
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              'Provider 资金事实',
              '履约状态',
              '争议状态',
              '观察期状态',
              '结算资格',
              '结算申请状态',
              '资金执行状态',
            ].map((label) => (
              <div key={label} className="rounded-lg border border-surface-line p-3">
                <div className="text-[11px] font-medium text-slate-500">{label}</div>
                <div className="mt-1 font-mono text-[10px] text-slate-400">
                  NOT_VERIFIED · 以服务端返回为准
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-500">
            数据来源、事实时间线、不可结算原因均以服务端返回为准；这里不显示 GCOS
            自算余额，也不代表可提领或已结算。
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="结算中心"
          desc="GET /merchant/settlement/center · 金额与状态来自服务端"
          action={<CapabilityBadge cap="PAYOUT" />}
        />
        <ResourceState
          status={center.status}
          error={center.error}
          requestId={center.requestId ?? undefined}
          onRetry={center.reload}
        >
          <CardBody>{center.data && <Facts data={center.data} />}</CardBody>
        </ResourceState>
      </Card>

      <div className="mt-5">
        <ApiTable
          title="结算申请"
          desc="GET /merchant/settlement/applications · 只读历史，不编辑"
          path={API_PATHS.settlement.merchant_settlement_applications_get}
          labels={['申请', '期间', '金额(分)', '币种', '状态', '创建时间']}
          fields={['id', 'period', 'amount_minor', 'currency', 'status', 'created_at']}
        />
      </div>

      <Card className="mt-5">
        <CardHeader
          title="费用明细 / 费用规则"
          desc="版本化费用规则只读端点尚未落地，当前不展示任何费率或费用金额"
          action={<CapabilityBadge cap="FEE_RULES" />}
        />
        <CardBody>
          <CapabilityBanner
            cap="FEE_RULES"
            detail="当前费用能力仅为 INTERNAL_SIMULATION（纯函数、无持久化、无版本表）。版本化规则只读端点落地后补接；在此之前不硬编码任何默认费率，也不把模拟金额显示为已收费用。"
          />
          <div className="text-[11px] leading-5 text-slate-500">
            不同币种不混加；金额只在服务端返回时以「整数 minor +
            显式币种」展示。本页面不提供提现、放款或费用确认按钮。
          </div>
        </CardBody>
      </Card>

      <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-[12px] leading-5 text-amber-800">
        Provider 为自动结算模式：商户无 GCOS 主动提款操作。不得显示提现按钮或 GCOS
        已为你打款的表述。改变收款银行账户必须走 Provider 控制的验证流程。
      </div>
    </>
  );
}
