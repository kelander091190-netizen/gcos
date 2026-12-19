'use client';

/**
 * 买家订单中心（Phase32 / GAP-FE-01 闭合）。
 * 唯一数据来源：GET /buyer/orders（BuyerSessionGuard 派生身份，服务端按 buyerRef+emailDigest 查询）。
 * 禁止静态示例订单；401/会话失效显示登录引导，错误展示 request_id 并可重试。
 * 金额只展示服务端返回的最小货币单位整数，换算统一走 @gcos/shared 货币合同，不做跨币种运算、不前端计算应付金额。
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Package, ArrowRight, AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import { Badge, Button, Card, CardBody, Skeleton } from '@/components/ui/primitives';
import { apiGet, DEMO_MODE } from '@/lib/api-client';
import { API_PATHS } from '@/lib/api-endpoints';
import { describeError } from '@/lib/errors';
import { formatMoney } from '@/lib/utils';
import { formatBuyerDate, resolveBuyerLocale, type BuyerLocale } from '../buyer-localization';
import { formatBuyerStatus } from '../buyer-status-locale';

interface BuyerOrder {
  order_no: string;
  status: string;
  buyer_email: string;
  amount_minor: number;
  pricing_currency: string;
  product_name: string;
  is_mock_payment: boolean;
  paid_at: string | null;
  created_at: string;
}

type Status = 'loading' | 'ready' | 'error' | 'auth_required';

function statusView(status: string, locale: BuyerLocale): {
  label: string;
  tone: 'slate' | 'brand' | 'green' | 'amber' | 'red' | 'blue';
} {
  switch (status) {
    case 'paid':
      return { label: formatBuyerStatus(status, locale, 'order'), tone: 'green' };
    case 'pending_payment':
      return { label: formatBuyerStatus(status, locale, 'order'), tone: 'amber' };
    case 'payment_failed':
      return { label: formatBuyerStatus(status, locale, 'order'), tone: 'red' };
    case 'cancelled':
      return { label: formatBuyerStatus(status, locale, 'order'), tone: 'slate' };
    default:
      return { label: status, tone: 'slate' };
  }
}

export default function BuyerOrdersPage() {
  const locale = resolveBuyerLocale(typeof navigator !== 'undefined' ? navigator.language : 'zh-CN');
  const [state, setState] = useState<Status>('loading');
  const [orders, setOrders] = useState<BuyerOrder[]>([]);
  const [error, setError] = useState<{ code: string; message: string; requestId: string } | null>(
    null,
  );
  const [reload, setReload] = useState(0);

  const load = useCallback(async () => {
    if (DEMO_MODE) {
      // 显式演示模式：不请求真实接口，明确标注，绝不用示例数据冒充真实订单
      setState('ready');
      setOrders([]);
      return;
    }
    setState('loading');
    const res = await apiGet<{ items: BuyerOrder[]; requestId: string }>(
      API_PATHS.buyer.buyer_orders_get,
    );
    if (res.ok) {
      setOrders(res.data.items ?? []);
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
  }, []);

  useEffect(() => {
    void load();
  }, [load, reload]);

  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">我的订单</h1>
          <p className="mt-1 text-[12px] text-slate-500">
            订单数据来自服务端，登录后按您的身份查询。
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setReload((n) => n + 1)}
          data-testid="orders-retry"
        >
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> 刷新
        </Button>
      </div>

      {state === 'loading' && (
        <div className="mt-6 space-y-3" role="status" data-testid="resource-loading">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      )}

      {state === 'auth_required' && (
        <Card className="mt-6 border-amber-200" data-testid="orders-auth-required">
          <CardBody className="flex flex-wrap items-center gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-amber-900">请先登录以查看订单</div>
              <div className="mt-0.5 text-[12px] text-amber-800">
                买家订单按登录身份隔离；登录后即可查看您的购买记录。
              </div>
            </div>
            <Link href="/login">
              <Button size="sm">去登录</Button>
            </Link>
          </CardBody>
        </Card>
      )}

      {state === 'error' && error && (
        <div className="mt-6" data-testid="resource-error">
          <Card className="border-red-200">
            <CardBody className="flex flex-wrap items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-up" />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-red-800">订单加载失败</div>
                <div className="mt-1 text-[12px] text-red-700">{error.message}</div>
                <div className="mt-2 font-mono text-[10px] text-slate-500">
                  {error.code} · request_id: {error.requestId}
                </div>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setReload((n) => n + 1)}>
                重试
              </Button>
            </CardBody>
          </Card>
        </div>
      )}

      {state === 'ready' && orders.length === 0 && (
        <div className="mt-6" data-testid="resource-empty">
          <Card>
            <CardBody className="flex flex-col items-center gap-2 py-12 text-slate-400">
              <Inbox className="h-6 w-6" />
              <div className="text-[12px]">
                {DEMO_MODE ? '演示模式：不请求真实接口。' : '当前账号下暂无订单。'}
              </div>
              {!DEMO_MODE && (
                <Link href="/" className="mt-1 text-brand-600 hover:underline">
                  去逛逛商户店铺
                </Link>
              )}
            </CardBody>
          </Card>
        </div>
      )}

      {state === 'ready' && orders.length > 0 && (
        <div className="mt-5 space-y-3" data-testid="orders-list">
          {orders.map((o) => {
            const v = statusView(o.status, locale);
            return (
              <Link
                key={o.order_no}
                href={`/order/${encodeURIComponent(o.order_no)}`}
                className="flex items-center gap-4 rounded-2xl border border-surface-line bg-white p-4 transition hover:shadow-card"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                  <Package className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-medium text-ink">
                      {o.product_name}
                    </span>
                    <Badge tone={v.tone}>{v.label}</Badge>
                  </div>
                  <div className="mt-0.5 font-mono text-[10.5px] text-slate-400">
                    {o.order_no} · {formatBuyerDate(o.created_at, locale)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[13px] font-semibold tabular-nums text-ink">
                    {formatMoney(o.amount_minor, o.pricing_currency)}
                  </div>
                  {o.is_mock_payment && <div className="text-[10px] text-amber-600">模拟支付</div>}
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-300" />
              </Link>
            );
          })}
        </div>
      )}

      {state === 'ready' && !DEMO_MODE && (
        <p className="mt-6 text-[10.5px] text-slate-400">
          数据源：GET /buyer/orders · 金额以服务端报价快照为准。支付成功不等于商户已收到款项。
        </p>
      )}
    </div>
  );
}
