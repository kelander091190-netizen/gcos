'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { me, logout, isOk, type Identity } from '../../../../lib/auth-api';
import { getMerchantOrder, formatMoney, type MerchantOrderView } from '../../../../lib/order-api';
import { paymentStatusLabel } from '../../../../lib/order-filters';
import { MerchantShell } from '../../../../components/merchant-shell';
import { Card, StatusBadge, Badge, Toast } from '../../../../components/merchant-ui';
import { IconShoppingBag, IconLock } from '../../../../components/icons';
import { AsyncError, AsyncLoading } from '../../../../components/async-state';

function InfoBox({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="ui-info-box">
      <div className="k">{k}</div>
      <div className="v">{v}</div>
    </div>
  );
}

function dateOrDash(v: string | null | undefined): string {
  return v ? new Date(v).toLocaleString() : '—';
}

export default function MerchantOrderDetailPage() {
  const router = useRouter();
  const params = useParams<{ orderNo: string }>();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [order, setOrder] = useState<MerchantOrderView | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace(`/login?next=/dashboard/orders/${encodeURIComponent(params.orderNo)}`);
        return;
      }
      setIdentity(who.data);
      const r = await getMerchantOrder(params.orderNo);
      if (!active) return;
      setLoading(false);
      if (!isOk(r)) {
        setError(r.error.message);
        setToast({ ok: false, text: r.error.message });
        return;
      }
      setOrder(r.data);
    })();
    return () => {
      active = false;
    };
  }, [router, params.orderNo]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  return (
    <MerchantShell email={identity?.email ?? ''} role={identity?.role} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">订单详情</h1>
          <p className="ui-subtitle">订单信息与交付状态（仅限本租户已有数据）</p>
        </div>
        {order && (
          <div className="ui-head-actions">
            <StatusBadge s={order.status} human />
          </div>
        )}
      </div>

      <Link href="/dashboard/orders" className="back-link">
        ← 返回订单列表
      </Link>

      {loading ? (
        <AsyncLoading label="订单详情加载中…" />
      ) : error ? (
        <AsyncError
          message={`订单详情加载失败：${error}`}
          secondary={
            <Link href="/dashboard/orders" className="btn btn-outline btn-sm">
              返回列表
            </Link>
          }
        />
      ) : order ? (
        <>
          <Card
            title={
              <span>
                <IconShoppingBag size={17} style={{ verticalAlign: '-3px', marginRight: 6 }} />{' '}
                {order.order_no}
              </span>
            }
            extra={
              <Badge tone={order.is_mock_payment ? 'amber' : 'mint'} dot>
                {order.is_mock_payment ? '模拟支付' : '—'}
              </Badge>
            }
          >
            <div className="ui-info-grid">
              <InfoBox k="订单号" v={<code>{order.order_no}</code>} />
              <InfoBox k="订单状态" v={<StatusBadge s={order.status} human />} />
              <InfoBox
                k="支付状态"
                v={<StatusBadge s={order.payment_status ?? order.status} human />}
              />
              <InfoBox k="买家邮箱" v={order.buyer_email} />
              <InfoBox k="创建时间" v={dateOrDash(order.created_at)} />
              <InfoBox k="状态更新时间" v={dateOrDash(order.status_updated_at)} />
            </div>
          </Card>

          <Card title="商品与数量">
            <div className="ui-info-grid">
              <InfoBox k="商品快照" v={order.product_name} />
              <InfoBox k="购买数量" v={String(order.quantity ?? 1)} />
              <InfoBox k="商品描述快照" v={order.product_description || '—'} />
              <InfoBox
                k="订单金额"
                v={
                  <span className="ui-cell-strong">
                    {formatMoney(order.amount_minor, order.pricing_currency)}
                  </span>
                }
              />
            </div>
          </Card>

          <Card title="支付记录">
            <div className="ui-breakdown">
              <div className="ui-breakdown-row">
                <span className="k">支付状态</span>
                <span>{paymentStatusLabel(order.payment_status ?? order.status)}</span>
              </div>
              <div className="ui-breakdown-row">
                <span className="k">支付方式</span>
                <span>{order.is_mock_payment ? '模拟支付（测试，非真实资金交易）' : '—'}</span>
              </div>
              <div className="ui-breakdown-row">
                <span className="k">支付时间</span>
                <span>{dateOrDash(order.paid_at)}</span>
              </div>
              <div className="ui-breakdown-row ui-breakdown-total">
                <span>订单快照金额</span>
                <span>{formatMoney(order.amount_minor, order.pricing_currency)}</span>
              </div>
            </div>
            <p className="subtle" style={{ marginTop: 12 }}>
              当前数据模型仅有订单状态字段，不存在独立支付流水表；此处仅展示系统已有记录，未虚构支付交易。
            </p>
          </Card>

          <Card title="数字交付记录">
            <div className="ui-breakdown">
              <div className="ui-breakdown-row">
                <span className="k">交付权益状态</span>
                <span>
                  {order.has_entitlement ? (
                    <StatusBadge s={order.entitlement_status ?? 'active'} human />
                  ) : (
                    '未生成'
                  )}
                </span>
              </div>
              <div className="ui-breakdown-row">
                <span className="k">交付文件</span>
                <span>{order.delivery_filename ?? '—'}</span>
              </div>
              <div className="ui-breakdown-row">
                <span className="k">交付生成时间</span>
                <span>{dateOrDash(order.delivery_created_at)}</span>
              </div>
            </div>
            <p className="subtle" style={{ marginTop: 12 }}>
              手续费、平台服务费、订单抽成与商户净额属于受控资金分录，正式 API
              未向商户端返回拆分明细，故此处不展示，避免呈现未经核实的数据。
            </p>
          </Card>

          <div className="ui-notice amber">
            <IconLock size={16} />
            <span>
              商户无权修改支付状态，也无权创建或撤销买家交付权益；相关操作受服务端状态机与审计约束。当前系统未提供商户侧订单操作入口。
            </span>
          </div>
        </>
      ) : null}

      <Toast msg={toast} />
    </MerchantShell>
  );
}
