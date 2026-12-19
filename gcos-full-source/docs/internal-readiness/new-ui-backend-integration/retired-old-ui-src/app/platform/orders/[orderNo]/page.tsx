'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { platformApi, formatMoney, fmtDate, type OrderRow } from '../../../../lib/platform-api';

export default function PlatformOrderDetailPage() {
  const params = useParams<{ orderNo: string }>();
  const orderNo = params.orderNo;
  const [row, setRow] = useState<OrderRow | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const r = await platformApi.orderDetail(orderNo);
      if (!active) return;
      if (r.ok) setRow(r.data);
      else setError(r.error.message);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [orderNo]);

  if (loading)
    return (
      <p className="loading">
        <span className="spinner" /> 加载中…
      </p>
    );
  if (error) return <div className="alert alert-error">{error}</div>;
  if (!row) return <p className="muted">未找到订单。</p>;

  return (
    <div>
      <div className="ui-page-head">
        <div>
          <h1>订单详情</h1>
          <p className="ui-subtitle">
            <code>{row.order_no}</code> · 平台只读查询
          </p>
        </div>
        <Link className="btn btn-ghost" href="/platform/orders">
          返回订单列表
        </Link>
      </div>
      <section className="card" style={{ marginBottom: 18 }}>
        <div className="card-head">
          <h2>订单信息</h2>
        </div>
        <dl className="kv">
          <div>
            <dt>商户</dt>
            <dd>{row.merchant_name}</dd>
          </div>
          <div>
            <dt>商品</dt>
            <dd>{row.product_name}</dd>
          </div>
          <div>
            <dt>买家邮箱</dt>
            <dd>{row.buyer_email}</dd>
          </div>
          <div>
            <dt>金额</dt>
            <dd>{formatMoney(row.amount_minor, row.pricing_currency)}</dd>
          </div>
          <div>
            <dt>支付状态</dt>
            <dd>
              {row.status}
              {row.is_mock_payment ? ' · Mock' : ''}
            </dd>
          </div>
          <div>
            <dt>交付权益</dt>
            <dd>{row.entitlement_active > 0 ? '已授权' : '未授权 / 已撤销'}</dd>
          </div>
          <div>
            <dt>创建时间</dt>
            <dd>{fmtDate(row.created_at)}</dd>
          </div>
        </dl>
      </section>
      <section className="card">
        <div className="card-head">
          <h2>关联退款</h2>
        </div>
        {!row.refunds || row.refunds.length === 0 ? (
          <p className="muted" style={{ padding: 16 }}>
            该订单当前没有关联退款记录。
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>退款单</th>
                  <th>状态</th>
                  <th>金额</th>
                  <th>创建时间</th>
                </tr>
              </thead>
              <tbody>
                {row.refunds.map((r) => (
                  <tr key={r.refundId}>
                    <td>
                      <Link href={`/platform/refunds?refundId=${encodeURIComponent(r.refundId)}`}>
                        <code>{r.refundId}</code>
                      </Link>
                    </td>
                    <td>{r.status}</td>
                    <td>
                      {Number(r.amountMinor) / 100} {r.currency}
                    </td>
                    <td>{fmtDate(r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
