'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { me, logout, isOk, type Identity } from '../../../../lib/auth-api';
import {
  fulfillmentApi,
  fulfillmentResult,
  INTERNAL_FULFILLMENT_NOTICE,
  type ServiceOrderView,
  type ServiceOrderEventView,
  type ServiceOrderEventType,
} from '../../../../lib/fulfillment-api';
import { MerchantShell } from '../../../../components/merchant-shell';
import { Card, StatusBadge } from '../../../../components/merchant-ui';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../../components/async-state';

const EVENT_OPTIONS: Array<{ value: ServiceOrderEventType; label: string }> = [
  { value: 'START', label: '开始履约 (→ IN_PROGRESS)' },
  { value: 'MARK_DELIVERED', label: '标记已交付 (→ DELIVERED)' },
  { value: 'COMPLETE', label: '完成 (→ COMPLETED，终态)' },
  { value: 'BLOCK', label: '阻断 (→ BLOCKED，终态)' },
  { value: 'RAISE_EXCEPTION', label: '上报异常 (→ EXCEPTION，终态)' },
  { value: 'CANCEL', label: '取消 (→ CANCELLED，终态)' },
];

export default function FulfillmentDetailPage() {
  const router = useRouter();
  const params = useParams<{ orderNo: string }>();
  const orderNo = params.orderNo;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [order, setOrder] = useState<ServiceOrderView | null>(null);
  const [events, setEvents] = useState<ServiceOrderEventView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [eventType, setEventType] = useState<ServiceOrderEventType>('START');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [orderResult, eventsResult] = await Promise.all([
      fulfillmentResult.getOrder(orderNo),
      fulfillmentResult.listEvents(orderNo),
    ]);
    if (!orderResult.ok) {
      setError(orderResult.error.message);
      setLoading(false);
      return;
    }
    if (!eventsResult.ok) {
      setError(eventsResult.error.message);
      setLoading(false);
      return;
    }
    setOrder(orderResult.data);
    setEvents(eventsResult.data);
    setLoading(false);
  }, [orderNo]);

  useEffect(() => {
    let active = true;
    (async () => {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace(`/login?next=/dashboard/fulfillment/${encodeURIComponent(orderNo)}`);
        return;
      }
      setIdentity(who.data);
    })();
    return () => {
      active = false;
    };
  }, [router, orderNo]);

  useEffect(() => {
    void load();
  }, [load, reload]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  async function recordEvent() {
    setBusy(true);
    setMessage(null);
    try {
      await fulfillmentApi.recordEvent(orderNo, { type: eventType, note: note || null });
      setNote('');
      setMessage('履约事件已追加（append-only）');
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
          <h1 className="ui-title">服务订单履约详情</h1>
          <p className="ui-subtitle">{orderNo}</p>
        </div>
        {order ? (
          <div className="ui-head-actions">
            <StatusBadge s={order.state} human />
          </div>
        ) : null}
      </div>
      <Link href="/dashboard/fulfillment" className="back-link">
        ← 返回服务订单列表
      </Link>
      <div className="alert alert-amber">{INTERNAL_FULFILLMENT_NOTICE}</div>
      {message ? <div className="alert alert-info">{message}</div> : null}
      {loading ? <AsyncLoading /> : null}
      {!loading && error ? (
        <AsyncError message={error} onRetry={() => setReload((n) => n + 1)} />
      ) : null}

      {!loading && !error && order ? (
        <>
          <Card title="服务订单">
            <p>订单号：{order.order_no}</p>
            <p>服务档案 ID：{order.service_profile_id}</p>
            <p>标题：{order.title}</p>
            <p>
              状态：{order.state}（terminal：{String(order.terminal)}）
            </p>
            <p>
              标记：{order.fulfillment_mode} / {order.verification_mode} / {order.fact_mode} /{' '}
              {order.payment_calls}
            </p>
            <p className="subtle">{order.note}</p>
          </Card>

          <div style={{ height: 20 }} />

          <Card title="记录履约事件">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value as ServiceOrderEventType)}
              >
                {EVENT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <input
                value={note}
                maxLength={500}
                placeholder="事件说明（可选）"
                onChange={(e) => setNote(e.target.value)}
              />
              <button
                className="btn btn-primary"
                disabled={busy || order.terminal}
                onClick={() => void recordEvent()}
              >
                {order.terminal ? '终态不可继续记录' : '追加事件'}
              </button>
            </div>
            <p className="subtle" style={{ fontSize: 12 }}>
              状态链：NOT_STARTED → IN_PROGRESS → DELIVERED → COMPLETED；非终态可 BLOCKED /
              EXCEPTION / CANCELLED。终态拒绝任何后续事件。
            </p>
          </Card>

          <div style={{ height: 20 }} />

          <Card title="履约事件历史（append-only）">
            {events.length === 0 ? (
              <AsyncEmpty message="暂无履约事件" />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>事件</th>
                    <th>从</th>
                    <th>到</th>
                    <th>说明</th>
                    <th>操作者</th>
                    <th>时间</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id}>
                      <td>{e.type}</td>
                      <td>{e.from_state}</td>
                      <td>{e.to_state}</td>
                      <td>{e.note ?? '—'}</td>
                      <td>{e.actor_ref}</td>
                      <td>{new Date(e.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <p className="subtle">本页没有支付、退款、结算或提现按钮。</p>
        </>
      ) : null}
    </MerchantShell>
  );
}
