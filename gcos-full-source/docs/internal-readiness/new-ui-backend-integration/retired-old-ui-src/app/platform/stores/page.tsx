'use client';

import { useEffect, useMemo, useState } from 'react';
import { platformApi, fmtDate, type StoreRow } from '../../../lib/platform-api';
import {
  WorkspaceIntro,
  WorkspaceOverview,
  WorkspaceEmpty,
  WorkspaceGuide,
} from '../../../components/workspace-ui';

export default function PlatformStoresPage() {
  const [rows, setRows] = useState<StoreRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  useEffect(() => {
    (async () => {
      const r = await platformApi.stores();
      if (r.ok) setRows(r.data);
      else setError(r.error.message);
      setLoading(false);
    })();
  }, []);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return rows.filter((s) => {
      if (statusFilter && s.status !== statusFilter) return false;
      if (!kw) return true;
      return [s.name, s.merchant_name, s.slug].some((v) =>
        String(v ?? '')
          .toLowerCase()
          .includes(kw),
      );
    });
  }, [rows, keyword, statusFilter]);

  const publicCount = rows.filter((s) => s.is_public).length;
  const activeCount = rows.filter((s) => s.status === 'active').length;
  const productTotal = rows.reduce((sum, s) => sum + (s.product_count || 0), 0);

  return (
    <div>
      <WorkspaceIntro
        eyebrow="治理 · 店铺"
        title="店铺管理"
        lede="只读查看店铺状态、所属商户与商品关联。平台不直接修改业务数据库状态。"
        actions={
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => {
              setLoading(true);
              setError('');
              platformApi.stores().then((r) => {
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
            { label: '店铺总数', value: rows.length, sub: '平台已登记店铺', tone: 'brand' },
            { label: '已上架', value: activeCount, sub: 'status = active', tone: 'mint' },
            { label: '公开展示', value: publicCount, sub: 'is_public = true', tone: 'blue' },
            { label: '关联商品', value: productTotal, sub: '全部店铺合计', tone: 'default' },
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
            <h2>店铺列表</h2>
            <div className="ui-head-actions">
              <div className="ui-search">
                <input
                  placeholder="搜索店铺 / 商户 / Slug"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  aria-label="搜索店铺"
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
                <option value="suspended">suspended</option>
              </select>
            </div>
          </div>
          <div className="ui-card-body flush">
            {rows.length === 0 ? (
              <WorkspaceEmpty
                title="平台暂无店铺"
                description="商户完成店铺设置后在此登记。平台侧只读，不直接创建店铺。"
              />
            ) : filtered.length === 0 ? (
              <WorkspaceEmpty title="没有匹配的店铺" description="调整搜索词或状态筛选后重试。" />
            ) : (
              <div className="ui-table-scroll">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>店铺</th>
                      <th>所属商户</th>
                      <th>Slug</th>
                      <th>公开</th>
                      <th>状态</th>
                      <th>商品数</th>
                      <th>创建时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <span className="ui-cell-main">{s.name}</span>
                        </td>
                        <td>{s.merchant_name}</td>
                        <td>
                          <code>{s.slug}</code>
                        </td>
                        <td>{s.is_public ? '是' : '否'}</td>
                        <td>
                          <span
                            className={`ui-badge ${s.status === 'active' ? 'tone-mint' : 'tone-amber'}`}
                          >
                            <span className="ui-dot" /> {s.status}
                          </span>
                        </td>
                        <td>{s.product_count}</td>
                        <td className="ui-cell-sub">{fmtDate(s.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="p19a-table-note">
            共 {filtered.length} / {rows.length} 条 · 数据来自平台只读店铺接口
          </div>
        </div>
      )}
      <div style={{ marginTop: 16 }}>
        <WorkspaceGuide>
          <strong>治理边界：</strong>
          店铺公开状态与内容由商户控制。平台如需下架违规店铺，应使用带审计留痕的商户生命周期流程，而非直接改写业务库。
        </WorkspaceGuide>
      </div>
    </div>
  );
}
