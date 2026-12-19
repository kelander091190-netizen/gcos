'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { isOk, listCustomers, logout, me, type MerchantCustomerView } from '../../../lib/auth-api';
import { formatMoney } from '../../../lib/order-api';
import { MerchantShell } from '../../../components/merchant-shell';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import { Badge, Card } from '../../../components/merchant-ui';

/**
 * Customer directory. There is no tenant filter because the API derives the
 * tenant from the authenticated session; this page only renders what the API
 * returns and never computes ownership itself.
 */
export default function MerchantCustomersPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [rows, setRows] = useState<MerchantCustomerView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await listCustomers();
      if (isOk(result)) setRows(result.data);
      else setError(result.error.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法连接服务');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const who = await me();
        if (!active) return;
        if (!isOk(who)) {
          router.replace('/login?next=/dashboard/customers');
          return;
        }
        setEmail(who.data.email);
        await load();
      } catch (e) {
        if (active) {
          setError(e instanceof Error ? e.message : '身份校验失败');
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [router, load]);

  async function signOut(): Promise<void> {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  if (loading && !email) {
    return (
      <div className="auth-page">
        <AsyncLoading label="加载中…" />
      </div>
    );
  }

  return (
    <MerchantShell email={email} onLogout={() => void signOut()}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">客户管理</h1>
          <p className="ui-subtitle">
            按本店订单聚合的客户资料：订单数、累计金额与最近下单时间。数据范围由服务端会话租户决定。
          </p>
        </div>
        <Badge tone="brand" dot>
          SESSION TENANT SCOPE
        </Badge>
      </div>

      {error && <AsyncError message={error} onRetry={() => void load()} />}

      <Card
        title="本店客户"
        extra={
          <button className="btn btn-outline btn-sm" type="button" onClick={() => void load()}>
            刷新
          </button>
        }
        flush
      >
        {loading ? (
          <AsyncLoading label="客户列表加载中…" />
        ) : rows.length === 0 ? (
          <AsyncEmpty
            message="暂无客户记录"
            hint="本店产生订单后，客户资料会在此按买家邮箱聚合展示。"
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>买家邮箱</th>
                  <th>订单数</th>
                  <th>累计金额</th>
                  <th>最近下单</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.buyer_email}:${row.pricing_currency}`}>
                    <td className="ui-cell-strong">{row.buyer_email}</td>
                    <td>{row.order_count}</td>
                    <td>{formatMoney(row.total_amount_minor, row.pricing_currency)}</td>
                    <td className="ui-cell-sub">
                      {new Date(row.latest_order_at).toLocaleString('zh-CN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </MerchantShell>
  );
}
