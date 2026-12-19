'use client';

/**
 * 买家订单详情（Phase32 / GAP-FE-02 闭合）。
 * 安全模型：guest 必须凭 accessToken 查询（POST /public/orders/:orderNo/query）；
 * 仅凭订单号不得查看他人订单。令牌只来自 sessionStorage 或用户显式输入，绝不入 URL/长期存储/硬编码。
 * 下载走真实 POST /public/orders/:orderNo/download-url（15 分钟短时私有 URL），
 * 未支付/授权失效/文件不安全时由服务端拒绝，前端如实呈现，不伪造"安全/已完成"。
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Package,
  Download,
  Clock,
  ShieldCheck,
  AlertTriangle,
  LifeBuoy,
  RotateCcw,
  KeyRound,
  Loader2,
} from 'lucide-react';
import { Badge, Button, Card, CardBody } from '@/components/ui/primitives';
import { apiPost } from '@/lib/api-client';
import { API_PATHS, fillPath } from '@/lib/api-endpoints';
import { describeError } from '@/lib/errors';
import {
  clearOrderAccessToken,
  readOrderAccessToken,
  writeOrderAccessToken,
} from '@/lib/buyer-order-credential';
import { formatMoney } from '@/lib/utils';
import { formatBuyerTime, resolveBuyerLocale, type BuyerLocale } from '../../buyer-localization';
import { formatBuyerStatus } from '../../buyer-status-locale';

interface BuyerOrder {
  order_no: string;
  status: string;
  buyer_email: string;
  amount_minor: number;
  pricing_currency: string;
  product_name: string;
  product_description: string | null;
  is_mock_payment: boolean;
  can_download: boolean;
  entitlement_status: string | null;
  refund_state: string | null;
  paid_at: string | null;
  created_at: string;
}

interface DownloadView {
  download_url: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string | null;
  expires_in: number;
}

type Status = 'need_token' | 'loading' | 'ready' | 'error';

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

export default function BuyerOrderPage() {
  const locale = resolveBuyerLocale(typeof navigator !== 'undefined' ? navigator.language : 'zh-CN');
  const params = useParams<{ orderNo: string }>();
  const orderNo = params?.orderNo ?? '';
  const [token, setToken] = useState('');
  const [inputToken, setInputToken] = useState('');
  const [state, setState] = useState<Status>('need_token');
  const [order, setOrder] = useState<BuyerOrder | null>(null);
  const [error, setError] = useState<{ code: string; message: string; requestId: string } | null>(
    null,
  );
  const [downloading, setDownloading] = useState(false);

  // 订单访问凭据只从 sessionStorage 读取（下单时写入，键含 orderNo）。
  // 不再接受 URL ?access_token=，也不从 localStorage 恢复，避免凭据进入 URL/长期存储。
  useEffect(() => {
    if (typeof window === 'undefined' || !orderNo) return;
    const stored = readOrderAccessToken(orderNo);
    if (stored) {
      setToken(stored);
      setInputToken(stored);
    }
    // 清理由旧实现写入 localStorage 的凭据（不迁移、不使用）。
    try {
      window.localStorage.removeItem(`gcos_order_token_${orderNo}`);
    } catch {
      // 存储不可用即无残留可清。
    }
  }, [orderNo]);

  const queryOrder = useCallback(
    async (accessToken: string) => {
      if (!orderNo || !accessToken) return;
      setState('loading');
      setError(null);
      const res = await apiPost<BuyerOrder>(
        fillPath(API_PATHS.order.public_orders_orderNo_query_post, { orderNo }),
        { accessToken },
      );
      if (res.ok) {
        setOrder(res.data);
        // 手工输入的凭据同样只写 sessionStorage（键含 orderNo），不进 localStorage/URL/日志。
        writeOrderAccessToken(orderNo, accessToken);
        setState('ready');
        return;
      }
      setError({
        code: res.error.code,
        message: describeError(res.error.code, res.error.message).message,
        requestId: res.error.request_id,
      });
      setState('error');
    },
    [orderNo],
  );

  useEffect(() => {
    if (token) void queryOrder(token);
  }, [token, queryOrder]);

  async function download() {
    if (!order || !token) return;
    setDownloading(true);
    try {
      const res = await apiPost<DownloadView>(
        fillPath(API_PATHS.order.public_orders_orderNo_download_url_post, { orderNo }),
        { accessToken: token },
      );
      if (res.ok) {
        // 下载授权已真实生效：此时才清除 sessionStorage 中的订单访问凭据，
        // 避免刚支付完成就切断「查看订单 → 下载数字商品」闭环。
        clearOrderAccessToken(orderNo);
        const a = document.createElement('a');
        a.href = res.data.download_url;
        a.download = res.data.filename || 'download';
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        setError({
          code: res.error.code,
          message: describeError(res.error.code, res.error.message).message,
          requestId: res.error.request_id,
        });
      }
    } finally {
      setDownloading(false);
    }
  }

  if (state === 'need_token') {
    return (
      <div className="mx-auto max-w-md px-5 py-16">
        <Link href="/orders" className="text-[12px] text-slate-500 hover:text-ink">
          ← 我的订单
        </Link>
        <Card className="mt-6">
          <CardBody>
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <KeyRound className="h-5 w-5" />
            </span>
            <h1 className="mt-4 text-lg font-bold text-ink">查看订单 {orderNo}</h1>
            <p className="mt-1 text-[12px] leading-5 text-slate-500">
              为保护您的购买隐私，请输入下单后提供的访问令牌（订单确认邮件/页面中的 access_token）。
              仅凭订单号无法查看订单详情。
            </p>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (inputToken.trim()) setToken(inputToken.trim());
              }}
            >
              <input
                type="password"
                value={inputToken}
                onChange={(e) => setInputToken(e.target.value)}
                placeholder="访问令牌 access_token"
                className="w-full rounded-lg border border-surface-line px-3 py-2 font-mono text-[12px]"
                data-testid="order-access-token"
              />
              <Button type="submit" disabled={!inputToken.trim()} className="w-full">
                查询订单
              </Button>
            </form>
          </CardBody>
        </Card>
      </div>
    );
  }

  if (state === 'loading') {
    return (
      <div className="mx-auto max-w-3xl px-5 py-10" role="status" data-testid="resource-loading">
        <div className="flex items-center gap-2 text-[12px] text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          正在从服务端读取订单…
        </div>
      </div>
    );
  }

  if (state === 'error' && error) {
    return (
      <div className="mx-auto max-w-3xl px-5 py-10">
        <Link href="/orders" className="text-[12px] text-slate-500 hover:text-ink">
          ← 我的订单
        </Link>
        <Card className="mt-6 border-red-200" data-testid="resource-error">
          <CardBody className="flex flex-wrap items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-up" />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-red-800">无法读取订单</div>
              <div className="mt-1 text-[12px] text-red-700">{error.message}</div>
              <div className="mt-2 font-mono text-[10px] text-slate-500">
                {error.code} · request_id: {error.requestId}
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setToken('');
                setState('need_token');
              }}
            >
              重新输入令牌
            </Button>
          </CardBody>
        </Card>
      </div>
    );
  }

  if (!order) return null;
  const v = statusView(order.status, locale);

  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <Link href="/orders" className="text-[12px] text-slate-500 hover:text-ink">
        ← 我的订单
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">订单 {order.order_no}</h1>
          <p className="mt-1 font-mono text-[11px] text-slate-400">
            下单于 {formatBuyerTime(order.created_at, locale)}
          </p>
        </div>
        <Badge tone={v.tone}>{v.label}</Badge>
      </div>

      <div className="mt-6 rounded-2xl border border-surface-line p-5">
        <div className="flex items-start gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-[20px] font-bold text-brand-600">
            品
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-semibold text-ink">{order.product_name}</div>
            <div className="mt-0.5 text-[11.5px] text-slate-400">
              数字商品 · {order.buyer_email}
            </div>
            {order.product_description && (
              <p className="mt-2 text-[12px] leading-6 text-slate-600">
                {order.product_description}
              </p>
            )}
          </div>
          <div className="text-right">
            <div className="text-lg font-semibold tabular-nums text-ink">
              {formatMoney(order.amount_minor, order.pricing_currency)}
            </div>
            <div className="text-[10px] text-slate-400">{order.pricing_currency}</div>
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-surface-line p-5">
        <div className="flex items-center justify-between">
          <div className="text-[13px] font-semibold text-ink">下载交付</div>
          <Badge tone={order.can_download ? 'green' : 'amber'}>
            {order.can_download ? formatBuyerStatus('active', locale, 'entitlement') : formatBuyerStatus(order.entitlement_status ?? 'revoked', locale, 'entitlement')}
          </Badge>
        </div>
        {order.can_download ? (
          <Button
            className="mt-3"
            onClick={() => void download()}
            disabled={downloading}
            data-testid="order-download"
          >
            <Download className="mr-1.5 h-4 w-4" />
            {downloading ? '生成中…' : '获取安全下载链接'}
          </Button>
        ) : (
          <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p className="text-[11px] leading-5 text-amber-800">
              当前订单未满足下载条件（需已支付且交付授权有效）。未支付或授权失效不会授予下载权限；
              这不代表交付已完成。
            </p>
          </div>
        )}
        <p className="mt-3 flex items-center gap-1.5 text-[10.5px] text-slate-400">
          <Clock className="h-3 w-3" /> 下载链接为短时私有 URL，过期后需重新授权生成。
        </p>
      </div>

      <div className="mt-4 rounded-2xl border border-surface-line p-5">
        <div className="text-[13px] font-semibold text-ink">金额明细</div>
        <div className="mt-3 space-y-2 text-[12px]">
          <div className="flex justify-between">
            <span className="text-slate-500">商品金额</span>
            <span className="tabular-nums text-slate-700">
              {formatMoney(order.amount_minor, order.pricing_currency)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">平台服务费 / 税费</span>
            <span className="text-slate-700">由服务端报价处理</span>
          </div>
          <div className="flex justify-between border-t border-surface-line pt-2 font-medium text-ink">
            <span>订单金额</span>
            <span className="tabular-nums">
              {formatMoney(order.amount_minor, order.pricing_currency)}
            </span>
          </div>
        </div>
        {order.is_mock_payment && (
          <p className="mt-3 text-[10.5px] text-amber-600">
            模拟支付（非真实资金）；支付成功不代表商户已收到款项。
          </p>
        )}
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {[
          { href: '/refunds', icon: RotateCcw, t: '申请退款', d: '需满足退款条件' },
          { href: '/support/new', icon: LifeBuoy, t: '联系商户', d: '创建售后工单' },
          {
            href: `/pay/${encodeURIComponent(order.order_no)}/dispute`,
            icon: ShieldCheck,
            t: '支付争议',
            d: '支付问题申诉',
          },
        ].map((x) => {
          const Icon = x.icon;
          return (
            <Link
              key={x.t}
              href={x.href}
              className="rounded-xl border border-surface-line p-4 transition hover:bg-slate-50"
            >
              <Icon className="h-4 w-4 text-slate-400" />
              <div className="mt-2 text-[12.5px] font-medium text-ink">{x.t}</div>
              <div className="mt-0.5 text-[11px] text-slate-500">{x.d}</div>
            </Link>
          );
        })}
      </div>

      <p className="mt-6 flex items-center gap-1.5 text-[10.5px] text-slate-400">
        <Package className="h-3 w-3" /> 数据源：POST /public/orders/:orderNo/query ·
        支付状态与交付状态彼此独立。
      </p>
    </div>
  );
}
