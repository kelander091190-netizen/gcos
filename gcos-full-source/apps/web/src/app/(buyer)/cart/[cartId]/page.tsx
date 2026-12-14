'use client';

/**
 * 买家购物车（Phase32 / GAP-FE-04 闭合）。
 * 真实契约：GET /buyer/carts/:cartId 展示；PATCH .../items/:productId（quantity+expectedVersion）
 * 改数量；DELETE .../items/:productId?expectedVersion=N 移除。全部经 BuyerSessionGuard + CSRF。
 * 版本冲突（CART_VERSION_CONFLICT）明确提示重试，不用本地 state 冒充服务端持久化。
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Trash2,
  ArrowRight,
  AlertTriangle,
  ShoppingBag,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Badge, Button, Card, CardBody } from '@/components/ui/primitives';
import { apiGet, apiPatch, apiDelete, DEMO_MODE } from '@/lib/api-client';
import { API_PATHS, fillPath } from '@/lib/api-endpoints';
import { describeError } from '@/lib/errors';
import { formatMoney } from '@/lib/utils';

interface CartItem {
  productId: string;
  name: string;
  description: string | null;
  quantity: number;
  unitAmountMinor: number;
  pricingCurrency: string;
  version: number;
}

interface CartView {
  cartId: string;
  status: string;
  items: CartItem[];
  subtotalMinor: number;
  pricingCurrency: string | null;
  checkoutReady: boolean;
  version: number;
}

type Status = 'loading' | 'ready' | 'error' | 'auth_required';

export default function CartPage() {
  const params = useParams<{ cartId: string }>();
  const cartId = params?.cartId ?? '';
  const [state, setState] = useState<Status>('loading');
  const [cart, setCart] = useState<CartView | null>(null);
  const [error, setError] = useState<{ code: string; message: string; requestId: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!cartId) return;
    if (DEMO_MODE) {
      setState('ready');
      setCart(null);
      return;
    }
    setState('loading');
    setError(null);
    const res = await apiGet<CartView>(
      fillPath(API_PATHS.buyer.buyer_carts_cartId_get, { cartId }),
    );
    if (res.ok) {
      setCart(res.data);
      setState('ready');
      return;
    }
    const code = res.error.code;
    if (
      code === 'BUYER_SESSION_INVALID' ||
      code === 'AUTH_UNAUTHENTICATED' ||
      code === 'AUTH_SESSION_EXPIRED'
    ) {
      setState('auth_required');
      return;
    }
    setError({
      code,
      message: describeError(code, res.error.message).message,
      requestId: res.error.request_id,
    });
    setState('error');
  }, [cartId]);

  useEffect(() => {
    void load();
  }, [load]);

  function applyFailure(code: string, message: string, requestId: string) {
    setError({ code, message: describeError(code, message).message, requestId });
    if (
      code === 'CART_VERSION_CONFLICT' ||
      code === 'BUYER_SESSION_INVALID' ||
      code === 'AUTH_SESSION_EXPIRED'
    ) {
      void load();
    }
  }

  async function setQuantity(productId: string, quantity: number) {
    if (!cart || busy) return;
    setBusy(true);
    const res = await apiPatch<CartView>(
      fillPath(API_PATHS.buyer.buyer_carts_cartId_items_productId_patch, { cartId, productId }),
      { quantity, expectedVersion: cart.version },
    );
    setBusy(false);
    if (res.ok) {
      setCart(res.data);
      return;
    }
    applyFailure(res.error.code, res.error.message, res.error.request_id);
  }

  async function remove(productId: string) {
    if (!cart || busy) return;
    setBusy(true);
    const path = `${fillPath(API_PATHS.buyer.buyer_carts_cartId_items_productId_delete, { cartId, productId })}?expectedVersion=${cart.version}`;
    const res = await apiDelete<CartView>(path);
    setBusy(false);
    if (res.ok) {
      setCart(res.data);
      return;
    }
    applyFailure(res.error.code, res.error.message, res.error.request_id);
  }

  if (state === 'loading') {
    return (
      <div className="mx-auto max-w-4xl px-5 py-10" role="status" data-testid="resource-loading">
        <div className="flex items-center gap-2 text-[12px] text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          正在从服务端读取购物车…
        </div>
      </div>
    );
  }

  if (state === 'auth_required') {
    return (
      <div className="mx-auto max-w-md px-5 py-16">
        <Card className="border-amber-200">
          <CardBody className="text-[12px] text-amber-800">
            请先登录以查看您的购物车。
            <Link href="/login" className="ml-2 text-brand-600 hover:underline">
              去登录
            </Link>
          </CardBody>
        </Card>
      </div>
    );
  }

  if (state === 'error' && error) {
    return (
      <div className="mx-auto max-w-4xl px-5 py-10">
        <Card className="border-red-200" data-testid="resource-error">
          <CardBody className="flex flex-wrap items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-up" />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-red-800">购物车加载失败</div>
              <div className="mt-1 text-[12px] text-red-700">{error.message}</div>
              <div className="mt-2 font-mono text-[10px] text-slate-500">
                {error.code} · request_id: {error.requestId}
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void load()}>
              <RefreshCw className="mr-1 h-3.5 w-3.5" />
              重试
            </Button>
          </CardBody>
        </Card>
      </div>
    );
  }

  const items = cart?.items ?? [];
  const currency = cart?.pricingCurrency ?? 'USD';

  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">购物车</h1>
          <p className="mt-1 font-mono text-[11px] text-slate-400">
            cart {cartId} · version {cart?.version ?? '—'}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void load()} data-testid="cart-retry">
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          刷新
        </Button>
      </div>

      {error && state === 'ready' && (
        <Card className="mt-4 border-amber-200">
          <CardBody className="text-[12px] text-amber-800">
            {error.message}（{error.code}）
          </CardBody>
        </Card>
      )}

      {state === 'ready' && items.length === 0 ? (
        <div
          className="mt-6 rounded-2xl border border-dashed border-surface-line p-12 text-center"
          data-testid="resource-empty"
        >
          <ShoppingBag className="mx-auto h-8 w-8 text-slate-200" />
          <p className="mt-3 text-[13px] text-slate-500">
            {DEMO_MODE ? '演示模式：不请求真实接口。' : '购物车是空的'}
          </p>
          {!DEMO_MODE && (
            <Link
              href="/"
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-[12.5px] font-medium text-white"
            >
              去逛逛 <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
          <div className="space-y-3" data-testid="cart-items">
            {items.map((item) => (
              <div
                key={item.productId}
                className="flex items-center gap-4 rounded-2xl border border-surface-line bg-white p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-ink">{item.name}</div>
                  <div className="mt-0.5 font-mono text-[10.5px] text-slate-400">
                    {item.productId}
                  </div>
                  <div className="mt-1 text-[12px] tabular-nums text-slate-600">
                    {formatMoney(Number(item.unitAmountMinor) / 100, item.pricingCurrency)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy || item.quantity <= 1}
                    onClick={() => void setQuantity(item.productId, item.quantity - 1)}
                    aria-label="减少数量"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </Button>
                  <span
                    className="w-6 text-center text-[13px] tabular-nums"
                    data-testid={`cart-qty-${item.productId}`}
                  >
                    {item.quantity}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy || item.quantity >= 99}
                    onClick={() => void setQuantity(item.productId, item.quantity + 1)}
                    aria-label="增加数量"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void remove(item.productId)}
                  aria-label="移除商品"
                >
                  <Trash2 className="h-4 w-4 text-slate-400" />
                </Button>
              </div>
            ))}
          </div>
          <div>
            <Card>
              <CardBody>
                <div className="text-[13px] font-semibold text-ink">订单摘要</div>
                <div className="mt-3 flex justify-between text-[12px]">
                  <span className="text-slate-500">商品小计</span>
                  <span className="tabular-nums text-ink">
                    {formatMoney(Number(cart?.subtotalMinor ?? 0) / 100, currency)}
                  </span>
                </div>
                <div className="mt-1 flex justify-between text-[11px] text-slate-400">
                  <span>币种</span>
                  <span>{currency}</span>
                </div>
                <div className="mt-4">
                  <Badge tone={cart?.checkoutReady ? 'green' : 'amber'}>
                    {cart?.checkoutReady ? '可结账' : '待确认报价'}
                  </Badge>
                </div>
                <p className="mt-3 text-[10.5px] leading-5 text-slate-400">
                  金额由服务端报价快照决定；最终应付以结账页 prepare 结果为准。
                </p>
              </CardBody>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
