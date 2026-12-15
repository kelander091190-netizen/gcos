"use client";

import Link from "next/link";
import {
  Building2, Fingerprint, Plug, UserCog, ShieldCheck, Bell,
  ArrowRight, AlertTriangle, Clock, Archive, Calculator, MailCheck,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { CapabilityBadge } from "@/components/ui/Capability";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS } from "@/lib/api-client";

type MerchantProfile = {
  tenant_id?: string;
  display_name?: string | null;
  contact_email?: string | null;
  updated_at?: string;
};

/**
 * 设置总览：所有设置子域的入口与合规状态摘要，不重复各子页内容。
 * 身份与状态只来自真实接口：当前商户卡片读取 GET /merchant/profile；
 * 加载中 / 失败 / 空数据时显示中性占位，绝不虚构商户名、租户号、域名或上线状态。
 * 各子域的实时状态（完整度、成员数、MFA、未读数等）不在本页编造数字，统一标注「以子页为准」。
 */
export default function SettingsPage() {
  const profile = useApiDetail<MerchantProfile>(API_PATHS.merchant.merchant_profile_get);
  const p = profile.data;
  const loaded = profile.status === "ready" && Boolean(p);

  const items = [
    { href: "/dashboard/settings/profile", icon: Building2, title: "商户资料", desc: "主体信息、经营类目与对外展示", status: loaded ? "已加载" : "以子页为准", tone: "slate" },
    { href: "/dashboard/settings/identity", icon: Fingerprint, title: "身份认证", desc: "KYC / KYB 材料与审核进度", status: "以子页为准", tone: "slate", cap: "KYC_KYB" },
    { href: "/dashboard/settings/provider", icon: Plug, title: "Provider 账户", desc: "支付服务商绑定与能力", status: "以子页为准", tone: "slate", cap: "PROVIDER" },
    { href: "/dashboard/settings/team", icon: UserCog, title: "团队权限", desc: "成员、角色与邀请", status: "以子页为准", tone: "slate", cap: "TEAM" },
    { href: "/dashboard/settings/account", icon: ShieldCheck, title: "账户安全", desc: "密码、MFA 与会话", status: "以子页为准", tone: "slate", cap: "MFA" },
    { href: "/dashboard/settings/fee-simulation", icon: Calculator, title: "费率模拟", desc: "版本化费率内部试算（不产生真实计费）", status: "INTERNAL_SIM", tone: "amber" },
    { href: "/dashboard/settings/notification-preferences", icon: MailCheck, title: "通知偏好", desc: "按类目/渠道管理通知开关与退订", status: "SECURITY 必选", tone: "amber" },
    { href: "/dashboard/settings/tenant-lifecycle", icon: Archive, title: "租户导出与关闭", desc: "租户级数据导出与关闭申请（非个人生命周期）", status: "NOT_LIVE", tone: "amber" },
    { href: "/dashboard/notifications", icon: Bell, title: "通知中心", desc: "订单、退款、结算与合规通知", status: "以子页为准", tone: "slate" },
  ] as const;

  return (
    <>
      <PageHeader
        title="设置"
        desc="账户、身份、支付与安全的统一入口。高风险变更需 maker-checker 与二次验证。"
        breadcrumb={["商户后台", "设置"]}
        cap="KYC_KYB"
        actions={<CapabilityBadge cap="KYC_KYB" />}
      />

      <div className="mb-5 grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-[11px] text-slate-500">当前商户</div>
              <div className="mt-1 text-lg font-semibold text-ink">
                {loaded ? (p?.display_name?.trim() || "未命名商户") : profile.status === "loading" ? "正在加载商户资料…" : "未加载商户资料"}
              </div>
              <div className="mt-1 text-[11.5px] text-slate-500">
                {loaded && p?.contact_email
                  ? `联系邮箱：${p.contact_email}`
                  : profile.status === "error"
                    ? `读取失败（${profile.error ?? "服务不可用"}），以 GET /merchant/profile 返回为准`
                    : "商户身份与主体信息以 GET /merchant/profile 返回为准"}
              </div>
            </div>
            <Badge tone={loaded ? "slate" : "amber"}>{loaded ? "服务端数据" : "未加载"}</Badge>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            {[
              { k: "租户 ID", v: loaded ? (p?.tenant_id ?? "—") : "—", icon: Building2 },
              { k: "店铺", v: "以店铺设置为准", icon: Plug },
              { k: "上线状态", v: "以建站/店铺子页为准", icon: ShieldCheck },
            ].map((x) => {
              const Icon = x.icon;
              return (
                <div key={x.k} className="rounded-lg bg-slate-50 p-3">
                  <div className="flex items-center gap-1.5 text-[10.5px] text-slate-400">
                    <Icon className="h-3 w-3" /> {x.k}
                  </div>
                  <div className="mt-1 break-all font-mono text-[12px] text-ink">{x.v}</div>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <div className="text-[12.5px] font-semibold text-ink">合规待办</div>
          </div>
          {/* 不在总览页编造待办数量或截止天数；只陈述机制，具体状态以对应子页的服务端返回为准。 */}
          <ul className="mt-3 space-y-2.5">
            {[
              { t: "KYC / KYB 材料与审核进度以「身份认证」子页的服务端返回为准", tone: "text-slate-600", icon: Clock },
              { t: "Provider 绑定与激活状态以「Provider 账户」子页为准", tone: "text-slate-600", icon: AlertTriangle },
              { t: "高风险变更需 maker-checker 与二次验证，并记录审计日志", tone: "text-slate-600", icon: ShieldCheck },
            ].map((x) => {
              const Icon = x.icon;
              return (
                <li key={x.t} className={`flex items-start gap-2 text-[11.5px] leading-5 ${x.tone}`}>
                  <Icon className="mt-0.5 h-3 w-3 shrink-0" />
                  {x.t}
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((it) => {
          const Icon = it.icon;
          return (
            <Link
              key={it.href}
              href={it.href}
              className="group rounded-xl border border-surface-line bg-white p-5 shadow-card transition hover:-translate-y-0.5 hover:shadow-pop"
            >
              <div className="flex items-start justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600 group-hover:bg-brand-50 group-hover:text-brand-600">
                  <Icon className="h-4 w-4" />
                </span>
                {"cap" in it && it.cap ? <CapabilityBadge cap={it.cap} /> : null}
              </div>
              <div className="mt-3.5 text-[13.5px] font-semibold text-ink">{it.title}</div>
              <div className="mt-1 text-[11.5px] leading-5 text-slate-500">{it.desc}</div>
              <div className="mt-3 flex items-center justify-between">
                <span
                  className={`text-[11px] font-medium ${
                    it.tone === "amber" ? "text-amber-600" : "text-slate-500"
                  }`}
                >
                  {it.status}
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-500" />
              </div>
            </Link>
          );
        })}
      </div>

      <Card className="mt-5 p-5">
        <CardHeader title="变更影响说明" />
        <CardBody>
          <ul className="space-y-2 text-[11.5px] leading-6 text-slate-600">
            <li>· 修改主体信息（名称、地址、受益所有人）会触发重新审核，期间部分能力可能被限制。</li>
            <li>· 更换 Provider 账户需重新完成绑定与激活，历史结算记录不受影响但新交易将走新账户。</li>
            <li>· 移除团队成员会立即回收其会话与权限，操作不可撤销，需重新邀请。</li>
            <li>· 关闭 MFA 属高风险操作，需要二次验证并会记录审计日志。</li>
          </ul>
        </CardBody>
      </Card>
    </>
  );
}
