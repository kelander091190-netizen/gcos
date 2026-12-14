import Link from "next/link";
import { ArrowRight, ShieldCheck, Download, Clock, Globe, AlertTriangle, PackageOpen } from "lucide-react";
import { Badge } from "@/components/ui/primitives";

import { getPublicStoreProducts } from "@/lib/w3/api";
import { formatMoney } from "@/lib/utils";

export const dynamic = "force-dynamic";

/**
 * 公开店铺页 /s/{slug}。
 * 商品只来自 GET /public/stores/:slug/products（无需凭证）。
 * 三态：live（服务端返回商品）/ empty（公开店铺暂无在售商品）/ error（店铺不公开或服务不可用）。
 * 失败时显示明确错误态与 request_id，绝不回落本地示例商品（参照 W3 render.tsx 的
 * live/demo/unavailable 不回落 demo 范式）。
 */
export default async function StorePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const res = await getPublicStoreProducts(slug);

  // error 三态：服务端不可达/店铺不公开 → 明确错误态，不回落示例
  if (!res.ok) {
    const code = res.error.code;
    const requestId = res.error.request_id;
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 text-center">
        <AlertTriangle className="h-8 w-8 text-amber-500" />
        <h1 className="mt-3 text-[17px] font-semibold text-ink">店铺暂不可浏览</h1>
        <p className="mt-2 text-[12px] leading-6 text-slate-500">
          服务端返回 <code className="rounded bg-slate-100 px-1 font-mono">{code}</code>
          ，request_id 为 <code className="rounded bg-slate-100 px-1 font-mono">{requestId}</code>。
        </p>
        <p className="mt-1.5 text-[11px] leading-5 text-slate-400">
          可能原因：店铺未公开、已被停用或暂不可用。这里不会展示任何示例商品替代真实数据。
        </p>
      </div>
    );
  }

  const products = res.data;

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
                  {slug.slice(0, 1).toUpperCase()}
                </span>
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-white">{slug}</h1>
                  <p className="mt-0.5 flex items-center gap-2 text-[11.5px] text-white/50">
                    <Globe className="h-3 w-3" /> {slug}.gcos.shop
                  </p>
                </div>
              </div>
              <p className="mt-4 max-w-lg text-[13px] leading-6 text-white/60">
                公开店铺在售数字商品；商品、价格与币种均来自服务端，前端不展示任何示例数据。
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge tone="brand">LIVE · 服务端商品</Badge>
              <span className="text-[11px] text-white/40">共 {products.length} 件在售</span>
            </div>
          </div>
        </div>
      </section>

      {/* 商品网格 */}
      <section className="mx-auto max-w-6xl px-5 py-12">
        <div className="mb-6 flex items-end justify-between">
          <div>
            <h2 className="text-[16px] font-semibold text-ink">在售商品</h2>
            <p className="mt-1 text-[12px] text-slate-500">数字商品即时交付；仅展示已上架的服务端商品。</p>
          </div>
        </div>

        {products.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-surface-line bg-slate-50/60 px-4 py-16 text-center">
            <PackageOpen className="h-8 w-8 text-slate-300" />
            <div className="text-[13px] font-medium text-ink">该店铺暂无在售商品</div>
            <div className="text-[11px] text-slate-500">
              服务端返回空列表（不代表店铺不存在，也不展示示例商品）。
            </div>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((p) => {
              const tone =
                p.category === "服务"
                  ? "from-brand-400 to-brand-600"
                  : "from-brand-500 to-brand-700";
              return (
                <div
                  key={p.id}
                  className="group overflow-hidden rounded-2xl border border-surface-line bg-white shadow-card transition hover:-translate-y-0.5 hover:shadow-pop"
                >
                  <Link href={`/s/${slug}/products/${p.id}`}>
                    <div className={`relative flex h-40 items-center justify-center bg-gradient-to-br ${tone}`}>
                      <span className="text-[42px] font-bold text-white/25">{p.name.slice(0, 1)}</span>
                    </div>
                  </Link>
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/s/${slug}/products/${p.id}`} className="text-[13.5px] font-semibold text-ink hover:text-brand-600">
                        {p.name}
                      </Link>
                      {p.category && <Badge tone="slate">{p.category}</Badge>}
                    </div>
                    {p.description ? (
                      <p className="mt-1.5 line-clamp-2 text-[11.5px] leading-5 text-slate-500">{p.description}</p>
                    ) : (
                      <p className="mt-1.5 text-[11.5px] leading-5 text-slate-400">服务端未提供商品描述</p>
                    )}
                    <div className="mt-3 flex items-center justify-between">
                      <div className="flex items-baseline gap-1">
                        {p.amountMinor !== null ? (
                          <>
                            <span className="text-[15px] font-semibold tabular-nums text-ink">
                              {formatMoney(p.amountMinor / 100, p.pricingCurrency)}
                            </span>
                          </>
                        ) : (
                          <span className="text-[12px] text-slate-400">价格未提供</span>
                        )}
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
              );
            })}
          </div>
        )}
      </section>

      {/* 信任信息 */}
      <section className="border-t border-black/5 bg-surface-canvas py-10">
        <div className="mx-auto grid max-w-6xl gap-4 px-5 sm:grid-cols-3">
          {[
            { icon: Download, t: "即时交付", d: "支付确认后按服务端授权获取数字商品" },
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
          公开店铺数据 · 商品与价格来自服务端，前端不计算金额、不展示示例商品，下单不会产生真实扣款。
        </p>
      </section>
    </div>
  );
}
