'use client';

/**
 * Phase33 平台端能力缺口面板。
 *
 * 后端尚未提供 /platform/providers 类端点、费用规则只读端点、平台订阅端点。
 * 因此这里只显示 CapabilityBanner + NOT_LIVE 文字标注，不展示任何假 Provider、
 * 假费率或假订阅记录，也不提供无法落库的按钮。
 */
import { Card, CardHeader, CardBody, Badge } from '@/components/ui/primitives';
import { CapabilityBanner, CapabilityBadge } from '@/components/ui/Capability';

function NotLiveNotice({ text }: { text: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
      <Badge tone="slate">NOT_LIVE</Badge>
      <span className="text-[12px] text-slate-600">{text}</span>
    </div>
  );
}

export function PlatformProviderPanel() {
  return (
    <Card className="max-w-3xl">
      <CardHeader
        title="Provider 能力与环境状态"
        desc="平台只读端点未提供，当前不展示任何 Provider 列表或环境配置"
        action={<CapabilityBadge cap="PLATFORM_PROVIDER" />}
      />
      <CardBody className="space-y-3">
        <CapabilityBanner
          cap="PLATFORM_PROVIDER"
          detail="后端未提供 /platform/providers 类只读端点。当前能力状态 NOT_LIVE：LIVE Provider 一律 DISABLED，不展示真实密钥、账户或覆盖国家。商户可在「商户后台 → 设置 → Provider 账户」查看自身 binding 的真实返回。"
        />
        <NotLiveNotice text="Provider 能力：未启用（无服务端数据源，非「无 Provider」）" />
        <NotLiveNotice text="环境状态：未接入（SANDBOX / MOCK 标注以服务端返回为准，前端不推断）" />
        <div className="text-[11px] leading-5 text-slate-500">
          接口依赖：平台 Provider 只读端点（契约未登记，当前不发起请求）。
        </div>
      </CardBody>
    </Card>
  );
}

export function PlatformFeeRulesPanel() {
  return (
    <Card className="max-w-3xl">
      <CardHeader
        title="费用规则管理"
        desc="版本化规则引擎端点尚未落地，当前不展示费率、不提供编辑入口"
        action={<CapabilityBadge cap="FEE_RULES" />}
      />
      <CardBody className="space-y-3">
        <CapabilityBanner
          cap="FEE_RULES"
          detail="当前仅存在纯函数 INTERNAL_SIMULATION（无持久化、无版本表）。费用规则只读端点落地并登记契约前，不硬编码 2% 或任何默认生产费率，不提供「保存规则」按钮。"
        />
        <NotLiveNotice text="规则版本：未接入（无快照、无生效时间可展示）" />
        <NotLiveNotice text="费率：不适用（禁止前端计算或展示默认费率）" />
        <div className="text-[11px] leading-5 text-slate-500">
          接口依赖：版本化费用规则只读端点（C 组落地后由总负责人通知补接）。
        </div>
      </CardBody>
    </Card>
  );
}

export function PlatformSubscriptionPanel() {
  return (
    <Card className="max-w-3xl">
      <CardHeader
        title="订阅管理"
        desc="平台侧订阅只读端点未提供，当前不展示任何订阅记录"
        action={<CapabilityBadge cap="PLATFORM_SUBSCRIPTION" />}
      />
      <CardBody className="space-y-3">
        <CapabilityBanner
          cap="PLATFORM_SUBSCRIPTION"
          detail="商户侧订阅事实来自 GET /merchant/subscription；平台侧尚无跨租户订阅只读端点。权益判定始终由服务端裁决，前端不绕过、不缓存为已授权。"
        />
        <NotLiveNotice text="订阅列表：未接入（服务端无平台端点，非「无订阅」）" />
        <NotLiveNotice text="权益授予/回收：仅服务端裁决，前端不提供绕过入口" />
        <div className="text-[11px] leading-5 text-slate-500">
          接口依赖：平台订阅只读端点（契约未登记，当前不发起请求）。
        </div>
      </CardBody>
    </Card>
  );
}
