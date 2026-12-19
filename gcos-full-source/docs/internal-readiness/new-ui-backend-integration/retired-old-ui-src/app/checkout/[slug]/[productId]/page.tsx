'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  getPublicProduct,
  isOk,
  formatMoney,
  type PublicProductView,
} from '../../../../lib/order-api';
import {
  ensureBuyerSession,
  prepareBuyerCheckout,
  checkoutWithBuyerSession,
  BuyerCheckoutError,
  buyerCheckoutStatus,
  type BuyerCartPrepareView,
  type BuyerCheckoutResultView,
} from '../../../../lib/buyer-checkout-api';
import { AsyncError, AsyncLoading } from '../../../../components/async-state';
import { BuyerShell } from '../../../../components/buyer-shell';

interface PreparedState {
  csrfToken: string;
  view: BuyerCartPrepareView;
}

function makeIdempotencyKey(): string {
  // assertIdempotencyKey() accepts 8-128 chars of [A-Za-z0-9._:-].
  return `buyer-${globalThis.crypto.randomUUID()}`;
}

function resolveRegionCode(): string {
  const part =
    typeof navigator !== 'undefined' ? (navigator.language ?? '').split('-')[1] : undefined;
  return part && /^[A-Za-z]{2}$/.test(part) ? part.toUpperCase() : 'CN';
}

function messageOf(error: unknown): string {
  if (error instanceof BuyerCheckoutError) return error.message;
  if (error instanceof Error) return error.message;
  return '操作失败，请重试';
}

export default function CheckoutPage() {
  const params = useParams<{ slug: string; productId: string }>();
  const router = useRouter();
  const [product, setProduct] = useState<PublicProductView | null>(null);
  const [productError, setProductError] = useState('');
  const [productReload, setProductReload] = useState(0);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedState | null>(null);
  const [needReconfirm, setNeedReconfirm] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    setProduct(null);
    setProductError('');
    (async () => {
      const r = await getPublicProduct(params.slug, params.productId);
      if (!active) return;
      if (isOk(r)) setProduct(r.data);
      else setProductError(r.error.message);
    })();
    return () => {
      active = false;
    };
  }, [params.slug, params.productId, productReload]);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function run(keyArg: string | null, existing: PreparedState | null): Promise<void> {
    setSubmitting(true);
    setError('');
    setNeedReconfirm(false);

    const controller = new AbortController();
    abortRef.current = controller;
    let key = keyArg ?? makeIdempotencyKey();
    if (key !== keyArg) setIdempotencyKey(key);
    let current = existing;
    const regionCode = resolveRegionCode();

    try {
      let result: BuyerCheckoutResultView | undefined;
      // One automatic session refresh on 401/403. A fresh preparation needs a
      // fresh idempotency key because the old Quote token cannot be recovered.
      for (let authAttempt = 0; authAttempt < 2; authAttempt += 1) {
        try {
          if (!current) {
            const session = await ensureBuyerSession(email, controller.signal);
            const preparedResult = await prepareBuyerCheckout(
              {
                csrfToken: session.csrfToken,
                buyerEmail: email,
                storeSlug: params.slug,
                productId: params.productId,
                idempotencyKey: key,
                regionCode,
              },
              controller.signal,
            );
            current = { csrfToken: session.csrfToken, view: preparedResult };
            setPrepared(current);
          }

          const checkout = await checkoutWithBuyerSession(
            {
              csrfToken: current.csrfToken,
              idempotencyKey: key,
              accessToken: current.view.accessToken,
              cartId: current.view.cartId,
              quoteId: current.view.quoteId,
              cartVersion: current.view.cartVersion,
              termsVersion: current.view.termsVersion,
              regionCode: current.view.regionCode,
            },
            controller.signal,
          );
          result = checkout;
          break;
        } catch (cause) {
          const status = buyerCheckoutStatus(cause);
          if ((status === 401 || status === 403) && authAttempt === 0) {
            setPrepared(null);
            current = null;
            key = makeIdempotencyKey();
            setIdempotencyKey(key);
            continue;
          }
          throw cause;
        }
      }

      if (!result?.orderNo || !result.accessTokenReturned || !result.accessToken) {
        throw new Error('未获得订单访问凭证，请重新确认订单后再试');
      }
      // One-time plaintext order credential: sessionStorage only, never URL.
      sessionStorage.setItem(`gcos_order_${result.orderNo}`, result.accessToken);
      router.push(`/pay/${result.orderNo}`);
    } catch (cause) {
      if (buyerCheckoutStatus(cause) === 409) {
        setError('订单或报价已变更，请重新确认订单后再继续。');
        setNeedReconfirm(true);
      } else if (controller.signal.aborted) {
        setError('请求已取消');
      } else {
        setError(messageOf(cause));
      }
    } finally {
      setSubmitting(false);
      abortRef.current = null;
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('请输入有效的邮箱地址');
      return;
    }
    void run(idempotencyKey, prepared);
  }

  function reconfirm() {
    setPrepared(null);
    setNeedReconfirm(false);
    setError('');
    const key = makeIdempotencyKey();
    setIdempotencyKey(key);
    void run(key, null);
  }

  return (
    <BuyerShell subtitle="结算">
      <Link href={`/s/${params.slug}/products/${params.productId}`} className="back-link">
        ← 返回商品
      </Link>
      <h1>确认订单</h1>
      <div className="alert alert-amber">
        本流程为<strong>模拟支付</strong>，不会真实扣款或发生资金转移。
      </div>
      {error && (
        <div className="alert alert-error">
          <span>{error}</span>
          {needReconfirm && (
            <button className="btn btn-sm" type="button" onClick={reconfirm} disabled={submitting}>
              重新确认订单
            </button>
          )}
          {!needReconfirm && (
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => void run(idempotencyKey, prepared)}
              disabled={submitting}
            >
              重试
            </button>
          )}
        </div>
      )}
      {productError ? (
        <AsyncError
          message={`商品信息加载失败：${productError}`}
          onRetry={() => setProductReload((n) => n + 1)}
        />
      ) : !product ? (
        <AsyncLoading label="商品信息加载中…" />
      ) : (
        <div className="checkout-grid">
          <div className="card">
            <div className="card-head">
              <h2>商品信息</h2>
            </div>
            <dl className="kv">
              <div>
                <dt>商品名称</dt>
                <dd>{product.name}</dd>
              </div>
              <div>
                <dt>价格（服务端）</dt>
                <dd>
                  <strong>{formatMoney(product.amount_minor, product.pricing_currency)}</strong>
                </dd>
              </div>
              <div>
                <dt>类型</dt>
                <dd>数字商品</dd>
              </div>
              {prepared && (
                <>
                  <div>
                    <dt>报价编号</dt>
                    <dd>
                      <code>{prepared.view.quoteId}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>应付金额（服务端报价）</dt>
                    <dd>
                      <strong>
                        {formatMoney(
                          Number(prepared.view.amounts.buyerPayableTotalMinor),
                          prepared.view.pricingCurrency,
                        )}
                      </strong>
                    </dd>
                  </div>
                  <div>
                    <dt>区域</dt>
                    <dd>{prepared.view.regionCode}</dd>
                  </div>
                </>
              )}
            </dl>
          </div>
          <form className="card" onSubmit={submit}>
            <div className="card-head">
              <h2>买家信息</h2>
            </div>
            <div className="field">
              <label>
                接收交付的邮箱
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="buyer@example.com"
                  required
                />
              </label>
              <span className="field-hint">
                凭证与下载链接将在页面中安全展示；邮件通知后续版本开放。
              </span>
            </div>
            <button className="btn btn-primary btn-lg" type="submit" disabled={submitting}>
              {submitting ? '确认订单中…' : '确认订单并前往模拟支付'}
            </button>
          </form>
        </div>
      )}
    </BuyerShell>
  );
}
