"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ArrowRight } from "lucide-react";

const FAQ = [
  {
    g: "账户与准入",
    items: [
      {
        q: "注册之后多久可以开始收款？",
        a: "注册后需完成邮箱验证、商户资料提交与 KYC/KYB 审核，并通过 Provider onboarding。真实资金流还需逐市场审查与支付服务商书面批准；未获批前支付处于隔离或模拟状态，界面会明确标注，不会显示为真实成功。",
      },
      {
        q: "个人创作者可以入驻吗？",
        a: "可以。个人与工作室按对应主体类型提交身份材料；不同市场对主体类型的要求不同，以该市场准入规则为准。",
      },
      {
        q: "账户被暂停后还能登录吗？",
        a: "通常可以登录并查看历史数据，但下单、收款、发布等写操作会被阻止并返回 MERCHANT_SUSPENDED。请通过工单与平台沟通处理。",
      },
    ],
  },
  {
    g: "建站与内容",
    items: [
      {
        q: "W1、W2、W3 会生成不同的站点吗？",
        a: "不会。三者是三种创建路径，但共用同一个 Website / Page / Block / Renderer / Version / Release / Publish 内核。你在 W3 中对 W2 生成的站点继续编辑是完全一致的。",
      },
      {
        q: "页面发布后可以回滚吗？",
        a: "可以。每次发布生成不可变 Release，在发布管理中选择历史版本执行回滚即可；回滚本身也会生成一条新的发布记录，便于审计。",
      },
      {
        q: "为什么编辑器里看不到空白画布？",
        a: "按产品规范，W3 首屏强制先选择模板或从已有站点进入，避免商户面对空白画布无从下手。模板导入后即可在结构化区块上编辑。",
      },
    ],
  },
  {
    g: "订单与售后",
    items: [
      {
        q: "退款为什么提交不了？",
        a: "退款需要权威证据链。证据缺失时后端返回 422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING，前端如实显示冻结语义与解除条件，不会放宽规则或伪装成已受理。",
      },
      {
        q: "订单状态可以手动修改吗？",
        a: "不可以。订单、支付与履约状态由服务端状态机驱动。前端只展示服务端返回的事实，不参与状态推导。",
      },
      {
        q: "数字文件被隔离了怎么办？",
        a: "被隔离（FILE_QUARANTINED）的文件不可下载。请上传合规的新文件并完成扫描确认，买家侧才会恢复交付。",
      },
    ],
  },
  {
    g: "结算与财务",
    items: [
      {
        q: "结算金额和订单金额为什么不一致？",
        a: "结算由 Provider 回报驱动，包含费用、退款抵扣与周期结算规则。所有金额只展示服务端返回值，前端不参与任何计算。",
      },
      {
        q: "可以有几个 Provider 账户？",
        a: "取决于套餐与市场准入。多 Provider 账户属于较高档能力，需完成绑定与激活，激活状态以服务端为准。",
      },
    ],
  },
  {
    g: "安全与权限",
    items: [
      {
        q: "团队角色如何划分权限？",
        a: "Owner / Admin / Staff / Finance 四类角色对应不同权限位。最终由后端 Guard、权限位与 RLS 执行；前端隐藏入口只是 UI 收敛，不构成权限保障。",
      },
      {
        q: "敏感操作为什么要二次验证？",
        a: "涉及资金、身份与权限变更的操作需要 step-up 验证。验证过期或上下文不匹配会返回对应 MFA 错误码，需重新完成。",
      },
    ],
  },
];

export function FaqList() {
  const [open, setOpen] = useState<string | null>("注册之后多久可以开始收款？");

  return (
    <div className="mx-auto max-w-3xl px-5 lg:px-8">
      <div className="text-center">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-brand-600">常见问题</span>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">关于 GCOS 的常见疑问</h1>
        <p className="mt-3 text-[14px] text-slate-500">按主题分组，点击展开查看完整回答。</p>
      </div>

      <div className="mt-12 space-y-8">
        {FAQ.map((group) => (
          <section key={group.g}>
            <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wider text-slate-400">
              {group.g}
            </h2>
            <div className="divide-y divide-surface-line overflow-hidden rounded-2xl border border-surface-line bg-white">
              {group.items.map((it) => {
                const isOpen = open === it.q;
                return (
                  <div key={it.q}>
                    <button
                      onClick={() => setOpen(isOpen ? null : it.q)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-slate-50/60"
                    >
                      <span className="text-[14px] font-medium text-ink">{it.q}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4 text-[13px] leading-7 text-slate-600">{it.a}</div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <div className="mt-12 rounded-2xl border border-surface-line bg-surface-canvas p-6 text-center">
        <p className="text-[13px] text-slate-600">没有找到答案？</p>
        <div className="mt-3 flex flex-wrap justify-center gap-3">
          <Link
            href="/contact"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand-600 px-4 text-[13px] font-semibold text-white hover:bg-brand-700"
          >
            联系我们 <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            href="/help"
            className="inline-flex h-10 items-center rounded-lg border border-surface-line bg-white px-4 text-[13px] font-medium text-ink hover:bg-slate-50"
          >
            返回帮助中心
          </Link>
        </div>
      </div>
    </div>
  );
}
