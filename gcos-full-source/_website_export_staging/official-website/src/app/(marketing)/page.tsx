import Link from "next/link";
import {
  ArrowRight, Sparkles, Store, ShoppingBag, Truck, Wallet, BarChart3,
  ShieldCheck, Globe2, Zap, Layers, PenTool, Check, Play, CircleDot,
} from "lucide-react";

/**
 * GCOS 官网首页。
 * 契约（02_PAGE_INVENTORY）仅定义 / /login /register /help /help/faq /contact
 * /legal/{doc}；产品定位/功能/流程/套餐以锚点区块承载，不新造路由。
 * 一切价格与承诺均为演示占位，须由正式商务与法律文本替换。
 */
export default function HomePage() {
  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-ink">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-40 top-0 h-[500px] w-[500px] rounded-full bg-brand-600/25 blur-3xl" />
          <div className="absolute right-0 top-20 h-[420px] w-[420px] rounded-full bg-brand-500/15 blur-3xl" />
          <div
            className="absolute inset-0 opacity-[0.04]"
            style={{
              backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)",
              backgroundSize: "28px 28px",
            }}
          />
        </div>
        <div className="relative mx-auto max-w-7xl px-5 pb-20 pt-20 lg:px-8 lg:pb-28 lg:pt-28">
          <div className="mx-auto max-w-3xl text-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-[12px] font-medium text-white/80">
              <Sparkles className="h-3.5 w-3.5 text-brand-400" /> 面向数字商品与服务创作者
            </span>
            <h1 className="mt-7 text-balance text-4xl font-bold leading-[1.15] tracking-tight text-white sm:text-5xl lg:text-6xl">
              你的创意，<br className="hidden sm:block" />值得一套
              <span className="text-brand-400">完整的商业系统</span>
            </h1>
            <p className="mx-auto mt-6 max-w-xl text-balance text-[15px] leading-7 text-white/60 sm:text-base">
              从建店、上架、收款到履约结算，GCOS 把创作者需要的一切整合为一个平台。
              你专注创作，商业交给我们。
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/register"
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-brand-600 px-6 text-sm font-semibold text-white shadow-lg shadow-brand-900/40 transition hover:bg-brand-500"
              >
                免费开始 <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/#flow"
                className="inline-flex h-12 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-6 text-sm font-medium text-white transition hover:bg-white/10"
              >
                <Play className="h-4 w-4" /> 了解如何使用
              </Link>
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[11px] text-white/40">
              <span>✓ 无需信用卡</span>
              <span>✓ 亚洲优先 · 逐国准入</span>
              <span>✓ 数字商品 + 委托服务</span>
            </div>
          </div>

          {/* 产品预览 */}
          <div className="relative mx-auto mt-16 max-w-5xl">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-2 shadow-2xl">
              <div className="overflow-hidden rounded-xl bg-white">
                <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-3">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-300" />
                  <span className="ml-3 rounded-md bg-white px-2 py-1 text-[10px] text-slate-400 shadow-sm">
                    studio-koto.gcos.shop
                  </span>
                </div>
                <div className="grid gap-4 p-6 sm:grid-cols-3">
                  {[
                    { icon: Store, title: "品牌视觉设计套件", price: "$299", color: "from-brand-500 to-brand-700" },
                    { icon: Layers, title: "数字插画资源包", price: "$79", color: "from-slate-600 to-slate-800" },
                    { icon: PenTool, title: "UI/UX 委托服务", price: "$1,200", color: "from-brand-400 to-brand-600" },
                  ].map((p) => {
                    const Icon = p.icon;
                    return (
                      <div key={p.title} className="rounded-xl border border-slate-100 p-4">
                        <div className={`flex h-24 items-center justify-center rounded-lg bg-gradient-to-br ${p.color} text-white`}>
                          <Icon className="h-8 w-8 opacity-80" />
                        </div>
                        <div className="mt-3 text-[13px] font-medium text-ink">{p.title}</div>
                        <div className="mt-1 flex items-center justify-between">
                          <span className="text-sm font-semibold text-ink">{p.price}</span>
                          <span className="text-[10px] text-slate-400">USD</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 rounded-full border border-white/10 bg-ink-soft px-4 py-2 text-[11px] text-white/50 shadow-xl">
              演示预览 · 非真实店铺
            </div>
          </div>
        </div>
      </section>

      {/* 信任条 */}
      <section className="border-b border-black/5 bg-white py-10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-12 gap-y-4 px-5 lg:px-8">
          {["数字商品", "委托服务", "多币种结算", "Provider 就绪", "可视化建站", "团队权限"].map((x) => (
            <span key={x} className="text-[13px] font-semibold tracking-wide text-slate-400">
              {x}
            </span>
          ))}
        </div>
      </section>

      {/* 产品定位 */}
      <section id="positioning" className="scroll-mt-20 bg-white py-20 lg:py-24">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div>
              <span className="text-[12px] font-semibold uppercase tracking-wider text-brand-600">
                产品定位
              </span>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
                GCOS 是平台，你是卖方
              </h2>
              <div className="mt-5 space-y-4 text-[14px] leading-7 text-slate-600">
                <p>
                  GCOS（Global Commerce OS）是技术与 SaaS 平台，为数字商品与数字服务创作者提供商业基础设施。
                  商户是商品与服务的卖方，不承担平台技术与合规架构的建设成本。
                </p>
                <p>
                  我们负责商品上架、订单、支付接入、履约跟踪、结算观察、身份合规与权限审计；
                  你负责创作、定价与交付。平台不建设广告模块，不将买家资料用于广告。
                </p>
              </div>
              <ul className="mt-7 space-y-3">
                {[
                  "无库存、无物流压力：数字交付与委托服务双模式",
                  "全球定价与逐国准入：先合规，再增长",
                  "所有金额、状态以服务端返回为准，前端不参与计算",
                ].map((t) => (
                  <li key={t} className="flex gap-2.5 text-[13px] leading-6 text-slate-600">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { k: "交付形态", v: "数字商品 + 委托服务", d: "同一订单内核，两套履约语义" },
                { k: "结算模式", v: "Provider 回报驱动", d: "前端只展示，不计算分成" },
                { k: "身份体系", v: "KYC / KYB 全链", d: "逐市场准入与持续审阅" },
                { k: "权限边界", v: "RBAC + 租户隔离", d: "服务端 Guard 与 RLS 强制" },
              ].map((x) => (
                <div key={x.k} className="rounded-2xl border border-surface-line bg-surface-canvas p-5">
                  <div className="text-[11px] font-medium text-slate-400">{x.k}</div>
                  <div className="mt-1.5 text-[15px] font-semibold text-ink">{x.v}</div>
                  <div className="mt-1 text-[12px] leading-5 text-slate-500">{x.d}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 核心功能 */}
      <section id="features" className="scroll-mt-20 bg-surface-canvas py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-brand-600">
              核心功能
            </span>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
              商业的每一环，都为你准备好
            </h2>
            <p className="mt-4 text-[15px] leading-7 text-slate-500">
              从第一个商品到第一笔结算，GCOS 陪你走完完整闭环。
            </p>
          </div>
          <div className="mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {[
              { icon: Store, title: "品牌店铺", desc: "独立子域名、自定义域名与模板体系，几分钟建立品牌门面。", color: "bg-brand-50 text-brand-600" },
              { icon: ShoppingBag, title: "商品与订单", desc: "数字商品与委托服务统一管理，Draft/Published 版本分离，历史订单不可变。", color: "bg-blue-50 text-blue-600" },
              { icon: Truck, title: "交付与履约", desc: "安全文件下载与委托服务多态流程，里程碑与买家验收清晰可控。", color: "bg-amber-50 text-amber-600" },
              { icon: Wallet, title: "收款与结算", desc: "透明展示 Provider 结算状态，费用、退款与对账全部有据可查。", color: "bg-emerald-50 text-emerald-600" },
              { icon: BarChart3, title: "数据分析", desc: "获客、激活、收入与留存仪表板，让每个决策都有数据支撑。", color: "bg-violet-50 text-violet-600" },
              { icon: ShieldCheck, title: "安全与合规", desc: "RBAC、MFA、审计日志与 IDOR 防护，租户边界由服务端强制执行。", color: "bg-rose-50 text-rose-600" },
            ].map((f) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className="group rounded-2xl border border-surface-line bg-white p-6 shadow-card transition hover:-translate-y-1 hover:shadow-pop"
                >
                  <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${f.color}`}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="mt-5 text-base font-semibold text-ink">{f.title}</h3>
                  <p className="mt-2 text-[13px] leading-6 text-slate-500">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 使用流程 */}
      <section id="flow" className="scroll-mt-20 bg-white py-20 lg:py-28">
        <div className="mx-auto max-w-5xl px-5 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-brand-600">
              使用流程
            </span>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
              从创意到收入，四步走完
            </h2>
            <p className="mt-4 text-[15px] leading-7 text-slate-500">
              每一步都有明确的系统状态与责任边界，过程可追踪、结果可复核。
            </p>
          </div>
          <div className="mt-14 space-y-4">
            {[
              ["01", "注册与准入", "创建账户，提交商户资料，完成 KYC/KYB 身份认证与 Provider onboarding。未完成前不可 Live。"],
              ["02", "建店与上架", "选择 W1 快速建站、W2 模板建站或 W3 可视化编辑，创建店铺并发布首个商品或服务。"],
              ["03", "收款与履约", "买家下单付款，你交付数字商品或完成委托服务，订单与履约状态全程可查。"],
              ["04", "结算与对账", "在结算中心查看 Provider 回报的结算状态与历史，资金流向透明可核。"],
            ].map(([n, t, d]) => (
              <div
                key={n}
                className="flex flex-col gap-4 rounded-2xl border border-surface-line bg-surface-canvas p-6 sm:flex-row sm:items-start sm:gap-8"
              >
                <span className="font-mono text-2xl font-bold text-brand-300">{n}</span>
                <div>
                  <h3 className="text-base font-semibold text-ink">{t}</h3>
                  <p className="mt-1.5 text-[13px] leading-6 text-slate-500">{d}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-10 text-center">
            <Link
              href="/register"
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-6 text-sm font-semibold text-white transition hover:bg-brand-700"
            >
              开始第一步 <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* 建站器 */}
      <section id="build" className="scroll-mt-20 bg-surface-canvas py-20 lg:py-28">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 lg:grid-cols-2 lg:px-8">
          <div>
            <span className="text-[12px] font-semibold uppercase tracking-wider text-brand-600">
              W1 / W2 / W3
            </span>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
              三种方式，搭建你的站点
            </h2>
            <p className="mt-4 text-[15px] leading-7 text-slate-500">
              无论你想要极速上线、套用模板，还是完全自由地可视化编辑，GCOS 都提供对应路径——
              并且共享同一个可靠的建站内核。
            </p>
            <div className="mt-8 space-y-4">
              {[
                { icon: Zap, title: "W1 快速建站", desc: "回答几个问题，3 步生成可用站点。" },
                { icon: Layers, title: "W2 模板建站", desc: "挑选专业模板，替换为你的内容。" },
                { icon: PenTool, title: "W3 可视化编辑", desc: "从模板开始，拖拽组件、实时预览、版本管理与发布。" },
              ].map((x) => {
                const Icon = x.icon;
                return (
                  <div key={x.title} className="flex gap-4 rounded-xl border border-surface-line bg-white p-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                      <Icon className="h-5 w-5" />
                    </span>
                    <div>
                      <div className="text-[14px] font-semibold text-ink">{x.title}</div>
                      <div className="mt-0.5 text-[12px] text-slate-500">{x.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>
            <Link
              href="/dashboard/website/editor"
              className="mt-8 inline-flex h-11 items-center gap-2 rounded-xl bg-ink px-5 text-sm font-medium text-white hover:bg-ink-soft"
            >
              体验可视化编辑器 <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="rounded-2xl border border-surface-line bg-white p-4 shadow-card">
            <div className="overflow-hidden rounded-xl border border-surface-line">
              <div className="flex items-center gap-2 border-b border-surface-line bg-slate-50 px-3 py-2.5 text-[10px] text-slate-400">
                <span className="h-2 w-2 rounded-full bg-red-300" />
                <span className="h-2 w-2 rounded-full bg-amber-300" />
                <span className="h-2 w-2 rounded-full bg-emerald-300" />
                <span className="ml-2">W3 编辑器 · 模板优先</span>
              </div>
              <div className="grid grid-cols-[48px_1fr_120px]">
                <div className="flex flex-col items-center gap-3 border-r border-surface-line bg-slate-50 py-3 text-slate-300">
                  <Layers className="h-4 w-4" />
                  <PenTool className="h-4 w-4" />
                  <Globe2 className="h-4 w-4" />
                </div>
                <div className="space-y-2 p-3">
                  <div className="rounded-md bg-brand-600 p-3 text-white">
                    <div className="h-2 w-24 rounded bg-white/40" />
                    <div className="mt-2 h-2 w-40 rounded bg-white/25" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="h-14 rounded-md bg-slate-100" />
                    <div className="h-14 rounded-md bg-slate-100" />
                  </div>
                </div>
                <div className="space-y-2 border-l border-surface-line p-3">
                  <div className="text-[9px] font-semibold text-slate-400">属性</div>
                  <div className="h-6 rounded border border-surface-line" />
                  <div className="h-6 rounded border border-surface-line" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 套餐 */}
      <section id="pricing" className="scroll-mt-20 bg-white py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-brand-600">
              套餐
            </span>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
              按阶段选择，随业务成长
            </h2>
            <p className="mt-4 text-[15px] leading-7 text-slate-500">
              三档能力边界清晰：从个人创作者到多市场团队，都能找到合适的起点。
            </p>
          </div>
          <div className="mt-14 grid gap-5 lg:grid-cols-3">
            {[
              {
                name: "Starter",
                for: "个人创作者起步",
                hl: false,
                feats: ["1 个店铺站点", "数字商品与委托服务", "W1 快速建站", "基础订单与履约", "标准结算周期"],
              },
              {
                name: "Growth",
                for: "稳定出单的独立工作室",
                hl: true,
                feats: ["3 个店铺站点", "W2 模板建站 + W3 编辑器", "自定义域名与主题", "团队 5 席与角色权限", "经营报表与导出"],
              },
              {
                name: "Scale",
                for: "多市场团队与机构",
                hl: false,
                feats: ["不限站点", "完整 W3 版本与发布管理", "多 Provider 账户", "审计日志与合规导出", "优先支持与 SLA"],
              },
            ].map((p) => (
              <div
                key={p.name}
                className={`relative rounded-2xl border p-7 ${
                  p.hl
                    ? "border-brand-300 bg-brand-50/40 shadow-pop"
                    : "border-surface-line bg-white shadow-card"
                }`}
              >
                {p.hl && (
                  <span className="absolute -top-3 left-7 rounded-full bg-brand-600 px-3 py-1 text-[10px] font-semibold text-white">
                    最受欢迎
                  </span>
                )}
                <div className="text-[13px] font-semibold text-ink">{p.name}</div>
                <div className="mt-1 text-[12px] text-slate-500">{p.for}</div>
                <div className="mt-5 flex items-baseline gap-1.5">
                  <span className="text-[13px] text-slate-400">月付</span>
                  <span className="text-2xl font-bold text-ink">演示价</span>
                </div>
                <ul className="mt-6 space-y-2.5">
                  {p.feats.map((f) => (
                    <li key={f} className="flex gap-2 text-[12px] leading-5 text-slate-600">
                      <CircleDot className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-500" />
                      {f}
                    </li>
                  ))}
                </ul>
                <Link
                  href="/register"
                  className={`mt-7 flex h-10 items-center justify-center rounded-lg text-[13px] font-semibold transition ${
                    p.hl
                      ? "bg-brand-600 text-white hover:bg-brand-700"
                      : "border border-surface-line text-ink hover:bg-slate-50"
                  }`}
                >
                  选择 {p.name}
                </Link>
              </div>
            ))}
          </div>
          <p className="mx-auto mt-8 max-w-2xl text-center text-[11px] leading-5 text-slate-400">
            定价与套餐权益为演示占位，正式价格、计费周期与退款规则以签署的商务条款为准；
            所有金额与费用以服务端结算结果为准，前端不参与计算。
          </p>
        </div>
      </section>

      {/* 合规与信任 */}
      <section className="bg-surface-canvas py-16">
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="grid gap-4 md:grid-cols-3">
            {[
              ["逐国准入", "每个市场独立审查支付与合规要求，未获批不开放真实资金流。"],
              ["身份与审计", "KYC/KYB 持续审阅，操作留痕，敏感资料 PII 遮罩。"],
              ["状态透明", "Mock、隔离与未接入能力在界面显式标注，不伪装成功。"],
            ].map(([t, d]) => (
              <div key={t} className="rounded-2xl border border-surface-line bg-white p-6">
                <ShieldCheck className="h-5 w-5 text-brand-600" />
                <h3 className="mt-4 text-[14px] font-semibold text-ink">{t}</h3>
                <p className="mt-1.5 text-[12px] leading-6 text-slate-500">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-ink py-20">
        <div className="mx-auto max-w-3xl px-5 text-center lg:px-8">
          <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            准备好开始了吗？
          </h2>
          <p className="mt-4 text-[15px] text-white/55">
            创建你的店铺，发布第一个商品，开启属于你的商业闭环。
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/register"
              className="inline-flex h-12 items-center gap-2 rounded-xl bg-brand-600 px-7 text-sm font-semibold text-white shadow-lg shadow-brand-900/40 transition hover:bg-brand-500"
            >
              免费开始使用 <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/help"
              className="inline-flex h-12 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-6 text-sm font-medium text-white transition hover:bg-white/10"
            >
              查看帮助中心
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
