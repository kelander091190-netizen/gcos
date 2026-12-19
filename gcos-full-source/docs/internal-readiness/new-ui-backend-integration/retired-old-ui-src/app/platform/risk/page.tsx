'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { platformApi, type PlatformRiskItem } from '../../../lib/platform-api';
import {
  WorkspaceIntro,
  WorkspaceOverview,
  WorkspaceEmpty,
  WorkspaceGuide,
} from '../../../components/workspace-ui';

export default function PlatformRiskPage() {
  const [rows, setRows] = useState<PlatformRiskItem[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const r = await platformApi.risk();
      if (r.ok) setRows(r.data);
      else setError(r.error.message);
      setLoading(false);
    })();
  }, []);

  function dispositionHref(row: PlatformRiskItem): string | null {
    if (row.kind === 'REFUND_UNKNOWN' || row.kind === 'REFUND_LEDGER_REVIEW') {
      return `/platform/refunds?refundId=${encodeURIComponent(row.reference)}`;
    }
    if (row.kind === 'MERCHANT_SUSPENDED') {
      return `/platform/merchants/${encodeURIComponent(row.reference)}`;
    }
    if (row.kind === 'ORDER_ENTITLEMENT_MISSING') {
      return `/platform/orders/${encodeURIComponent(row.reference)}`;
    }
    return null;
  }

  const unknownCount = rows.filter((r) => r.kind === 'REFUND_UNKNOWN').length;
  const ledgerCount = rows.filter((r) => r.kind === 'REFUND_LEDGER_REVIEW').length;
  const orderCount = rows.filter((r) => r.kind === 'ORDER_ENTITLEMENT_MISSING').length;

  return (
    <div>
      <WorkspaceIntro
        eyebrow="风险与合规"
        title="风险与异常"
        lede="由真实退款、账务与订单交付状态派生的运营提示，按处置入口直达对应工作区。此页不代替人工风控裁决。"
        actions={
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => {
              setLoading(true);
              setError('');
              platformApi.risk().then((r) => {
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
      {error ? (
        <div className="alert alert-error" role="alert">
          {error}
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => {
              setLoading(true);
              setError('');
              platformApi.risk().then((r) => {
                if (r.ok) setRows(r.data);
                else setError(r.error.message);
                setLoading(false);
              });
            }}
          >
            重试
          </button>
        </div>
      ) : loading ? (
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      ) : (
        <>
          <WorkspaceOverview
            items={[
              {
                label: '异常总数',
                value: rows.length,
                sub: '待关注提示',
                tone: rows.length ? 'red' : 'mint',
              },
              {
                label: 'UNKNOWN 退款',
                value: unknownCount,
                sub: '状态待确认',
                tone: unknownCount ? 'amber' : 'default',
              },
              {
                label: '账务待复核',
                value: ledgerCount,
                sub: 'Ledger review',
                tone: ledgerCount ? 'amber' : 'default',
              },
              {
                label: '交付权益缺失',
                value: orderCount,
                sub: '订单异常',
                tone: orderCount ? 'red' : 'default',
              },
            ]}
          />
          <div className="ui-card p19a-table-card">
            <div className="ui-card-head">
              <h2>异常列表</h2>
            </div>
            <div className="ui-card-body flush">
              {rows.length === 0 ? (
                <WorkspaceEmpty
                  title="当前没有异常"
                  description="所有从真实业务状态派生的风险提示均已清空。新异常产生后会在此自动出现。"
                />
              ) : (
                <div className="ui-table-scroll">
                  <table className="ui-table">
                    <thead>
                      <tr>
                        <th>类型</th>
                        <th>租户</th>
                        <th>对象</th>
                        <th>说明</th>
                        <th>处置入口</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, index) => (
                        <tr key={`${row.kind}:${row.reference}:${index}`}>
                          <td>
                            <span className="ui-badge tone-amber">
                              <span className="ui-dot" /> {row.kind}
                            </span>
                          </td>
                          <td>
                            <code>{row.tenant_id || '—'}</code>
                          </td>
                          <td>
                            <code>{row.reference}</code>
                          </td>
                          <td style={{ whiteSpace: 'normal' }}>{row.detail}</td>
                          <td>
                            {dispositionHref(row) ? (
                              <Link className="btn btn-ghost btn-sm" href={dispositionHref(row)!}>
                                打开
                              </Link>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="p19a-table-note">共 {rows.length} 条 · 派生提示，非人工风控结论</div>
          </div>
        </>
      )}
      <div style={{ marginTop: 16 }}>
        <WorkspaceGuide>
          <strong>处置边界：</strong>
          异常提示来自真实状态偏差，不代表已被认定违规。终态裁决与高风险处置需经 Step-up
          与审计留痕，当前未开放自动处置。
        </WorkspaceGuide>
      </div>
    </div>
  );
}
