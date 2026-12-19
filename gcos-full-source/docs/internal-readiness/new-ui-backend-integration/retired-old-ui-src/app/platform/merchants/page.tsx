'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { platformApi, type MerchantRow } from '../../../lib/platform-api';
import {
  WorkspaceIntro,
  WorkspaceOverview,
  WorkspaceEmpty,
  WorkspaceGuide,
} from '../../../components/workspace-ui';

export default function PlatformMerchantsPage() {
  const [rows, setRows] = useState<MerchantRow[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  async function load(q: string) {
    setLoading(true);
    setError('');
    try {
      const r = await platformApi.merchants(q);
      if (r.ok) setRows(r.data);
      else setError(r.error.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法连接服务');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // Restore the query from the top-bar global search (?q=...) so the
    // navigation search is a real filter, not a dead control.
    const initial = new URLSearchParams(window.location.search).get('q')?.trim() ?? '';
    setSearch(initial);
    void load(initial);
  }, []);

  const activeCount = rows.filter((m) => m.status === 'active').length;
  const storeTotal = rows.reduce((n, m) => n + (m.store_count || 0), 0);
  const productTotal = rows.reduce((n, m) => n + (m.product_count || 0), 0);
  const orderTotal = rows.reduce((n, m) => n + (m.order_count || 0), 0);

  return (
    <div>
      <WorkspaceIntro
        eyebrow="生命周期 · 商户"
        title="商户管理"
        lede="查看平台全部商户及其关联数据，按名称、邮箱或 ID 检索。商户状态变更会记录审计日志。"
        actions={
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => void load(search)}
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
              sub: search ? `关键字「${search}」` : '全部商户',
              tone: 'brand',
            },
            { label: '正常经营', value: activeCount, sub: 'status = active', tone: 'mint' },
            {
              label: '店铺 / 商品',
              value: `${storeTotal} / ${productTotal}`,
              sub: '关联资源合计',
              tone: 'blue',
            },
            { label: '订单合计', value: orderTotal, sub: '全平台 Mock 订单', tone: 'default' },
          ]}
        />
      )}
      <div className="ui-card p19a-table-card">
        <div className="ui-card-head">
          <h2>商户列表</h2>
          <div className="ui-head-actions">
            <div className="ui-search">
              <input
                placeholder="搜索商户名称 / 邮箱 / ID"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void load(search);
                }}
                aria-label="搜索商户"
              />
            </div>
            <button className="btn btn-sm" type="button" onClick={() => void load(search)}>
              搜索
            </button>
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              onClick={() => {
                setSearch('');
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
              title={search ? '没有匹配的商户' : '平台暂无商户'}
              description={search ? '换个关键字或重置检索条件重试。' : '商户完成注册后在此登记。'}
              actions={
                search ? (
                  <button
                    className="btn btn-outline btn-sm"
                    type="button"
                    onClick={() => {
                      setSearch('');
                      void load('');
                    }}
                  >
                    清除筛选
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="ui-table-scroll">
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>商户</th>
                    <th>状态</th>
                    <th>用户</th>
                    <th>店铺</th>
                    <th>商品</th>
                    <th>订单</th>
                    <th>注册时间</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <span className="ui-cell-main">{m.display_name || m.name}</span>
                        <div className="ui-cell-sub">{m.contact_email || m.name}</div>
                      </td>
                      <td>
                        <span
                          className={`ui-badge ${m.status === 'active' ? 'tone-mint' : 'tone-amber'}`}
                        >
                          <span className="ui-dot" /> {m.status}
                        </span>
                      </td>
                      <td>{m.user_count}</td>
                      <td>{m.store_count}</td>
                      <td>{m.product_count}</td>
                      <td>{m.order_count}</td>
                      <td className="ui-cell-sub">
                        {new Date(m.created_at).toLocaleDateString('zh-CN')}
                      </td>
                      <td>
                        <Link href={`/platform/merchants/${m.id}`} className="btn btn-sm btn-ghost">
                          详情
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="p19a-table-note">
          共 {rows.length} 条 · 数据来自平台只读商户接口；状态变更须走审计流程
        </div>
      </div>
      <div style={{ marginTop: 16 }}>
        <WorkspaceGuide>
          <strong>生命周期操作：</strong>商户停用 / 恢复、KYB 复核属于敏感运营动作，受 RBAC 与
          Step-up 保护，需在商户详情中执行并留痕。
        </WorkspaceGuide>
      </div>
    </div>
  );
}
