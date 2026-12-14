import Link from "next/link";
import { ArrowRight, Star, ShieldCheck, Download, Clock, Globe } from "lucide-react";
import { Badge } from "@/components/ui/primitives";

const CATALOG = [
  { id: "PRD-001", name: "品牌视觉设计套件", type: "数字商品", price: "299.00", cur: "USD", desc: "含 Logo、色彩、字体与 40+ 版式模板，附源文件与商用授权。", tone: "from-brand-500 to-brand-700", tag: "热销" },
  { id: "PRD-002", name: "数字插画资源包", type: "数字商品", price: "79.00", cur: "USD", desc: "120 幅高分辨率插画，适用于网页、社媒与印刷。", tone: "from-slate-600 to-slate-800", tag: null },
  { id: "PRD-003", name: "UI/UX 委托服务", type: "委托服务", price: "1200.00", cur: "USD", desc: "从信息架构到高保真交付，含 2 次修改额度与设计规范。", tone: "from-brand-400 to-brand-600", tag: "委托" },
  { id: "PRD-005", name: "字体授权包", type: "数字商品", price: "59.00", cur: "USD", desc: "3 款可变字体，含网页与桌面授权说明。", tone: "from-amber-500 to-orange-600", tag: null },
];

export default async function StorePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  return (
    <div>
      {/* 店铺头部 */}
      <section className="relative overflow-hidden border-b border-black/5 bg-ink">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-24 top-0 h-80 w-80 rounded-full bg-brand-600/25 blur-3xl" />
          <div className="absolute right-10 top-10 h-64 w-64 rounded-full bg-brand-400/15 blur-3xl" />
        </div>
        <div className="relative mx-auto max-w-6xl px-5 py-14">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/10 text-[18px] font-bold text-white">
                  K
                </span>
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-white">Studio Koto</h1>
                  <p className="mt-0.5 flex items-center gap-2 text-[11.5px] text-white/50">
                    <Globe className="h-3 w-3" /> {slug}.gcos.shop
                    <span className="text-white/20">·</span>
                    日本
                  </p>
                </div>
              </div>
              <p className="mt-4 max-w-lg text-[13px] leading-6 text-white/60">
                独立设计工作室，专注品牌系统与数字资产。所有交付均附商用授权与源文件。
              </p>
            </div>
            <div className="flex gap-6">
              {[
                { k: "已售", v: "1,284" },
                { k: "评分", v: "4.9", icon: Star },
                { k: "响应", v: "3.2h" },
              ].map((s) => (
                <div key={s.k}>
                  <div className="flex items-center gap-1 text-[17px] font-semibold text-white">
                    {s.icon && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
                    {s.v}
                  </div>
                  <div className="text-[10.5px] text-white/40">{s.k}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 商品网格 */}
      <section className="mx-auto max-w-6xl px-5 py-12">
        <div className="mb-6 flex items-end justify-between">
          <div>
            <h2 className="text-[16px] font-semibold text-ink">在售商品</h2>
            <p className="mt-1 text-[12px] text-slate-500">数字商品即时交付，委托服务按里程碑推进。</p>
          </div>
          <div className="hidden gap-2 sm:flex">
            {["全部", "数字商品", "委托服务"].map((t, i) => (
              <span
                key={t}
                className={`rounded-lg border px-3 py-1.5 text-[11.5px] ${
                  i === 0 ? "border-ink bg-ink text-white" : "border-surface-line text-slate-600"
                }`}
              >
                {t}
              </span>
            ))}
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {CATALOG.map((p) => (
            <div
              key={p.id}
              className="group overflow-hidden rounded-2xl border border-surface-line bg-white shadow-card transition hover:-translate-y-0.5 hover:shadow-pop"
            >
              <Link href={`/s/${slug}/products/${p.id}`}>
                <div className={`relative flex h-40 items-center justify-center bg-gradient-to-br ${p.tone}`}>
                  {p.tag && (
                    <span className="absolute left-3 top-3 rounded-md bg-white/95 px-2 py-0.5 text-[10px] font-semibold text-ink">
                      {p.tag}
                    </span>
                  )}
                  <span className="text-[42px] font-bold text-white/25">{p.name.slice(0, 1)}</span>
                </div>
              </Link>
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/s/${slug}/products/${p.id}`} className="text-[13.5px] font-semibold text-ink hover:text-brand-600">
                    {p.name}
                  </Link>
                  <Badge tone={p.type === "委托服务" ? "brand" : "slate"}>{p.type}</Badge>
                </div>
                <p className="mt-1.5 line-clamp-2 text-[11.5px] leading-5 text-slate-500">{p.desc}</p>
                <div className="mt-3 flex items-center justify-between">
                  <div className="flex items-baseline gap-1">
                    <span className="text-[15px] font-semibold tabular-nums text-ink">${p.price}</span>
                    <span className="text-[10px] text-slate-400">{p.cur}</span>
                  </div>
                  <Link
                    href={`/checkout/${slug}/${p.id}`}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-ink px-3 text-[11.5px] font-medium text-white transition hover:bg-ink-soft"
                  >
                    购买 <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 信任信息 */}
      <section className="border-t border-black/5 bg-surface-canvas py-10">
        <div className="mx-auto grid max-w-6xl gap-4 px-5 sm:grid-cols-3">
          {[
            { icon: Download, t: "即时交付", d: "支付确认后立即获得下载授权" },
            { icon: ShieldCheck, t: "安全支付", d: "支付由持牌服务商处理，商户不接触卡信息" },
            { icon: Clock, t: "售后支持", d: "通过店铺工单联系，工作日 24 小时内响应" },
          ].map((x) => {
            const Icon = x.icon;
            return (
              <div key={x.t} className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 shadow-card">
                  <Icon className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-[12.5px] font-medium text-ink">{x.t}</div>
                  <div className="mt-0.5 text-[11px] leading-5 text-slate-500">{x.d}</div>
                </div>
              </div>
            );
          })}
        </div>
        <p className="mx-auto mt-8 max-w-6xl px-5 text-[10.5px] text-slate-400">
          演示店铺 · 商品与价格为示例内容，下单不会产生真实扣款。
        </p>
      </section>
    </div>
  );
}
