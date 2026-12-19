'use client';

import { useState } from 'react';
import { BuyerShell } from '../../components/buyer-shell';
import { OpsBuyerGate } from '../../components/ops-buyer-gate';
import { AsyncError } from '../../components/async-state';
import {
  createBuyerRefundRequest,
  cancelBuyerRefund,
  getBuyerRefund,
  type BuyerRefundView,
} from '../../lib/buyer-refund-api';

function RefundForm({ csrfToken }: { csrfToken: string }) {
  const [orderNo, setOrderNo] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('CNY');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [refund, setRefund] = useState<BuyerRefundView | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setRefund(null);
    const numeric = Number(amount);
    if (!/^GC-\d{8}-[A-Z0-9]{8}$/.test(orderNo.trim())) {
      setError('请输入有效的展示订单号，例如 GC-20261208-AB12CD34。');
      return;
    }
    if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 1000000) {
      setError('请输入有效退款金额。');
      return;
    }
    if (!/^[A-Z]{3}$/.test(currency.trim().toUpperCase())) {
      setError('币种需为三位大写字母代码。');
      return;
    }
    if (!reason.trim()) {
      setError('请填写退款原因。');
      return;
    }
    const amountMinor = Math.round(numeric * 100);
    setBusy(true);
    try {
      setRefund(
        await createBuyerRefundRequest({
          csrfToken,
          orderNo: orderNo.trim(),
          amountMinor,
          currency: currency.trim().toUpperCase(),
          reason: reason.trim(),
          idempotencyKey: crypto.randomUUID(),
        }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '退款申请提交失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    if (!refund) return;
    setError('');
    try {
      setRefund(await getBuyerRefund(csrfToken, refund.refundId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '刷新退款状态失败');
    }
  }

  async function cancel() {
    if (!refund) return;
    setError('');
    setBusy(true);
    try {
      setRefund(await cancelBuyerRefund(csrfToken, refund.refundId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '取消退款申请失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div className="card-head">
        <h2>提交退款申请</h2>
      </div>
      <div className="card-body">
        <div className="alert alert-amber">
          内部模拟流程（INTERNAL_SIMULATION / LOCAL_ONLY）。退款由独立业务状态机处理， 不代表真实
          Provider 退款或真实资金到账。
        </div>
        {error && <AsyncError message={error} />}
        <form onSubmit={(e) => void submit(e)}>
          <label className="field">
            <span>展示订单号</span>
            <input
              value={orderNo}
              onChange={(e) => setOrderNo(e.target.value.toUpperCase())}
              placeholder="GC-20261208-AB12CD34"
            />
          </label>
          <label className="field">
            <span>退款金额</span>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label className="field">
            <span>币种</span>
            <input
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              maxLength={3}
            />
          </label>
          <label className="field">
            <span>退款原因</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={256}
              rows={3}
            />
          </label>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? '提交中…' : '提交退款申请'}
          </button>
        </form>

        {refund && (
          <div className="download-info" style={{ marginTop: 16 }}>
            <div>
              退款单号：<strong>{refund.refundId}</strong>
            </div>
            <div>
              业务状态：<strong>{refund.status}</strong>
            </div>
            <div>
              Provider 状态：<strong>{refund.providerStatus}</strong>
            </div>
            <div>
              Ledger 状态：<strong>{refund.ledgerStatus}</strong>
            </div>
            <div>
              金额：
              <strong>
                {refund.currency} {(Number(refund.amountMinor) / 100).toFixed(2)}
              </strong>
            </div>
            <div>
              证据模式：<strong>{refund.evidenceMode ?? 'N/A'}</strong>
            </div>
            <div className="subtle">isMockRefund: {String(refund.isMockRefund)}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button className="btn btn-outline" type="button" onClick={() => void refresh()}>
                刷新状态
              </button>
              {(refund.status === 'REQUESTED' || refund.status === 'APPROVED') && (
                <button
                  className="btn btn-outline"
                  type="button"
                  disabled={busy}
                  onClick={() => void cancel()}
                >
                  取消申请
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function BuyerRefundPage() {
  return (
    <BuyerShell subtitle="退款申请">
      <h1>退款申请与状态</h1>
      <p className="muted">使用买家会话提交退款申请；订单权威凭证与退款资格由服务端校验。</p>
      <OpsBuyerGate>{(csrfToken) => <RefundForm csrfToken={csrfToken} />}</OpsBuyerGate>
    </BuyerShell>
  );
}
