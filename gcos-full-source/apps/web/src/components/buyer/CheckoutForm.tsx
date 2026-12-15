'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, AlertCircle, Loader2, ArrowRight, ShieldCheck, Check } from 'lucide-react';
import { apiPost, API_PATHS, buyerCsrfHeaders, DEMO_MODE } from '@/lib/api-client';
import { writeOrderAccessToken } from '@/lib/buyer-order-credential';
import { describeError } from '@/lib/errors';
import { formatMoney } from '@/lib/w3/render';

const REGIONS = ['JP', 'SG', 'HK', 'TW', 'KR', 'US', 'GB', 'AU'];

/** 服务端 prepare 返回的权威金额（最小单位整数的十进制字符串）。 */
interface ServerAmounts {
  productAmountMinor: string;
  buyerPlatformFeeMinor: string;
  buyerPayableTotalMinor: string;
}

/**
 * prepare 一次性返回的 Quote 凭据与版本，全部用于下一次 checkout 请求。
 * accessToken 只保存在组件内存中，绝不进 URL、日志或持久化存储。
 */
interface QuoteCredential {
  cartId: string;
  quoteId: string;
  cartVersion: number;
  termsVersion: string;
  regionCode: string;
  accessToken: string;
}

interface PrepareResult extends QuoteCredential {
  amounts?: ServerAmounts;
  pricingCurrency?: string;
}

interface CheckoutResult {
  orderNo?: string;
  /** 服务端只在首次成功时返回一次；幂等重放时没有该字段。 */
  accessToken?: string;
  accessTokenReturned?: boolean;
}

/**
 * 公开 Checkout。契约流程：
 *   1) POST /buyer/carts/prepare  （storeSlug, productId, buyerEmail, idempotencyKey, regionCode）
 *      + 买家会话 CSRF（x-csrf-token）
 *   2) POST /buyer/checkout，body 只含 cartId / quoteId / cartVersion / termsVersion / regionCode，
 *      headers 带 `Authorization: Bearer <prepare.accessToken>`、新的 `Idempotency-Key` 与买家 CSRF。
 * 两步各用独立幂等键；Quote accessToken 只存内存，订单 accessToken 只存 sessionStorage（键含 orderNo）。
 *
 * 金额纪律：提交前只展示商品系统给出的商品金额；平台费与应付总额必须等
 * prepare 返回服务端 Quote 后才显示，绝不在前端自行相加。
 */
export function CheckoutForm({
  slug,
  productId,
  productName,
  amountMinor,
  currency,
  category,
  description,
}: {
  slug: string;
  productId: string;
  productName: string;
  /** 最小货币单位整数；null 表示服务端未给出可解析金额，界面不得显示任何数字。 */
  amountMinor: number | null;
  currency: string;
  category: string | null;
  description: string | null;
}) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [region, setRegion] = useState('JP');
  const [agree, setAgree] = useState(false);
  const [state, setState] = useState<'idle' | 'submitting' | 'error'>('idle');
  const [err, setErr] = useState<{ code: string; message: string; requestId: string } | null>(null);
  const [serverAmounts, setServerAmounts] = useState<{
    amounts: ServerAmounts;
    currency: string;
  } | null>(null);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  const canSubmit = emailValid && agree && state !== 'submitting';

  const productPriceLabel = formatMoney(amountMinor, currency);
  const serverProductLabel = serverAmounts
    ? formatMoney(Number(serverAmounts.amounts.productAmountMinor), serverAmounts.currency)
    : undefined;
  const serverFeeLabel = serverAmounts
    ? formatMoney(Number(serverAmounts.amounts.buyerPlatformFeeMinor), serverAmounts.currency)
    : undefined;
  const serverPayableLabel = serverAmounts
    ? formatMoney(Number(serverAmounts.amounts.buyerPayableTotalMinor), serverAmounts.currency)
    : undefined;

  function newIdempotencyKey() {
    // 仅用于幂等，不含任何敏感信息
    const rnd =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return `co-${rnd}`;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setState('submitting');
    setErr(null);

    const fail = (code: string, message: string, requestId: string) => {
      setErr({ code, message, requestId });
      setState('error');
    };

    // 步骤 1：准备 Quote（需要买家会话 CSRF）。
    const prepared = await apiPost<PrepareResult>(
      API_PATHS.buyer.buyer_carts_prepare_post,
      {
        storeSlug: slug,
        productId,
        buyerEmail: email,
        idempotencyKey: newIdempotencyKey(),
        regionCode: region,
      },
      buyerCsrfHeaders(),
    );

    if (!prepared.ok) {
      const meta = describeError(prepared.error.code, prepared.error.message);
      fail(prepared.error.code, meta.message, prepared.error.request_id);
      return;
    }

    const q = prepared.data;
    /** 只有服务端真的给出完整 Quote 凭据与金额结构时才继续。 */
    if (
      !q ||
      !q.cartId ||
      !q.quoteId ||
      typeof q.cartVersion !== 'number' ||
      !q.termsVersion ||
      !q.accessToken ||
      !q.regionCode
    ) {
      fail(
        'CHECKOUT_QUOTE_INCOMPLETE',
        '服务端未返回完整的 Quote 凭据（quoteId/cartVersion/termsVersion/accessToken），已停止下单，不伪造字段。',
        prepared.request_id,
      );
      return;
    }

    if (q.amounts && typeof q.pricingCurrency === 'string') {
      setServerAmounts({ amounts: q.amounts, currency: q.pricingCurrency });
    }

    // 步骤 2：用与 prepare 不同的新幂等键提交 checkout；凭据只走 header，不进 body/URL。
    const checkoutKey = newIdempotencyKey();
    const checkout = await apiPost<CheckoutResult>(
      API_PATHS.buyer.buyer_checkout_post,
      {
        cartId: q.cartId,
        quoteId: q.quoteId,
        cartVersion: q.cartVersion,
        termsVersion: q.termsVersion,
        regionCode: q.regionCode,
      },
      {
        ...buyerCsrfHeaders(),
        authorization: `Bearer ${q.accessToken}`,
        'idempotency-key': checkoutKey,
      },
    );

    // Quote 凭据使用完毕即丢弃（组件内不保留引用）。
    q.accessToken = '';

    if (!checkout.ok) {
      const meta = describeError(checkout.error.code, checkout.error.message);
      fail(checkout.error.code, meta.message, checkout.error.request_id);
      return;
    }

    const orderNo = checkout.data?.orderNo;
    if (!orderNo) {
      fail(
        'CHECKOUT_ORDER_MISSING',
        '服务端未返回订单号，无法进入支付页；这里不会伪造订单。',
        checkout.request_id,
      );
      return;
    }

    // 订单 accessToken 只在首次成功时返回；写入 sessionStorage（键含 orderNo），
    // 供支付页凭订单号查询权威金额。幂等重放没有 token 时不写空值，支付页保持中性态。
    writeOrderAccessToken(orderNo, checkout.data?.accessToken);
    router.push(`/pay/${orderNo}`);
  }

  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      <Link href={`/s/${slug}`} className="text-[12px] text-slate-500 hover:text-ink">
        ← 返回店铺
      </Link>

      <h1 className="mt-4 text-xl font-bold tracking-tight text-ink">结账</h1>
      <p className="mt-1 text-[12px] text-slate-500">
        确认信息后进入支付。买家无需注册账户即可下单。
      </p>

      <form onSubmit={submit} className="mt-7 grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <div className="rounded-2xl border border-surface-line p-5">
            <div className="text-[13px] font-semibold text-ink">联系信息</div>
            <p className="mt-1 text-[11.5px] text-slate-500">
              订单凭证与下载授权将发送至此邮箱，请确保可正常接收。
            </p>
            <div className="mt-4">
              <label htmlFor="b-email" className="mb-1.5 block text-xs font-medium text-slate-700">
                邮箱 <span className="text-up">*</span>
              </label>
              <input
                id="b-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-10 w-full rounded-lg border border-surface-line px-3 text-[13px] outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              />
              {email && !emailValid && (
                <p className="mt-1 text-[11px] text-up">请输入有效的邮箱地址</p>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-surface-line p-5">
            <div className="text-[13px] font-semibold text-ink">地区</div>
            <p className="mt-1 text-[11.5px] text-slate-500">
              用于税费与合规判定。跨境交易可能按当地法规处理。
            </p>
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="mt-4 h-10 w-full rounded-lg border border-surface-line px-3 text-[13px] outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
            >
              {REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-2xl border border-surface-line p-5">
            <div className="text-[13px] font-semibold text-ink">支付方式</div>
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div className="text-[11.5px] leading-6 text-amber-800">
                  当前为演示构型：<strong>支付为模拟状态（MOCK_ONLY）</strong>，
                  不产生真实扣款。真实支付需 Provider 书面批准并完成逐市场审查后开放。
                </div>
              </div>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={agree}
              onChange={(e) => setAgree(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-400"
            />
            <span className="text-[11.5px] leading-5 text-slate-600">
              我已阅读并同意{' '}
              <Link href="/legal/terms" className="text-brand-600 underline">
                服务条款
              </Link>{' '}
              与{' '}
              <Link href="/legal/privacy" className="text-brand-600 underline">
                隐私政策
              </Link>
              ， 并理解数字商品交付后不支持退款。
            </span>
          </label>
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-2xl border border-surface-line p-5">
            <div className="text-[13px] font-semibold text-ink">订单摘要</div>
            <div className="mt-4 flex items-start gap-3 border-b border-surface-line pb-4">
              <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-brand-50 text-[16px] font-bold text-brand-600">
                {productName.slice(0, 1)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-medium text-ink">{productName}</div>
                <div className="text-[11px] text-slate-400">{category ?? '数字商品'}</div>
                {description ? (
                  <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-slate-400">
                    {description}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="mt-4 space-y-2 text-[12px]">
              <div className="flex justify-between">
                <span className="text-slate-500">商品金额</span>
                <span className="tabular-nums text-ink">
                  {serverProductLabel ?? productPriceLabel ?? '价格以服务端返回为准'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">平台服务费</span>
                <span className={serverFeeLabel ? 'tabular-nums text-ink' : 'text-slate-400'}>
                  {serverFeeLabel ?? '提交后由服务端结算'}
                </span>
              </div>
              <div className="flex justify-between border-t border-surface-line pt-2">
                <span className="font-medium text-ink">应付</span>
                <span
                  className={
                    serverPayableLabel
                      ? 'text-base font-semibold tabular-nums text-ink'
                      : 'text-[11px] text-slate-400'
                  }
                >
                  {serverPayableLabel ?? '以服务端结算为准'}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={!canSubmit}
              className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[13.5px] font-semibold text-white transition hover:bg-ink-soft disabled:cursor-not-allowed disabled:opacity-40"
            >
              {state === 'submitting' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> 提交中
                </>
              ) : (
                <>
                  确认并支付 <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>

            {state === 'error' && err && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3">
                <div className="text-[11.5px] font-medium text-red-800">{err.message}</div>
                <div className="mt-1 font-mono text-[10px] text-red-500">
                  {err.code} · {err.requestId}
                </div>
              </div>
            )}

            <div className="mt-4 space-y-1.5 text-[10.5px] text-slate-400">
              <div className="flex items-center gap-1.5">
                <Lock className="h-3 w-3" /> 支付通道由服务端配置决定（当前环境为模拟通道，不接入真实资金）
              </div>
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="h-3 w-3" /> 不在此页面收集或保存任何卡信息
              </div>
              <div className="flex items-center gap-1.5">
                <Check className="h-3 w-3" /> 下单即生成可查询的订单号
              </div>
            </div>
          </div>

          {DEMO_MODE && (
            <p className="mt-3 px-1 text-[10.5px] leading-5 text-slate-400">
              未配置后端时提交会返回真实连接失败，不会生成订单或跳转支付页。
            </p>
          )}
        </aside>
      </form>
    </div>
  );
}
