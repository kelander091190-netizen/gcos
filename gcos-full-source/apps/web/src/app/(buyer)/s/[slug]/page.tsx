import Link from "next/link";
import { ArrowRight, AlertTriangle, PackageOpen, Info } from "lucide-react";
import { Badge } from "@/components/ui/primitives";
import { presentMoney } from "@gcos/shared";

import { getPublicStoreProducts, type PublicProductDetail } from "@/lib/w3/api";

export const dynamic = "force-dynamic";

/**
 * 公开店铺页 /s/{slug}。
 * 商品只来自 GET /public/stores/:slug/products（无需凭证）。
 * 三态：live（服务端返回商品）/ empty（公开店铺暂无在售商品）/ error（店铺不公开或服务不可用）。
 * 失败时显示明确错误态与 request_id，绝不回落本地示例商品（参照 W3 render.tsx 的
 * live/demo/unavailable 不回落 demo 范式）。
 *
 * 金额：优先使用服务端统一货币合同给出的 display_amount（amount_status === 'OK'）；
 * 服务端未返回时回落到 @gcos/shared 的 presentMoney（按币种小数位），绝不固定除以 100。
 * 两者都不可用时显示「价格未提供」，不伪造 0。
 */
function priceLabel(p: PublicProductDetail): string | null {
  if (p.amountStatus === "OK" && p.displayAmount) return p.displayAmount;
  if (p.amountStatus && p.amountStatus !== "OK") return null;
  const presentation = presentMoney(p.amountMinor, p.pricingCurrency);
  return presentation.valid ? presentation.displayAmount : null;
}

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
                  <p className="mt-0.5 text-[11.5px] text-white/50">公开店铺 · /s/{slug}</p>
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
            <p className="mt-1 text-[12px] text-slate-500">仅展示服务端返回的已上架商品。</p>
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
              const price = priceLabel(p);
              return (
                <div
                  key={p.id}
                  className="group overflow-hidden rounded-2xl border border-surface-line bg-white shadow-card transition hover:-translate-y-0.5 hover:shadow-pop"
                >
                  <Link href={`/s/${slug}/products/${p.id}`}>
                    <div className="relative flex h-40 items-center justify-center bg-gradient-to-br from-brand-500 to-brand-700">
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
                        {price ? (
                          <span className="text-[15px] font-semibold tabular-nums text-ink">{price}</span>
                        ) : (
                          <span className="text-[12px] text-amber-600">
                            {p.amountStatus && p.amountStatus !== "OK"
                              ? `金额不可用（${p.amountStatus}）`
                              : "价格未提供"}
                          </span>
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

      {/* 中性说明：不承诺任何未经核验的交付/支付/售后时效 */}
      <section className="border-t border-black/5 bg-surface-canvas py-10">
        <div className="mx-auto flex max-w-6xl items-start gap-2.5 px-5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          <p className="text-[11px] leading-6 text-slate-500">
            本页只展示服务端返回的商品与金额。交付方式、支付通道、售后与退款规则以订单页与商户公示的服务端条款为准，
            本页不作任何时效或资质承诺。
          </p>
        </div>
        <p className="mx-auto mt-4 max-w-6xl px-5 text-[10.5px] text-slate-400">
          公开店铺数据 · 商品与价格来自服务端，前端不计算金额、不展示示例商品。
        </p>
      </section>
    </div>
  );
}
