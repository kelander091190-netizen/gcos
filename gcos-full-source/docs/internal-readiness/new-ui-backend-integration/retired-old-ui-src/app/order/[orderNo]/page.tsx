'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  queryBuyerOrder,
  getBuyerDownloadUrl,
  isOk,
  formatMoney,
  type BuyerOrderView,
  type BuyerDownloadView,
} from '../../../lib/order-api';
import { BuyerShell } from '../../../components/buyer-shell';
import { IconExternal } from '../../../components/icons';
import { AsyncError, AsyncLoading } from '../../../components/async-state';
import { describeBuyerDelivery } from '../../../lib/order-display';
import { cancelPublicOrder } from '../../../lib/buyer-order-api';
import { getBuyerFulfillment, type BuyerFulfillmentView } from '../../../lib/buyer-fulfillment-api';

export default function OrderDeliveryPage() {
  const params = useParams<{ orderNo: string }>();
  const orderNo = params.orderNo;
  const [token, setToken] = useState('');
  const [tokenInput, setTokenInput] = useState('');
  const [order, setOrder] = useState<BuyerOrderView | null>(null);
  const [download, setDownload] = useState<BuyerDownloadView | null>(null);
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [fulfillment, setFulfillment] = useState<BuyerFulfillmentView | null>(null);

  useEffect(() => {
    let active = true;
    getBuyerFulfillment(orderNo)
      .then((view) => {
        if (active) setFulfillment(view);
      })
      .catch(() => {
        // Anonymous order-token viewers have no buyer session; the authoritative
        // panel is simply hidden. No client-side inference is performed.
      });
    return () => {
      active = false;
    };
  }, [orderNo]);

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

  function resetCredential() {
    sessionStorage.removeItem(`gcos_order_${orderNo}`);
    setToken('');
    setTokenInput('');
    setOrder(null);
    setDownload(null);
    setError('');
  }

  async function doDownload() {
    setError('');
    const r = await getBuyerDownloadUrl(orderNo, token);
    if (!isOk(r)) {
      setError(r.error.message);
      return;
    }
    setDownload(r.data);
    window.open(r.data.download_url, '_blank', 'noopener');
  }

  async function doCancel() {
    setError('');
    setCancelling(true);
    try {
      const updated = await cancelPublicOrder(orderNo, token);
      setOrder(updated);
      setDownload(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '取消订单失败，请重试');
    } finally {
      setCancelling(false);
    }
  }

  function deliveryMessage(): string {
    // Presentation-only derivation. The can_download gate below is untouched.
    return order ? describeBuyerDelivery(order).description : '订单状态暂不可用。';
  }

  return (
    <BuyerShell subtitle="订单交付">
      <h1>订单与数字交付</h1>
      {error && <div className="alert alert-error">{error}</div>}
      {!token ? (
        <div className="card">
          <div className="card-head">
            <h2>凭订单访问凭证查看</h2>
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
            <span className="field-hint">仅凭订单号无法查看订单或下载商品。</span>
          </div>
          <button className="btn btn-primary" onClick={useManualToken}>
            查看订单
          </button>
        </div>
      ) : error && !order ? (
        <div className="card">
          <div className="card-head">
            <h2>无法查看订单</h2>
          </div>
          <AsyncError
            message={error}
            onRetry={resetCredential}
            retryLabel="重新输入凭证"
            secondary={
              <p className="muted">请确认访问凭证是否正确，或返回下单页面重新获取凭证。</p>
            }
          />
        </div>
      ) : !order ? (
        <AsyncLoading label="订单加载中…" />
      ) : (
        <>
          <div className="card">
            <div className="card-head">
              <h2>{order.product_name}</h2>
              <span className={`badge ${order.status === 'paid' ? 'badge-mint' : 'badge-amber'}`}>
                {order.status}
              </span>
            </div>
            <dl className="kv">
              <div>
                <dt>订单号</dt>
                <dd>
                  <code>{order.order_no}</code>
                </dd>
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
              <div>
                <dt>支付时间</dt>
                <dd>{order.paid_at ? new Date(order.paid_at).toLocaleString() : '—'}</dd>
              </div>
              <div>
                <dt>交付状态</dt>
                <dd>{order.can_download ? '已授权下载' : deliveryMessage()}</dd>
              </div>
              <div>
                <dt>履约状态（展示派生）</dt>
                <dd>{describeBuyerDelivery(order).label}</dd>
              </div>
              <div>
                <dt>退款资格</dt>
                <dd>
                  {order.refund_eligibility === 'AUTHORITATIVE_BINDING'
                    ? '已生成订单权威凭证，可进入退款流程。'
                    : order.refund_eligibility === 'LEGACY_NOT_REFUNDABLE'
                      ? '历史订单未产生可验证的结算凭证，暂不支持退款。'
                      : '订单尚未完成支付，暂不支持退款。'}
                </dd>
              </div>
            </dl>
            {order.status === 'pending_payment' && (
              <div className="alert alert-amber">
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={cancelling}
                  onClick={() => void doCancel()}
                >
                  {cancelling ? '取消中…' : '取消未支付订单'}
                </button>
                <span className="subtle" style={{ marginLeft: 12 }}>
                  仅待支付订单可取消，重复取消为幂等操作。
                </span>
              </div>
            )}
          </div>
          <div className="card">
            <div className="card-head">
              <h2>数字商品下载</h2>
            </div>
            {order.can_download ? (
              <>
                <p className="muted">
                  下载链接为私有对象存储的限时授权预签名地址，仅您凭凭证可获得。
                </p>
                <button className="btn btn-primary btn-lg" onClick={doDownload}>
                  <IconExternal size={16} /> 下载数字商品（授权预签名）
                </button>
                {download && (
                  <div className="download-info">
                    <div>
                      文件名：<strong>{download.filename}</strong>
                    </div>
                    <div>
                      SHA-256：<code>{download.sha256}</code>
                    </div>
                    <div className="subtle">
                      有效期 {Math.round(download.expires_in / 60)} 分钟 · {download.content_type}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="alert alert-error">{deliveryMessage()}</div>
            )}
          </div>
          {fulfillment && (
            <div className="card">
              <div className="card-head">
                <h2>权威履约视图</h2>
                <span className="badge badge-mint">SERVER_AUTHORITATIVE</span>
              </div>
              <div className="card-body">
                <p className="subtle">
                  以下内容由服务端按买家会话与订单权威凭证读取，不由页面根据订单状态推断。
                </p>
                <dl className="kv">
                  <div>
                    <dt>订单状态（权威）</dt>
                    <dd>{fulfillment.orderStatus}</dd>
                  </div>
                  <div>
                    <dt>支付事实模式</dt>
                    <dd>{fulfillment.paymentFactMode}</dd>
                  </div>
                  <div>
                    <dt>最新退款状态</dt>
                    <dd>{fulfillment.latestRefundStatus ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>交付权益</dt>
                    <dd>{fulfillment.entitlements.length} 条</dd>
                  </div>
                </dl>
                {fulfillment.serviceFulfillment.length > 0 && (
                  <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                    {fulfillment.serviceFulfillment.map((row, index) => (
                      <li
                        key={`${String(row.service_order_id ?? 'service')}-${index}`}
                        style={{ padding: '8px 0', borderBottom: '1px solid var(--border, #ddd)' }}
                      >
                        <strong>{String(row.title ?? '服务履约')}</strong>
                        <span className="subtle" style={{ marginLeft: 8 }}>
                          {String(row.state ?? 'UNKNOWN')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </BuyerShell>
  );
}
