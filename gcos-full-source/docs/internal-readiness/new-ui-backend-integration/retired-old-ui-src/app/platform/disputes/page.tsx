'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import { platformOpsApi, type DisputeView } from '../../../lib/ops-api';

export default function PlatformDisputesPage() {
  const [rows, setRows] = useState<DisputeView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(await platformOpsApi.disputes());
    } catch (e) {
      setError(e instanceof Error ? e.message : '争议列表加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <div className="ui-page-head">
        <div>
          <h1>争议复核</h1>
          <p className="muted">INTERNAL_SIMULATION / LOCAL_ONLY · 仅平台可裁决，终态不可变</p>
        </div>
        <button className="btn btn-outline btn-sm" type="button" onClick={() => void load()}>
          刷新
        </button>
      </div>
      {error && <AsyncError message={error} onRetry={() => void load()} />}
      {loading ? (
        <AsyncLoading label="争议加载中…" />
      ) : rows.length === 0 ? (
        <AsyncEmpty message="暂无争议" hint="买家提交后在此进入复核" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>编号</th>
                <th>订单</th>
                <th>状态</th>
                <th>原因</th>
                <th>证据数</th>
                <th>更新时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td>
                    <code>{d.id}</code>
                  </td>
                  <td>{d.orderNo}</td>
                  <td>{d.status}</td>
                  <td>{d.reason}</td>
                  <td>{d.evidence.length}</td>
                  <td>{new Date(d.updatedAt).toLocaleString('zh-CN')}</td>
                  <td>
                    <Link href={`/platform/disputes/${encodeURIComponent(d.id)}`}>复核</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
