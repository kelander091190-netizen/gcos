import Link from 'next/link';
import { headers } from 'next/headers';
import { TriangleAlert } from 'lucide-react';

import { getPublicProduct } from '@/lib/w3/api';
import { CheckoutForm } from '@/components/buyer/CheckoutForm';
import { buyerCopyFor, resolveBuyerLocale } from '../../../buyer-localization';

export const dynamic = 'force-dynamic';

/**
 * 结算入口 /checkout/{storeSlug}/{productId}。
 *
 * 商品信息只有一个来源：GET /public/stores/:slug/products/:id。
 * 该端点只返回「属于该店铺、已上架、类型为 digital」的商品，
 * 因此这里不需要、也不允许任何本地商品表或兜底数据。
 * 取不到就显示真实错误码与 request_id，绝不展示替代商品。
 */
export default async function CheckoutPage({
  params,
}: {
  params: Promise<{ slug: string; productId: string }>;
}) {
  const { slug, productId } = await params;
  // BUY-010: server-derived locale from the request header; same helper as all
  // other buyer transaction pages, no client-only navigator dependency.
  const locale = resolveBuyerLocale((await headers()).get('accept-language'));
  const res = await getPublicProduct(slug, productId);

  if (!res.ok || !res.data) {
    const code = res.ok ? 'ORDER_PRODUCT_NOT_FOUND' : res.error.code;
    const requestId = res.ok ? res.request_id : res.error.request_id;
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 text-center">
        <TriangleAlert className="h-6 w-6 text-amber-500" />
        <h1 className="mt-3 text-[17px] font-semibold text-ink">无法打开这个结算页</h1>
        <p className="mt-2 text-[12px] leading-6 text-slate-500">
          服务端返回 <code className="rounded bg-slate-100 px-1 font-mono">{code}</code>
          ，request_id 为 <code className="rounded bg-slate-100 px-1 font-mono">{requestId}</code>。
        </p>
        <p className="mt-1.5 text-[11px] leading-5 text-slate-400">
          可能原因：店铺未公开、商品已下架、商品不属于该店铺，或该商品不是可在线结算的数字商品。
          这里不会展示任何替代商品。
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex h-9 items-center rounded-lg bg-brand-600 px-4 text-[12px] text-white"
        >
          返回 GCOS 首页
        </Link>
      </div>
    );
  }

  const amountStatus = res.data.amountStatus;
  const amountUnavailable = Boolean(amountStatus && amountStatus !== "OK");

  return (
    <>
      {amountUnavailable && (
        <div className="mx-auto mb-4 max-w-5xl rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[11.5px] leading-6 text-amber-800">
          服务端金额状态为 {amountStatus}，金额不可用。结算页不会显示金额数字；提交后以服务端 Quote 返回为准。
        </div>
      )}
      <p className="mx-auto mb-2 max-w-5xl text-[11px] text-slate-500" data-testid="checkout-locale-note">
        {buyerCopyFor(locale).checkout} · {locale}
      </p>
      <CheckoutForm
        slug={slug}
        productId={res.data.id}
        productName={res.data.name}
        amountMinor={amountUnavailable ? null : res.data.amountMinor}
        currency={res.data.pricingCurrency}
        category={res.data.category}
        description={res.data.description}
      />
    </>
  );
}
