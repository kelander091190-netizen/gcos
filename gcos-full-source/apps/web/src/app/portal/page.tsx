import Link from "next/link";
import {
  Globe, Store, ShieldCheck, ArrowRight, Sparkles, TriangleAlert,
} from "lucide-react";
import { Logo } from "@/components/brand/Logo";

/**
 * 预览入口页（交付用导航页）。
 * 只做三件事：把访客送到官网 / 商户后台 / 平台后台。
 * 不在此页展示任何业务数据，避免与真实产品入口混淆。
 */
export default function PortalPage() {
  const entries = [
    {
      href: "/",
      title: "官网",
      en: "Marketing Site",
      desc: "产品定位、核心功能、开通流程、套餐与合规文档。面向尚未注册的访客。",
      icon: Globe,
      tone: "from-brand-500 to-brand-700",
      points: ["首页 5 个锚点", "登录 / 注册", "帮助中心 / 条款"],
    },
    {
      href: "/dashboard",
      title: "商户后台",
      en: "Merchant Console",
      desc: "经营仪表盘、商品与订单、履约、退款、结算、建站（W1/W2/W3）与团队设置。",
      icon: Store,
      tone: "from-slate-700 to-slate-900",
      points: ["26 条契约路由", "W3 可视化编辑器", "演示数据已标注"],
    },
    {
      href: "/platform",
      title: "平台后台",
      en: "Platform Console",
      desc: "平台总览、商户与身份审核、店铺监管、退款审批、争议工单、财务与审计。",
      icon: ShieldCheck,
      tone: "from-indigo-600 to-indigo-900",
      points: ["24 条契约路由", "退款审批 P0", "权限按角色收敛"],
    },
  ];

  return (
    <div className="min-h-screen bg-[#0a0a0d] text-white">
      {/* 背景光晕 */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-40 -top-40 h-[520px] w-[520px] rounded-full bg-brand-600/25 blur-[120px]" />
        <div className="absolute -bottom-52 right-0 h-[520px] w-[520px] rounded-full bg-indigo-600/20 blur-[130px]" />
      </div>

      <div className="relative mx-auto flex min-h-screen max-w-6xl flex-col px-6 py-10 md:py-14">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Logo size={34} inverse />
            <span className="hidden h-6 w-px bg-white/15 sm:block" />
            <span className="hidden text-[12px] text-white/50 sm:block">
              Global Commerce OS · 前端预览
            </span>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-amber-400/25 bg-amber-400/10 px-3 py-1.5 text-[11px] font-medium text-amber-300">
            <TriangleAlert className="h-3.5 w-3.5" />
            演示环境 · 数据为模拟，支付为 Mock
          </div>
        </header>

        <main className="flex flex-1 flex-col justify-center py-12">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] text-white/60">
              <Sparkles className="h-3.5 w-3.5 text-brand-300" />
              按下面对应身份进入，三个入口共用同一套账号与会话
            </div>
            <h1 className="mt-5 text-[34px] font-semibold leading-tight tracking-tight md:text-[42px]">
              选择一个工作区开始浏览
            </h1>
            <p className="mt-3 max-w-xl text-[14px] leading-7 text-white/55">
              这是 GCOS 前端的交付预览入口。三个工作区分别对应访客、商户与平台运营三类角色；
              未闭合的后端能力已在页面内逐处标注，不会被伪装成成功。
            </p>
          </div>

          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {entries.map((e) => {
              const Icon = e.icon;
              return (
                <Link
                  key={e.href}
                  href={e.href}
                  className="group relative flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] p-5 transition-all hover:-translate-y-0.5 hover:border-white/25 hover:bg-white/[0.07] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                >
                  <span
                    className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${e.tone} shadow-lg`}
                  >
                    <Icon className="h-5 w-5 text-white" />
                  </span>
                  <div className="mt-4 flex items-baseline gap-2">
                    <h2 className="text-[17px] font-semibold text-white">{e.title}</h2>
                    <span className="text-[10px] uppercase tracking-wider text-white/35">{e.en}</span>
                  </div>
                  <p className="mt-2 text-[12.5px] leading-6 text-white/55">{e.desc}</p>
                  <ul className="mt-3 space-y-1">
                    {e.points.map((p) => (
                      <li key={p} className="flex items-center gap-1.5 text-[11.5px] text-white/40">
                        <span className="h-1 w-1 rounded-full bg-brand-400/70" />
                        {p}
                      </li>
                    ))}
                  </ul>
                  <span className="mt-5 inline-flex items-center gap-1.5 text-[12px] font-medium text-brand-300">
                    进入 {e.title}
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              );
            })}
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11.5px] text-white/40">
            <span>直接入口：</span>
            <Link href="/dashboard" className="text-white/70 underline-offset-4 hover:text-white hover:underline">
              商户仪表盘
            </Link>
            <Link href="/dashboard/website" className="text-white/70 underline-offset-4 hover:text-white hover:underline">
              建站中心
            </Link>
            <Link href="/dashboard/website/editor/home" className="text-white/70 underline-offset-4 hover:text-white hover:underline">
              W3 编辑器
            </Link>
            <Link href="/platform/login" className="text-white/70 underline-offset-4 hover:text-white hover:underline">
              平台登录
            </Link>
            <Link href="/help" className="text-white/70 underline-offset-4 hover:text-white hover:underline">
              帮助中心
            </Link>
          </div>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5 text-[11px] text-white/35">
          <span>GCOS Frontend Preview · Next.js 15 / React 19</span>
          <span>COMMERCIAL_RELEASE: NOT_READY</span>
        </footer>
      </div>
    </div>
  );
}
