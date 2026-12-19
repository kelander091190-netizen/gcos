'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { me, logout, isOk, type Identity } from '../../../lib/auth-api';
import {
  fulfillmentApi,
  fulfillmentResult,
  INTERNAL_FULFILLMENT_NOTICE,
  type ServiceOrderView,
  type ServiceProfileView,
} from '../../../lib/fulfillment-api';
import { MerchantShell } from '../../../components/merchant-shell';
import { Card, StatusBadge } from '../../../components/merchant-ui';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';

export default function FulfillmentListPage() {
  const router = useRouter();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [orders, setOrders] = useState<ServiceOrderView[]>([]);
  const [profiles, setProfiles] = useState<ServiceProfileView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [profileName, setProfileName] = useState('');
  const [orderNo, setOrderNo] = useState('');
  const [profileId, setProfileId] = useState('');
  const [title, setTitle] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [ordersResult, profilesResult] = await Promise.all([
      fulfillmentResult.listOrders(),
      fulfillmentResult.listProfiles(),
    ]);
    if (!ordersResult.ok) {
      setError(ordersResult.error.message);
      setLoading(false);
      return;
    }
    if (!profilesResult.ok) {
      setError(profilesResult.error.message);
      setLoading(false);
      return;
    }
    setOrders(ordersResult.data);
    setProfiles(profilesResult.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/fulfillment');
        return;
      }
      setIdentity(who.data);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    void load();
  }, [load, reload]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage(success);
      setReload((n) => n + 1);
    } catch (e) {
      setMessage(`操作失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <MerchantShell email={identity?.email ?? ''} role={identity?.role} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">数字商品与服务履约</h1>
          <p className="ui-subtitle">内部-only 服务档案与服务订单；不涉及公开上架或资金</p>
        </div>
        <div className="ui-head-actions">
          <span className="badge badge-amber">INTERNAL_ONLY</span>
        </div>
      </div>

      <div className="alert alert-amber">{INTERNAL_FULFILLMENT_NOTICE}</div>
      {message ? <div className="alert alert-info">{message}</div> : null}
      {loading ? <AsyncLoading /> : null}
      {!loading && error ? (
        <AsyncError message={error} onRetry={() => setReload((n) => n + 1)} />
      ) : null}

      {!loading && !error ? (
        <>
          <Card title="服务档案（内部-only，不开放公开支付 / 上架）">
            {profiles.length === 0 ? (
              <AsyncEmpty message="暂无服务档案" />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>id</th>
                    <th>名称</th>
                    <th>描述</th>
                    <th>模式</th>
                  </tr>
                </thead>
                <tbody>
                  {profiles.map((p) => (
                    <tr key={p.id}>
                      <td>{p.id}</td>
                      <td>{p.name}</td>
                      <td>{p.description ?? '—'}</td>
                      <td>
                        {p.fulfillment_mode} / {p.fact_mode}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <input
                value={profileName}
                maxLength={120}
                placeholder="服务档案名称"
                onChange={(e) => setProfileName(e.target.value)}
              />
              <button
                className="btn"
                disabled={busy || !profileName.trim()}
                onClick={() =>
                  void run(async () => {
                    const created = await fulfillmentApi.createProfile({ name: profileName });
                    setProfileId(created.id);
                    setProfileName('');
                  }, '服务档案已创建（内部-only）')
                }
              >
                新增服务档案
              </button>
            </div>
          </Card>

          <div style={{ height: 20 }} />

          <Card title="服务订单（仅 paid + MOCK_ONLY binding 可创建）">
            {orders.length === 0 ? (
              <AsyncEmpty message="暂无服务订单" hint="服务订单不会创建公开支付或上架入口" />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>orderNo</th>
                    <th>标题</th>
                    <th>状态</th>
                    <th>更新于</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td>{o.order_no}</td>
                      <td>{o.title}</td>
                      <td>
                        <StatusBadge s={o.state} human />
                      </td>
                      <td>{new Date(o.updated_at).toLocaleString()}</td>
                      <td>
                        <Link
                          className="btn btn-sm btn-ghost"
                          href={`/dashboard/fulfillment/${encodeURIComponent(o.order_no)}`}
                        >
                          详情
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="form-grid" style={{ marginTop: 16 }}>
              <label>
                订单号（需存在 paid MOCK_ONLY binding）
                <input
                  value={orderNo}
                  maxLength={64}
                  onChange={(e) => setOrderNo(e.target.value)}
                />
              </label>
              <label>
                服务档案 ID
                <input
                  value={profileId}
                  maxLength={26}
                  onChange={(e) => setProfileId(e.target.value)}
                />
              </label>
              <label>
                服务标题
                <input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
              </label>
              <button
                className="btn btn-primary"
                disabled={busy || !orderNo.trim() || !profileId.trim() || !title.trim()}
                onClick={() =>
                  void run(
                    () =>
                      fulfillmentApi.createOrder({ orderNo, serviceProfileId: profileId, title }),
                    '服务订单已创建（内部履约）',
                  )
                }
              >
                创建服务订单
              </button>
            </div>
            <p className="subtle" style={{ fontSize: 12 }}>
              缺少权威绑定时服务端拒绝（ORDER_ENTITLEMENT_MISSING）；前端不发起任何支付、退款或结算调用。
            </p>
          </Card>
        </>
      ) : null}
    </MerchantShell>
  );
}
