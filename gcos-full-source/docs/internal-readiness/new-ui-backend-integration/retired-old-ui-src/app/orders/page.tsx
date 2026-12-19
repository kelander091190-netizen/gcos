'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { formatMoney } from '../../lib/order-api';
import {
  cancelPublicOrder,
  ensureBuyerOrderSession,
  getBuyerOrders,
  BuyerOrderApiError,
  type BuyerOrderCenterItem,
} from '../../lib/buyer-order-api';
import { AsyncEmpty, AsyncLoading } from '../../components/async-state';
import { BuyerShell } from '../../components/buyer-shell';

function messageOf(error: unknown): string {
  if (error instanceof BuyerOrderApiError) {
    return error.requestId ? `${error.message}（request_id: ${error.requestId}）` : error.message;
  }
  return error instanceof Error ? error.message : '操作失败，请重试';
}

export default function BuyerOrdersPage() {
  const [items, setItems] = useState<BuyerOrderCenterItem[] | null>(null);
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [gate, setGate] = useState(false);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const view = await getBuyerOrders();
      setItems(view.items);
      setGate(false);
    } catch (cause) {
      if (cause instanceof BuyerOrderApiError && (cause.status === 401 || cause.status === 403)) {
        setGate(true);
        setError('请先验证买家邮箱后查看订单');
      } else {
        setError(messageOf(cause));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!items) return;
    const available: Record<string, string> = {};
    for (const item of items) {
      const token = sessionStorage.getItem(`gcos_order_${item.order_no}`);
      if (token) available[item.order_no] = token;
    }
    setTokens(available);
  }, [items]);

  async function verify() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('请输入有效的邮箱地址');
      return;
    }
    setBusy('auth');
    setError('');
    try {
      await ensureBuyerOrderSession(email);
      await load();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy('');
    }
  }

  async function cancel(item: BuyerOrderCenterItem) {
    const token = tokens[item.order_no];
    if (!token) {
      setError('本机没有该订单的访问凭证；请在订单详情页输入凭证后取消。');
      return;
    }
    setBusy(item.order_no);
    setError('');
    try {
      const updated = await cancelPublicOrder(item.order_no, token);
      setItems(
        (current) =>
          current?.map((row) =>
            row.order_no === item.order_no ? { ...row, status: updated.status } : row,
          ) ?? null,
      );
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy('');
    }
  }

  return (
    <BuyerShell subtitle="我的订单">
      <h1>我的订单</h1>
      <p className="subtle">订单列表来自买家会话与订单信任锚点，按创建时间倒序显示。</p>
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {gate && (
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
            <span className="field-hint">仅显示与该邮箱信任锚点绑定的订单。</span>
          </div>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => void verify()}
            disabled={busy === 'auth'}
          >
            {busy === 'auth' ? '验证中…' : '验证并查看订单'}
          </button>
        </div>
      )}

      {loading && !items ? (
        <AsyncLoading label="订单加载中…" />
      ) : items && items.length === 0 ? (
        <AsyncEmpty message="暂时没有订单" hint="从公开店铺购买数字商品后，订单会显示在这里。" />
      ) : items ? (
        <div className="card">
          <div className="card-head">
            <h2>订单列表</h2>
          </div>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {items.map((item) => (
              <li
                key={item.order_no}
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
                  <strong>{item.product_name}</strong>
                  <div className="subtle">
                    <code>{item.order_no}</code> ·{' '}
                    {formatMoney(item.amount_minor, item.pricing_currency)} · {item.status} ·{' '}
                    {new Date(item.created_at).toLocaleString()}
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <Link className="btn btn-sm btn-outline" href={`/order/${item.order_no}`}>
                    查看详情
                  </Link>
                  {item.status === 'pending_payment' && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy === item.order_no || !tokens[item.order_no]}
                      onClick={() => void cancel(item)}
                    >
                      {busy === item.order_no ? '取消中…' : '取消订单'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {items.some((item) => item.status === 'pending_payment' && !tokens[item.order_no]) && (
            <p className="subtle">部分订单本机没有访问凭证，请进入订单详情页输入后取消。</p>
          )}
        </div>
      ) : null}
    </BuyerShell>
  );
}
