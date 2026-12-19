'use client';

/**
 * 买家退款：列表（GET /buyer/refunds）+ 申请（POST /buyer/orders/:orderNo/refund-requests）
 * + 案件查询（GET /buyer/refunds/:refundId）。
 * 所有金额来自服务端 integer minor + 显式币种，经 @gcos/shared presentMoney 展示；
 * 退款资金操作仍受 422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING 冻结语义约束。
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Loader2, RotateCcw, FileSearch, ShieldX } from 'lucide-react';
import { decimalStringToMinor, presentMoney } from '@gcos/shared';
import { apiGet, apiPost, buyerCsrfHeaders, DEMO_MODE } from '@/lib/api-client';
import { API_PATHS, fillPath } from '@/lib/api-endpoints';
import { describeError } from '@/lib/errors';
import { Badge, Button, Card, CardBody } from '@/components/ui/primitives';
import { EmptyHint } from '@/components/ui/Capability';
import { buyerCopyFor, formatBuyerTime, resolveBuyerLocale } from '../buyer-localization';
import { formatBuyerStatus } from '../buyer-status-locale';

interface RefundView {
  refundId: string;
  status: string;
  providerStatus: string;
  ledgerStatus: string;
  amountMinor: string;
  refundIncrementMinor: string;
  cumulativeRefundMinor: string;
  currency: string;
  isFullRefund: boolean;
  isMockRefund: boolean;
  authoritativeEvidenceAvailable: boolean;
  evidenceMode?: string;
  evidenceDigest: string | null;
  providerRefundReference: string | null;
  generation: number;
  statusHistory: Array<{ status?: string; createdAt?: string; reason?: string; actorType?: string }>;
  createdAt: string;
  updatedAt: string;
}

type LoadState = 'loading' | 'ready' | 'error' | 'auth_required';
type Failure = { code: string; message: string; requestId: string };

const CURRENCIES = ['USD', 'EUR', 'JPY', 'KWD'] as const;

const statusTone = (s: string): 'slate' | 'brand' | 'green' | 'amber' | 'red' | 'blue' => {
  if (s === 'SUCCEEDED') return 'green';
  if (s === 'APPROVED' || s === 'PROCESSING' || s === 'UNDER_REVIEW') return 'amber';
  if (s === 'REJECTED' || s === 'FAILED') return 'red';
  return 'slate';
};

function moneyLabel(minor: string | number | undefined, currency: string | undefined): string {
  const p = presentMoney(minor, currency);
  return p.valid && p.displayAmount ? p.displayAmount : '金额不可用';
}

function isAuthError(code: string): boolean {
  return ['BUYER_SESSION_INVALID', 'AUTH_UNAUTHENTICATED', 'AUTH_SESSION_EXPIRED', 'UNAUTHORIZED'].includes(code);
}

function newIdempotencyKey(): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `rf-${rnd}`;
}

export default function BuyerRefundsPage() {
  const locale = resolveBuyerLocale(typeof navigator !== 'undefined' ? navigator.language : 'zh-CN');
  const [listState, setListState] = useState<LoadState>('loading');
  const [list, setList] = useState<RefundView[]>([]);
  const [listError, setListError] = useState<Failure | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [refundId, setRefundId] = useState('');
  const [detailState, setDetailState] = useState<'idle' | 'loading' | 'ready' | 'error' | 'auth_required'>('idle');
  const [refund, setRefund] = useState<RefundView | null>(null);
  const [detailError, setDetailError] = useState<Failure | null>(null);

  const [orderNo, setOrderNo] = useState('');
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<string>('USD');
  const [submitting, setSubmitting] = useState(false);
  const [applyError, setApplyError] = useState<Failure | null>(null);
  const [applySuccess, setApplySuccess] = useState<RefundView | null>(null);

  const loadList = useCallback(async () => {
    if (DEMO_MODE) {
      setList([]);
      setListState('ready');
      return;
    }
    setListState('loading');
    const res = await apiGet<{ refunds?: RefundView[] }>(API_PATHS.refund.buyer_refunds_get);
    if (!res.ok) {
      setListError({ code: res.error.code, message: describeError(res.error.code, res.error.message).message, requestId: res.error.request_id });
      setListState(isAuthError(res.error.code) ? 'auth_required' : 'error');
      return;
    }
    setList(Array.isArray(res.data?.refunds) ? res.data.refunds : []);
    setListState('ready');
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList, reloadKey]);

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    if (!refundId.trim()) return;
    if (DEMO_MODE) {
      setDetailState('ready');
      setRefund(null);
      return;
    }
    setDetailState('loading');
    setDetailError(null);
    const res = await apiGet<RefundView>(
      fillPath(API_PATHS.refund.buyer_refunds_refundId_get, { refundId: refundId.trim() }),
    );
    if (res.ok) {
      setRefund(res.data);
      setDetailState('ready');
      return;
    }
    setDetailError({ code: res.error.code, message: describeError(res.error.code, res.error.message).message, requestId: res.error.request_id });
    setDetailState(isAuthError(res.error.code) ? 'auth_required' : 'error');
  }

  async function apply(e: React.FormEvent) {
    e.preventDefault();
    setApplyError(null);
    setApplySuccess(null);
    const parsed = decimalStringToMinor(amount, currency);
    if (!parsed.ok || !orderNo.trim() || reason.trim().length === 0) return;
    setSubmitting(true);
    const res = await apiPost<RefundView>(
      fillPath(API_PATHS.refund.buyer_orders_orderNo_refund_requests_post, { orderNo: orderNo.trim() }),
      { reason: reason.trim(), amount: { amount_minor: parsed.amountMinor, currency: parsed.currency } },
      { ...buyerCsrfHeaders(), 'idempotency-key': newIdempotencyKey() },
    );
    setSubmitting(false);
    if (!res.ok) {
      setApplyError({ code: res.error.code, message: describeError(res.error.code, res.error.message).message, requestId: res.error.request_id });
      return;
    }
    setApplySuccess(res.data);
    setRefund(res.data);
    setDetailState('ready');
    setReloadKey((v) => v + 1);
  }

  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <h1 className="text-xl font-bold tracking-tight text-ink">退款案件</h1>
      <p className="mt-1 text-[12px] text-slate-500">
        申请、进度与结果均来自服务端；案件按买家身份隔离，不展示任何示例记录。
      </p>
      <p className="mt-1 text-[11px] text-slate-400" data-testid="refund-locale-note">
        {buyerCopyFor(locale).refund} · {locale}
      </p>

      <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-4">
        <div className="flex items-start gap-2.5">
          <ShieldX className="mt-0.5 h-4 w-4 shrink-0 text-up" />
          <div className="text-[11.5px] leading-6 text-red-800">
            <strong>退款资金操作当前被冻结。</strong>
            申请可能因缺少权威证据链返回 422{' '}
            <span className="font-mono text-[10.5px]">REFUND_AUTHORITATIVE_EVIDENCE_MISSING</span>
            。在证据链闭合前不会执行真实资金退款，前端不显示「已退款成功」。
          </div>
        </div>
      </div>

      {/* 申请退款 */}
      <Card className="mt-5">
        <CardBody>
          <div className="flex items-center gap-2">
            <RotateCcw className="h-4 w-4 text-slate-400" />
            <h2 className="text-[13px] font-semibold text-ink">申请退款</h2>
          </div>
          <form onSubmit={apply} className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">订单号 *</span>
              <input
                required
                value={orderNo}
                onChange={(e) => setOrderNo(e.target.value)}
                placeholder="从 /orders 复制订单号"
                className="h-10 w-full rounded-lg border border-surface-line px-3 font-mono text-[12px]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">退款原因 *</span>
              <input
                required
                maxLength={256}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="简述退款原因"
                className="h-10 w-full rounded-lg border border-surface-line px-3 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">退款金额（主单位）*</span>
              <input
                required
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="按币种小数位填写"
                className="h-10 w-full rounded-lg border border-surface-line px-3 text-[13px]"
              />
              {amount && !decimalStringToMinor(amount, currency).ok && (
                <span className="mt-1 block text-[11px] text-up">金额格式或小数位不符合该币种要求</span>
              )}
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">币种 *</span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="h-10 w-full rounded-lg border border-surface-line px-3 text-[13px]"
              >
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={submitting || !orderNo.trim() || !reason.trim() || !decimalStringToMinor(amount, currency).ok}>
                {submitting ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />提交中</> : '提交退款申请'}
              </Button>
            </div>
          </form>
          {applyError && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-[11.5px] leading-5 text-red-700">
              {applyError.message}
              <div className="mt-1 font-mono text-[10px]">{applyError.code} · {applyError.requestId}</div>
            </div>
          )}
          {applySuccess && (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[11.5px] leading-5 text-emerald-800" role="status">
              服务端已创建退款案件 {applySuccess.refundId}，状态 {applySuccess.status}（MOCK_ONLY，不代表资金已退回）。
            </div>
          )}
        </CardBody>
      </Card>

      {/* 我的退款 */}
      <Card className="mt-5">
        <CardBody>
          <h2 className="text-[13px] font-semibold text-ink">我的退款（服务端列表）</h2>
          {listState === 'loading' && <div className="mt-3 text-[12px] text-slate-500">正在读取退款列表…</div>}
          {listState === 'auth_required' && (
            <div className="mt-3 text-[12px] text-amber-700">需要买家会话。请登录后再查看。{listError && <span className="ml-2 font-mono text-[10px]">{listError.code}</span>}</div>
          )}
          {listState === 'error' && listError && (
            <div className="mt-3 text-[12px] text-red-700">{listError.message} <span className="font-mono text-[10px]">{listError.code} · {listError.requestId}</span></div>
          )}
          {listState === 'ready' && (DEMO_MODE || list.length === 0) && (
            <div className="mt-3"><EmptyHint text={DEMO_MODE ? '演示模式：不请求真实接口。' : '服务端未返回退款案件。'} /></div>
          )}
          {listState === 'ready' && list.length > 0 && (
            <ul className="mt-3 divide-y divide-surface-line">
              {list.map((r) => (
                <li key={r.refundId} className="flex flex-wrap items-center gap-2 py-3 text-[12px]">
                  <button
                    type="button"
                    onClick={() => { setRefundId(r.refundId); setRefund(r); setDetailState('ready'); }}
                    className="min-w-0 flex-1 text-left font-mono text-[11.5px] text-brand-600 underline"
                  >
                    {r.refundId}
                  </button>
                  <Badge tone={statusTone(r.status)}>{formatBuyerStatus(r.status, locale, 'refund')}</Badge>
                  <span className="tabular-nums text-ink">{moneyLabel(r.amountMinor, r.currency)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {/* 查询单个案件与进度 */}
      <Card className="mt-5">
        <CardBody>
          <form className="flex flex-wrap items-end gap-3" onSubmit={lookup}>
            <div className="min-w-0 flex-1">
              <label htmlFor="refund-id" className="text-[12px] font-medium text-slate-600">按退款单号查询进度</label>
              <input
                id="refund-id"
                data-testid="refund-id-input"
                value={refundId}
                onChange={(e) => setRefundId(e.target.value)}
                placeholder="refund id"
                className="mt-1 w-full rounded-lg border border-surface-line px-3 py-2 font-mono text-[12px]"
              />
            </div>
            <Button type="submit" disabled={!refundId.trim() || detailState === 'loading'}>
              {detailState === 'loading' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileSearch className="mr-1.5 h-4 w-4" />}
              查询
            </Button>
          </form>

          {detailState === 'auth_required' && <div className="mt-3 text-[12px] text-amber-700">请先登录以查询退款案件。<Link href="/login" className="ml-2 text-brand-600 hover:underline">去登录</Link></div>}
          {detailState === 'error' && detailError && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-[12px] text-red-700" data-testid="resource-error">
              {detailError.message}<div className="mt-1 font-mono text-[10px]">{detailError.code} · {detailError.requestId}</div>
            </div>
          )}
          {detailState === 'ready' && !refund && (
            <div className="mt-3" data-testid="resource-empty"><EmptyHint text="未查询到退款案件，请核对退款单号。" /></div>
          )}
          {detailState === 'ready' && refund && (
            <div className="mt-4" data-testid="refund-detail">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[12px] text-ink">{refund.refundId}</span>
                <Badge tone={statusTone(refund.status)}>{formatBuyerStatus(refund.status, locale, 'refund')}</Badge>
              </div>
              <div className="mt-3 grid gap-3 text-[12px] sm:grid-cols-2">
                <div className="rounded-lg bg-slate-50 p-3"><div className="text-[10.5px] text-slate-400">申请金额</div><div className="mt-0.5 font-semibold tabular-nums text-ink">{moneyLabel(refund.amountMinor, refund.currency)}</div></div>
                <div className="rounded-lg bg-slate-50 p-3"><div className="text-[10.5px] text-slate-400">累计退款</div><div className="mt-0.5 font-semibold tabular-nums text-ink">{moneyLabel(refund.cumulativeRefundMinor, refund.currency)}</div></div>
                <div className="rounded-lg bg-slate-50 p-3"><div className="text-[10.5px] text-slate-400">Provider 状态</div><div className="mt-0.5 text-ink">{formatBuyerStatus(refund.providerStatus, locale, 'refund')}</div></div>
                <div className="rounded-lg bg-slate-50 p-3"><div className="text-[10.5px] text-slate-400">账本状态</div><div className="mt-0.5 text-ink">{formatBuyerStatus(refund.ledgerStatus, locale, 'refund')}</div></div>
              </div>
              <div className="mt-4">
                <div className="text-[12px] font-semibold text-ink">进度 / 状态历史（服务端审计）</div>
                {refund.statusHistory?.length ? (
                  <ul className="mt-2 space-y-1.5 text-[11px] text-slate-600">
                    {refund.statusHistory.map((h, i) => (
                      <li key={i} className="flex flex-wrap gap-2 rounded-lg bg-slate-50 p-2">
                        <span className="font-medium text-ink">{formatBuyerStatus(h.status, locale, 'refund')}</span>
                        <span className="text-slate-400">{formatBuyerTime(h.createdAt, locale)}</span>
                        {h.reason && <span className="text-slate-500">{h.reason}</span>}
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-[11px] text-slate-400">服务端未返回状态历史。</p>}
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      <div className="mt-6 flex flex-wrap gap-4 text-[11.5px]">
        <Link href="/orders" className="inline-flex items-center gap-1 text-brand-600 hover:underline"><RotateCcw className="h-3.5 w-3.5" />查看我的订单</Link>
        <Link href="/disputes/new" className="inline-flex items-center gap-1 text-brand-600 hover:underline"><FileSearch className="h-3.5 w-3.5" />创建争议</Link>
      </div>

      <div className="mt-6 rounded-xl border border-surface-line bg-surface-canvas p-4">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          <p className="text-[11px] leading-6 text-slate-500">
            案件状态、Provider 退款与到账是不同事实。退款批准不代表 Provider 已退款，更不代表款项已到账。
            数据源：GET /buyer/refunds、GET /buyer/refunds/:refundId、POST /buyer/orders/:orderNo/refund-requests。
          </p>
        </div>
      </div>
    </div>
  );
}
