'use client';

import { useEffect, useMemo, useState } from 'react';
import { platformApi, formatMoney, fmtDate, type ProductRow } from '../../../lib/platform-api';
import {
  WorkspaceIntro,
  WorkspaceOverview,
  WorkspaceEmpty,
  WorkspaceGuide,
} from '../../../components/workspace-ui';

export default function PlatformProductsPage() {
  const [rows, setRows] = useState<ProductRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  useEffect(() => {
    (async () => {
      const r = await platformApi.products();
      if (r.ok) setRows(r.data);
      else setError(r.error.message);
      setLoading(false);
    })();
  }, []);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return rows.filter((p) => {
      if (statusFilter && p.status !== statusFilter) return false;
      if (!kw) return true;
      return [p.name, p.merchant_name, p.store_name].some((v) =>
        String(v ?? '')
          .toLowerCase()
          .includes(kw),
      );
    });
  }, [rows, keyword, statusFilter]);

  const activeCount = rows.filter((p) => p.status === 'active').length;
  const digitalCount = rows.filter((p) => p.has_digital).length;

  return (
    <div>
      <WorkspaceIntro
        eyebrow="治理 · 商品"
        title="商品治理"
        lede="只读查看全平台商品发布状态与关联情况。金额均为标价（整数最小货币单位），非真实成交；平台不修改业务库商品状态。"
        actions={
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => {
              setLoading(true);
              setError('');
              platformApi.products().then((r) => {
                if (r.ok) setRows(r.data);
                else setError(r.error.message);
                setLoading(false);
              });
            }}
          >
            刷新
          </button>
        }
      />
      {!loading && !error && (
        <WorkspaceOverview
          items={[
            { label: '商品总数', value: rows.length, sub: '平台已登记商品', tone: 'brand' },
            { label: '已上架', value: activeCount, sub: 'status = active', tone: 'mint' },
            { label: '数字商品', value: digitalCount, sub: '含数字交付文件', tone: 'blue' },
            {
              label: '当前筛选',
              value: filtered.length,
              sub: `共 ${rows.length} 条`,
              tone: 'default',
            },
          ]}
        />
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {loading ? (
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      ) : (
        <div className="ui-card p19a-table-card">
          <div className="ui-card-head">
            <h2>商品列表</h2>
            <div className="ui-head-actions">
              <div className="ui-search">
                <input
                  placeholder="搜索商品 / 商户 / 店铺"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  aria-label="搜索商品"
                />
              </div>
              <select
                className="ui-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="按状态筛选"
              >
                <option value="">全部状态</option>
                <option value="active">active</option>
                <option value="draft">draft</option>
                <option value="archived">archived</option>
              </select>
            </div>
          </div>
          <div className="ui-card-body flush">
            {rows.length === 0 ? (
              <WorkspaceEmpty
                title="平台暂无商品"
                description="商户发布商品后会在此登记。平台侧只读，不直接创建或修改商品。"
              />
            ) : filtered.length === 0 ? (
              <WorkspaceEmpty title="没有匹配的商品" description="调整搜索词或状态筛选后重试。" />
            ) : (
              <div className="ui-table-scroll">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>商品</th>
                      <th>所属商户</th>
                      <th>店铺</th>
                      <th>状态</th>
                      <th>标价</th>
                      <th>数字文件</th>
                      <th>创建时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <span className="ui-cell-main">{p.name}</span>
                        </td>
                        <td>{p.merchant_name}</td>
                        <td>{p.store_name || '—'}</td>
                        <td>
                          <span
                            className={`ui-badge ${p.status === 'active' ? 'tone-mint' : 'tone-amber'}`}
                          >
                            <span className="ui-dot" /> {p.status}
                          </span>
                        </td>
                        <td>{formatMoney(p.amount_minor, p.pricing_currency)}</td>
                        <td>{p.has_digital ? '是' : '否'}</td>
                        <td className="ui-cell-sub">{fmtDate(p.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="p19a-table-note">
            共 {filtered.length} / {rows.length} 条 · 数据来自平台只读商品接口，状态以服务端为准
          </div>
        </div>
      )}
      <div style={{ marginTop: 16 }}>
        <WorkspaceGuide>
          <strong>治理边界：</strong>
          此处仅提供观察与检索。商品上下架由商户在自己后台完成；平台需要变更商品状态时必须走带审计与
          Step-up 的专用运营流程，当前未开放。
        </WorkspaceGuide>
      </div>
    </div>
  );
}
