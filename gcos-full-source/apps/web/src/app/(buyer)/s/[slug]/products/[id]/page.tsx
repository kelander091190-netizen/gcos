import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, AlertTriangle, Info } from "lucide-react";
import { Badge } from "@/components/ui/primitives";
import { presentMoney } from "@gcos/shared";

import { getPublicProduct, type PublicProductDetail } from "@/lib/w3/api";

export const dynamic = "force-dynamic";

/**
 * 公开商品详情页 /s/{slug}/products/{id}。
 * 唯一数据来源：GET /public/stores/:slug/products/:id（服务端按 slug+id 校验店铺归属，
 * 只返回已上架的数字商品）。
 * - 之前此页是硬编码的本地示例商品表 + 虚构店铺名与未验证的商业承诺，已整体删除；
 * - 现在只渲染服务端返回的字段；失败时显示 code + request_id，绝不回落示例商品。
 */
function priceLabel(p: PublicProductDetail): string | null {
  if (p.amountStatus === "OK" && p.displayAmount) return p.displayAmount;
  if (p.amountStatus && p.amountStatus !== "OK") return null;
  const presentation = presentMoney(p.amountMinor, p.pricingCurrency);
  return presentation.valid ? presentation.displayAmount : null;
}

export default async function BuyerProductPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  const res = await getPublicProduct(slug, id);

  if (!res.ok) {
    const code = res.error.code;
    const requestId = res.error.request_id;
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 text-center">
        <AlertTriangle className="h-8 w-8 text-amber-500" />
        <h1 className="mt-3 text-[17px] font-semibold text-ink">商品暂不可查看</h1>
        <p className="mt-2 text-[12px] leading-6 text-slate-500">
          服务端返回 <code className="rounded bg-slate-100 px-1 font-mono">{code}</code>
          ，request_id 为 <code className="rounded bg-slate-100 px-1 font-mono">{requestId}</code>。
        </p>
        <p className="mt-1.5 text-[11px] leading-5 text-slate-400">
          可能原因：商品不存在、已下架、店铺不公开或服务暂不可用。这里不会展示任何示例商品。
        </p>
        <Link
          href={`/s/${slug}`}
          className="mt-5 inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> 返回店铺
        </Link>
      </div>
    );
  }

  const p = res.data;
  if (!p) notFound();

  const price = priceLabel(p);

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <Link href={`/s/${slug}`} className="inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> 返回店铺
      </Link>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <div className="flex h-72 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700">
            <span className="text-[80px] font-bold text-white/20">{p.name.slice(0, 1)}</span>
          </div>
          <p className="mt-3 text-[10.5px] text-slate-400">
            商品封面与预览图需服务端文件授权后展示；当前未接入封面资源，故不显示任何示例图片。
          </p>
        </div>

        <div>
          <div className="flex items-center gap-2">
            {p.category ? <Badge tone="slate">{p.category}</Badge> : <Badge tone="slate">数字商品</Badge>}
            <span className="text-[11px] text-slate-400">/s/{slug}</span>
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink">{p.name}</h1>
          {p.description ? (
            <p className="mt-3 text-[13px] leading-7 text-slate-600">{p.description}</p>
          ) : (
            <p className="mt-3 text-[12px] leading-6 text-slate-400">服务端未提供商品描述。</p>
          )}

          <div className="mt-5 flex items-baseline gap-2">
            {price ? (
              <span className="text-3xl font-bold tabular-nums text-ink">{price}</span>
            ) : (
              <span className="text-[13px] text-amber-600">
                {p.amountStatus && p.amountStatus !== "OK"
                  ? `金额不可用（${p.amountStatus}）`
                  : "价格未提供"}
              </span>
            )}
            <span className="text-[12px] text-slate-400">{p.pricingCurrency}</span>
          </div>

          {p.amountStatus && p.amountStatus !== "OK" && (
            <p className="mt-2 text-[11px] leading-5 text-amber-700">
              服务端金额状态为 {p.amountStatus}，金额不可用。已隐藏金额数字，不以示例或固定换算代替。
            </p>
          )}

          <Link
            href={`/checkout/${slug}/${p.id}`}
            className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[14px] font-semibold text-white transition hover:bg-ink-soft"
          >
            去结算 <ArrowRightIcon />
          </Link>

          <div className="mt-4 flex items-start gap-2 rounded-xl border border-surface-line p-3.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <p className="text-[11px] leading-5 text-slate-500">
              交付方式、支付通道、售后与退款规则以结算页、订单页及商户公示的服务端条款为准，
              本页不作任何时效、资质或退款承诺。
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function ArrowRightIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
