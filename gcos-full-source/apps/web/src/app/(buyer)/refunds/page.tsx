'use client';

/**
 * 买家退款查询与申请引导（Phase32 / GAP-FE-03 闭合）。
 * 后端没有"买家退款列表"端点，故不伪造列表；改为凭退款单号查询真实案件
 * （GET /buyer/refunds/:refundId，BuyerSessionGuard + buyerRef 归属校验）。
 * 退款提交受 422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING 冻结语义约束，前端不放宽、不显示"已受理"。
 */
import { useState } from 'react';
import Link from 'next/link';
import { RotateCcw, AlertTriangle, ShieldX, FileSearch, Loader2, Search } from 'lucide-react';
import { Badge, Button, Card, CardBody } from '@/components/ui/primitives';
import { apiGet, DEMO_MODE } from '@/lib/api-client';
import { API_PATHS, fillPath } from '@/lib/api-endpoints';
import { describeError } from '@/lib/errors';
import { formatMoney } from '@/lib/utils';

interface RefundView {
  refundId: string;
  status: string;
  providerStatus: string;
  ledgerStatus: string;
  amountMinor: string;
  cumulativeRefundMinor: string;
  currency: string;
  isFullRefund: boolean;
  isMockRefund: boolean;
  authoritativeEvidenceAvailable: boolean;
  evidenceMode?: string;
  providerRefundReference: string | null;
  generation: number;
}

type Status = 'idle' | 'loading' | 'ready' | 'error' | 'auth_required';

const statusTone = (s: string): 'slate' | 'brand' | 'green' | 'amber' | 'red' | 'blue' => {
  if (s === 'SUCCEEDED') return 'green';
  if (s === 'APPROVED' || s === 'PROCESSING' || s === 'UNDER_REVIEW') return 'amber';
  if (s === 'REJECTED' || s === 'FAILED') return 'red';
  return 'slate';
};

export default function BuyerRefundsPage() {
  const [refundId, setRefundId] = useState('');
  const [state, setState] = useState<Status>('idle');
  const [refund, setRefund] = useState<RefundView | null>(null);
  const [error, setError] = useState<{ code: string; message: string; requestId: string } | null>(
    null,
  );

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    if (!refundId.trim()) return;
    if (DEMO_MODE) {
      setState('ready');
      setRefund(null);
      return;
    }
    setState('loading');
    setError(null);
    const res = await apiGet<RefundView>(
      fillPath(API_PATHS.refund.buyer_refunds_refundId_get, { refundId: refundId.trim() }),
    );
    if (res.ok) {
      setRefund(res.data);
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
  }

  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="text-xl font-bold tracking-tight text-ink">退款案件</h1>
      <p className="mt-1 text-[12px] text-slate-500">
        输入退款单号查询真实案件状态；案件按买家身份隔离。
      </p>

      <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-4">
        <div className="flex items-start gap-2.5">
          <ShieldX className="mt-0.5 h-4 w-4 shrink-0 text-up" />
          <div className="text-[11.5px] leading-6 text-red-800">
            <strong>退款资金操作当前被冻结。</strong>
            退款申请返回 422{' '}
            <span className="font-mono text-[10.5px]">REFUND_AUTHORITATIVE_EVIDENCE_MISSING</span>
            ：缺少权威证据链。在证据链闭合前不会执行真实资金退款，前端不显示"已退款成功"。
          </div>
        </div>
      </div>

      <Card className="mt-5">
        <CardBody>
          <form className="flex flex-wrap items-end gap-3" onSubmit={lookup}>
            <div className="min-w-0 flex-1">
              <label className="text-[12px] font-medium text-slate-600">退款单号</label>
              <input
                value={refundId}
                onChange={(e) => setRefundId(e.target.value)}
                placeholder="refund id"
                className="mt-1 w-full rounded-lg border border-surface-line px-3 py-2 font-mono text-[12px]"
                data-testid="refund-id-input"
              />
            </div>
            <Button type="submit" disabled={!refundId.trim() || state === 'loading'}>
              {state === 'loading' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <Search className="mr-1.5 h-4 w-4" />
                  查询
                </>
              )}
            </Button>
          </form>
        </CardBody>
      </Card>

      {state === 'auth_required' && (
        <Card className="mt-4 border-amber-200">
          <CardBody className="text-[12px] text-amber-800">
            请先登录以查询您的退款案件。
            <Link href="/login" className="ml-2 text-brand-600 hover:underline">
              去登录
            </Link>
          </CardBody>
        </Card>
      )}

      {state === 'error' && error && (
        <Card className="mt-4 border-red-200" data-testid="resource-error">
          <CardBody className="flex flex-wrap items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-up" />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-red-800">查询失败</div>
              <div className="mt-1 text-[12px] text-red-700">{error.message}</div>
              <div className="mt-2 font-mono text-[10px] text-slate-500">
                {error.code} · request_id: {error.requestId}
              </div>
            </div>
          </CardBody>
        </Card>
      )}

      {state === 'ready' && !refund && (
        <Card className="mt-4" data-testid="resource-empty">
          <CardBody className="py-8 text-center text-[12px] text-slate-400">
            {DEMO_MODE ? '演示模式：不请求真实接口。' : '未查询到退款案件，请核对退款单号。'}
          </CardBody>
        </Card>
      )}

      {state === 'ready' && refund && (
        <Card className="mt-4" data-testid="refund-detail">
          <CardBody>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-mono text-[12px] text-ink">{refund.refundId}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  generation {refund.generation} · {refund.isFullRefund ? '全额退款' : '部分退款'}
                </div>
              </div>
              <Badge tone={statusTone(refund.status)}>{refund.status}</Badge>
            </div>
            <div className="mt-4 grid gap-3 text-[12px] sm:grid-cols-2">
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-[10.5px] text-slate-400">申请金额</div>
                <div className="mt-0.5 font-semibold tabular-nums text-ink">
                  {formatMoney(Number(refund.amountMinor) / 100, refund.currency)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-[10.5px] text-slate-400">累计退款</div>
                <div className="mt-0.5 font-semibold tabular-nums text-ink">
                  {formatMoney(Number(refund.cumulativeRefundMinor) / 100, refund.currency)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-[10.5px] text-slate-400">Provider 状态</div>
                <div className="mt-0.5 text-ink">{refund.providerStatus}</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-[10.5px] text-slate-400">账本状态</div>
                <div className="mt-0.5 text-ink">{refund.ledgerStatus}</div>
              </div>
            </div>
            <p className="mt-3 text-[10.5px] leading-5 text-slate-500">
              案件状态、Provider 退款与到账是不同事实。退款批准不代表 Provider
              已退款，更不代表款项已到账。
            </p>
          </CardBody>
        </Card>
      )}

      <div className="mt-6 flex flex-wrap gap-4 text-[11.5px]">
        <Link
          href="/orders"
          className="inline-flex items-center gap-1 text-brand-600 hover:underline"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          从订单发起申请
        </Link>
        <Link
          href="/support/new"
          className="inline-flex items-center gap-1 text-brand-600 hover:underline"
        >
          <FileSearch className="h-3.5 w-3.5" />
          申请人工复核
        </Link>
      </div>

      <div className="mt-6 rounded-xl border border-surface-line bg-surface-canvas p-4">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          <p className="text-[11px] leading-6 text-slate-500">
            退款条件因商品类型、交付状态与市场法规而异。本页仅查询真实案件状态，不伪造退款成功。
            数据源：GET /buyer/refunds/:refundId。
          </p>
        </div>
      </div>
    </div>
  );
}
