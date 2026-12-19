'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { formatMoney } from '../../../lib/order-api';
import {
  cancelBuyerCart,
  ensureBuyerCartSession,
  getBuyerCart,
  removeBuyerCartItem,
  updateBuyerCartItem,
  BuyerCartApiError,
  type BuyerCartViewResponse,
} from '../../../lib/buyer-cart-api';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import { BuyerShell } from '../../../components/buyer-shell';

const CSRF_COOKIE = 'gcos_buyer_csrf';

function readCsrfCookie(): string {
  if (typeof document === 'undefined') return '';
  const entry = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${CSRF_COOKIE}=`));
  return entry ? decodeURIComponent(entry.slice(CSRF_COOKIE.length + 1)) : '';
}

function messageOf(error: unknown): string {
  if (error instanceof BuyerCartApiError) {
    return error.requestId ? `${error.message}（request_id: ${error.requestId}）` : error.message;
  }
  if (error instanceof Error) return error.message;
  return '操作失败，请重试';
}

function isAuthError(error: unknown): boolean {
  return error instanceof BuyerCartApiError && (error.status === 401 || error.status === 403);
}

export default function BuyerCartPage() {
  const params = useParams<{ cartId: string }>();
  const router = useRouter();
  const [view, setView] = useState<BuyerCartViewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [csrfToken, setCsrfToken] = useState('');
  const [authGate, setAuthGate] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmCheckout, setConfirmCheckout] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError('');
      try {
        const next = await getBuyerCart(params.cartId, signal);
        setView(next);
        setCsrfToken(readCsrfCookie());
        setEmail(next.cart.buyerRef ?? '');
        setAuthGate(false);
      } catch (cause) {
        if (isAuthError(cause)) {
          setAuthGate(true);
          setError('请先验证买家邮箱后再管理购物车');
        } else if (!(cause instanceof BuyerCartApiError && cause.code === 'ABORTED')) {
          setError(messageOf(cause));
        }
      } finally {
        setLoading(false);
      }
    },
    [params.cartId],
  );

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function verifySession() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('请输入有效的邮箱地址');
      return;
    }
    setBusy('auth');
    setError('');
    try {
      const session = await ensureBuyerCartSession(email, abortRef.current?.signal);
      setCsrfToken(session.csrfToken);
      await load(abortRef.current?.signal);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(null);
    }
  }

  async function mutate(key: string, run: () => Promise<BuyerCartViewResponse>) {
    if (!csrfToken) {
      setAuthGate(true);
      setError('请先验证买家邮箱后再操作');
      return;
    }
    setBusy(key);
    setError('');
    try {
      setView(await run());
    } catch (cause) {
      if (isAuthError(cause)) {
        setAuthGate(true);
        setCsrfToken('');
        setError('买家会话已失效，请重新验证邮箱');
      } else {
        setError(messageOf(cause));
      }
    } finally {
      setBusy(null);
    }
  }

  function askCheckout() {
    if (view && view.cart.items.length > 1) {
      setError('当前单笔结算仅支持一件数字商品，请先移除多余商品。');
      return;
    }
    if (!view?.storeSlug || !view.anchorProductId) {
      setError('购物车未绑定可结算商品，请重新从商品页加入购物车');
      return;
    }
    setError('');
    setConfirmCheckout(true);
  }

  async function continueCheckout() {
    if (!view?.storeSlug || !view.anchorProductId) {
      setError('购物车未绑定可结算商品，请重新从商品页加入购物车');
      return;
    }
    // The frozen checkout always prepares a fresh Quote; its CartService
    // rejects a different Quote while an active cart exists. Cancel here via
    // our buyer-scoped API before handing off to the unchanged checkout page.
    if (view.cart.status === 'active') {
      if (!csrfToken) {
        setAuthGate(true);
        setError('请先验证买家邮箱后再结算');
        return;
      }
      setBusy('checkout');
      setError('');
      try {
        await cancelBuyerCart(params.cartId, {
          csrfToken,
          expectedVersion: view.cart.version,
        });
      } catch (cause) {
        setError(messageOf(cause));
        setBusy(null);
        return;
      }
      setBusy(null);
    }
    router.push(`/checkout/${view.storeSlug}/${view.anchorProductId}`);
  }

  if (loading && !view)
    return (
      <BuyerShell subtitle="购物车">
        <AsyncLoading label="购物车加载中…" />
      </BuyerShell>
    );
  if (error && !view) {
    return (
      <BuyerShell subtitle="购物车">
        <AsyncError message={error} onRetry={() => void load()} />
      </BuyerShell>
    );
  }
  if (!view)
    return (
      <BuyerShell subtitle="购物车">
        <AsyncEmpty message="购物车不存在" />
      </BuyerShell>
    );

  const cart = view.cart;
  const currency =
    view.pricingCurrency ?? view.checkoutInput?.pricingCurrency ?? cart.pricingCurrency ?? '';
  const readOnly = cart.status !== 'active';
  const subtotal = view.checkoutInput?.subtotalMinor ?? cart.subtotalMinor;

  return (
    <BuyerShell subtitle="购物车">
      <Link href={view.storeSlug ? `/s/${view.storeSlug}` : '/'} className="back-link">
        ← 返回店铺
      </Link>
      <h1>我的购物车</h1>
      <p className="subtle">
        <Link href="/cart/recover">从其他设备恢复购物车 →</Link>
      </p>
      <div className="alert alert-amber" role="status">
        当前单笔结算仅支持一件数字商品；可调整该商品数量，添加第二件商品会被服务端拒绝。
      </div>
      <p className="subtle">
        购物车编号 <code>{cart.cartId}</code> · 状态 {cart.status} · 版本 {cart.version} ·
        request_id {view.requestId}
      </p>

      {authGate && (
        <div className="card">
          <div className="field">
            <label>
              验证买家邮箱
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="buyer@example.com"
              />
            </label>
            <span className="field-hint">
              验证后方可修改购物车；该邮箱必须与购物车绑定的邮箱一致。
            </span>
          </div>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => void verifySession()}
            disabled={busy === 'auth'}
          >
            {busy === 'auth' ? '验证中…' : '验证并继续'}
          </button>
        </div>
      )}

      {error && view && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {readOnly && (
        <div className="alert alert-amber" role="status">
          该购物车已处于终态（{cart.status}），只能查看，不能再修改。
        </div>
      )}

      {cart.items.length === 0 ? (
        <AsyncEmpty
          message="购物车中没有商品"
          hint={view.storeSlug ? '返回店铺挑选数字商品后再来。' : undefined}
          action={
            view.storeSlug ? (
              <Link className="btn btn-outline" href={`/s/${view.storeSlug}`}>
                返回店铺
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="checkout-grid">
          <section className="card">
            <div className="card-head">
              <h2>商品清单</h2>
            </div>
            <ul className="cart-items" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {cart.items.map((item) => (
                <li
                  key={item.productId}
                  className="cart-item"
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 12,
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 0',
                    borderBottom: '1px solid var(--border, #ddd)',
                  }}
                >
                  <div>
                    <strong>{item.name}</strong>
                    <div className="subtle">
                      <code>{item.productId}</code> ·{' '}
                      {formatMoney(item.unitAmountMinor, item.pricingCurrency)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`减少 ${item.name} 数量`}
                      disabled={readOnly || !csrfToken || busy !== null || item.quantity <= 1}
                      onClick={() =>
                        void mutate('qty-down', () =>
                          updateBuyerCartItem(cart.cartId, item.productId, {
                            csrfToken,
                            quantity: item.quantity - 1,
                            expectedVersion: cart.version,
                          }),
                        )
                      }
                    >
                      −
                    </button>
                    <span aria-label="数量">{item.quantity}</span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`增加 ${item.name} 数量`}
                      disabled={readOnly || !csrfToken || busy !== null || item.quantity >= 99}
                      onClick={() =>
                        void mutate('qty-up', () =>
                          updateBuyerCartItem(cart.cartId, item.productId, {
                            csrfToken,
                            quantity: item.quantity + 1,
                            expectedVersion: cart.version,
                          }),
                        )
                      }
                    >
                      +
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      disabled={readOnly || !csrfToken || busy !== null}
                      onClick={() =>
                        void mutate(`remove-${item.productId}`, () =>
                          removeBuyerCartItem(cart.cartId, item.productId, {
                            csrfToken,
                            expectedVersion: cart.version,
                          }),
                        )
                      }
                    >
                      删除
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <aside className="card">
            <div className="card-head">
              <h2>费用明细（服务端）</h2>
            </div>
            <dl className="kv">
              <div>
                <dt>商品小计（checkout-input）</dt>
                <dd>{formatMoney(subtotal, currency)}</dd>
              </div>
              <div>
                <dt>商品金额（Quote 快照）</dt>
                <dd>{formatMoney(Number(view.amounts?.productAmountMinor ?? 0), currency)}</dd>
              </div>
              <div>
                <dt>买家平台服务费（Quote 快照）</dt>
                <dd>{formatMoney(Number(view.amounts?.buyerPlatformFeeMinor ?? 0), currency)}</dd>
              </div>
              <div>
                <dt>应付合计（Quote 快照）</dt>
                <dd>
                  <strong>
                    {formatMoney(
                      Number(view.amounts?.buyerPayableTotalMinor ?? subtotal),
                      currency,
                    )}
                  </strong>
                </dd>
              </div>
              <div>
                <dt>币种（服务端）</dt>
                <dd>{currency || '—'}</dd>
              </div>
            </dl>
            <div className="alert alert-amber">
              继续结算将进入现有结算链路并重新确认报价，当前购物车会被取消；不在此处创建订单或发起支付。
            </div>
            {confirmCheckout && (
              <div className="alert alert-amber" role="alertdialog">
                <strong>确认继续结算？</strong>
                <p>
                  继续结算会先取消当前购物车，然后由结算页以新的报价重新准备订单。购物车中的商品与数量
                  不会自动保留；取消或重新准备失败时，可返回商品页重新加入购物车。
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy !== null}
                    onClick={() => void continueCheckout()}
                  >
                    {busy === 'checkout' ? '处理中…' : '确认并继续结算'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={busy !== null}
                    onClick={() => {
                      setConfirmCheckout(false);
                      setError('');
                    }}
                  >
                    暂不结算
                  </button>
                </div>
                {error && view.storeSlug && view.anchorProductId && (
                  <p className="subtle">
                    取消或重新准备未成功？
                    <Link href={`/s/${view.storeSlug}/products/${view.anchorProductId}`}>
                      返回商品页重新加入购物车
                    </Link>
                  </p>
                )}
              </div>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy !== null || readOnly}
                onClick={askCheckout}
              >
                {busy === 'checkout' ? '处理中…' : '继续结算'}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={readOnly || !csrfToken || busy !== null}
                onClick={() =>
                  void mutate('cancel', () =>
                    cancelBuyerCart(cart.cartId, { csrfToken, expectedVersion: cart.version }),
                  )
                }
              >
                取消购物车
              </button>
            </div>
          </aside>
        </div>
      )}
    </BuyerShell>
  );
}
