'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { platformApi, formatMoney, fmtDate, type OrderRow } from '../../../lib/platform-api';
import {
  WorkspaceIntro,
  WorkspaceOverview,
  WorkspaceEmpty,
  WorkspaceGuide,
} from '../../../components/workspace-ui';

const STATUSES = ['', 'pending_payment', 'paid', 'payment_failed', 'cancelled'];

export default function PlatformOrdersPage() {
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  async function load(s: string) {
    setLoading(true);
    setError('');
    try {
      const r = await platformApi.orders(s);
      if (r.ok) setRows(r.data);
      else setError(r.error.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法连接服务');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load('');
  }, []);

  const paidCount = rows.filter((o) => o.status === 'paid').length;
  const failedCount = rows.filter(
    (o) => o.status === 'payment_failed' || o.status === 'cancelled',
  ).length;
  const entitlementCount = rows.filter((o) => o.entitlement_active > 0).length;

  return (
    <div>
      <WorkspaceIntro
        eyebrow="交易观察 · 订单"
        title="订单查询"
        lede="全平台订单只读视图，按支付状态筛选。平台无法修改支付状态、伪造交付权益或直接操作文件权限。"
        actions={
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => void load(status)}
          >
            刷新
          </button>
        }
      />
      {!loading && !error && (
        <WorkspaceOverview
          items={[
            {
              label: '当前检索',
              value: rows.length,
              sub: status ? `状态 ${status}` : '全部状态',
              tone: 'brand',
            },
            { label: '已支付', value: paidCount, sub: 'Mock 支付，非真实收入', tone: 'mint' },
            { label: '失败 / 取消', value: failedCount, sub: '需关注的异常订单', tone: 'red' },
            {
              label: '已授权交付',
              value: entitlementCount,
              sub: 'entitlement_active > 0',
              tone: 'blue',
            },
          ]}
        />
      )}
      <div className="alert alert-amber" role="note">
        平台后台默认只读：所有支付均为 <strong>Mock Payment</strong>，不代表真实收入。真实 Provider
        通道与对账未接入。
      </div>
      <div className="ui-card p19a-table-card">
        <div className="ui-card-head">
          <h2>订单列表</h2>
          <div className="ui-head-actions">
            <select
              className="ui-select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                void load(e.target.value);
              }}
              aria-label="按支付状态筛选"
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s === '' ? '全部状态' : s}
                </option>
              ))}
            </select>
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              onClick={() => {
                setStatus('');
                void load('');
              }}
            >
              重置
            </button>
          </div>
        </div>
        <div className="ui-card-body flush">
          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          {loading ? (
            <p className="loading">
              <span className="spinner" /> 加载中…
            </p>
          ) : rows.length === 0 ? (
            <WorkspaceEmpty
              title="没有匹配的订单"
              description={status ? '当前支付状态下暂无订单，换个状态重试。' : '尚无订单记录。'}
              actions={
                status ? (
                  <button
                    className="btn btn-outline btn-sm"
                    type="button"
                    onClick={() => {
                      setStatus('');
                      void load('');
                    }}
                  >
                    查看全部
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="ui-table-scroll">
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>订单号</th>
                    <th>商户</th>
                    <th>商品</th>
                    <th>买家邮箱</th>
                    <th>金额</th>
                    <th>支付状态</th>
                    <th>交付</th>
                    <th>创建时间</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((o) => (
                    <tr key={o.order_no}>
                      <td>
                        <Link href={`/platform/orders/${encodeURIComponent(o.order_no)}`}>
                          <code>{o.order_no}</code>
                        </Link>
                      </td>
                      <td>{o.merchant_name}</td>
                      <td>{o.product_name}</td>
                      <td className="ui-cell-sub">{o.buyer_email}</td>
                      <td>{formatMoney(o.amount_minor, o.pricing_currency)}</td>
                      <td>
                        <span
                          className={`ui-badge ${o.status === 'paid' ? 'tone-mint' : o.status === 'payment_failed' || o.status === 'cancelled' ? 'tone-red' : 'tone-amber'}`}
                        >
                          <span className="ui-dot" /> {o.status}
                        </span>{' '}
                        {o.is_mock_payment && <span className="ui-cell-sub">Mock</span>}
                      </td>
                      <td>{o.entitlement_active > 0 ? '已授权' : '—'}</td>
                      <td className="ui-cell-sub">{fmtDate(o.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="p19a-table-note">共 {rows.length} 条 · 支付与交付状态以服务端为准</div>
      </div>
      <div style={{ marginTop: 16 }}>
        <WorkspaceGuide>
          <strong>观察口径：</strong>支付状态来自 Provider 模拟事实；交付授权是 GCOS
          业务资格；两者独立展示，不混用为单一"成功"结论。
        </WorkspaceGuide>
      </div>
    </div>
  );
}
