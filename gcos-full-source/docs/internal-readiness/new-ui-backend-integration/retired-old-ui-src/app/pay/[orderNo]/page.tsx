'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  queryBuyerOrder,
  mockPay,
  isOk,
  formatMoney,
  type BuyerOrderView,
} from '../../../lib/order-api';
import { BuyerShell } from '../../../components/buyer-shell';
import { AsyncLoading } from '../../../components/async-state';

export default function PayPage() {
  const params = useParams<{ orderNo: string }>();
  const router = useRouter();
  const orderNo = params.orderNo;
  const [token, setToken] = useState('');
  const [tokenInput, setTokenInput] = useState('');
  const [order, setOrder] = useState<BuyerOrderView | null>(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    const saved = sessionStorage.getItem(`gcos_order_${orderNo}`) ?? '';
    setToken(saved);
    setTokenInput(saved);
  }, [orderNo]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    (async () => {
      const r = await queryBuyerOrder(orderNo, token);
      if (!active) return;
      if (isOk(r)) setOrder(r.data);
      else setError(r.error.message);
    })();
    return () => {
      active = false;
    };
  }, [orderNo, token]);

  function useManualToken() {
    setError('');
    if (!tokenInput.trim()) {
      setError('请输入订单访问凭证');
      return;
    }
    setToken(tokenInput.trim());
  }

  async function pay() {
    setError('');
    setPaying(true);
    const r = await mockPay(orderNo, token);
    setPaying(false);
    if (!isOk(r)) {
      setError(r.error.message);
      return;
    }
    setOrder(r.data);
    router.push(`/order/${orderNo}`);
  }

  return (
    <BuyerShell subtitle="模拟支付">
      <h1>模拟支付</h1>
      <div className="alert alert-amber">
        这是<strong>模拟支付（Mock Payment）</strong>
        ，仅用于开发与测试，不会发生真实扣款或资金转移。
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      {!token ? (
        <div className="card">
          <div className="card-head">
            <h2>输入订单访问凭证</h2>
          </div>
          <div className="field">
            <label>
              访问凭证
              <input
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="创建订单时展示的凭证"
              />
            </label>
          </div>
          <button className="btn btn-primary" onClick={useManualToken}>
            查看订单
          </button>
        </div>
      ) : !order ? (
        <AsyncLoading label="订单加载中…" />
      ) : (
        <div className="card">
          <div className="card-head">
            <h2>订单确认</h2>
            <span className="badge badge-amber">{order.status}</span>
          </div>
          <dl className="kv">
            <div>
              <dt>订单号</dt>
              <dd>
                <code>{order.order_no}</code>
              </dd>
            </div>
            <div>
              <dt>商品</dt>
              <dd>{order.product_name}</dd>
            </div>
            <div>
              <dt>金额</dt>
              <dd>
                <strong>{formatMoney(order.amount_minor, order.pricing_currency)}</strong>
              </dd>
            </div>
            <div>
              <dt>买家邮箱</dt>
              <dd>{order.buyer_email}</dd>
            </div>
          </dl>
          {order.status === 'paid' ? (
            <>
              <div className="alert alert-success">支付已完成。</div>
              <button className="btn btn-primary" onClick={() => router.push(`/order/${orderNo}`)}>
                查看交付内容
              </button>
            </>
          ) : order.status === 'payment_failed' ? (
            <>
              <div className="alert alert-error">
                上次支付未完成。订单状态由服务端权威记录，可点击下方按钮重试。
              </div>
              <button className="btn btn-primary btn-lg" onClick={pay} disabled={paying}>
                {paying ? '处理中…' : '重试模拟支付'}
              </button>
            </>
          ) : order.status === 'cancelled' ? (
            <div className="alert alert-amber">订单已取消，无法继续支付。如需购买请重新下单。</div>
          ) : (
            <button className="btn btn-primary btn-lg" onClick={pay} disabled={paying}>
              {paying ? '处理中…' : '模拟支付并确认订单'}
            </button>
          )}
        </div>
      )}
    </BuyerShell>
  );
}
