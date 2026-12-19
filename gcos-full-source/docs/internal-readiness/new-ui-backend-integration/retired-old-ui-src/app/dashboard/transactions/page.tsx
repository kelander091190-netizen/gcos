'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  me,
  logout,
  isOk,
  listMerchantTransactions,
  getMerchantReviewStatus,
  type MerchantTransactionView,
  type MerchantReviewStatus,
} from '../../../lib/auth-api';
import { MerchantShell } from '../../../components/merchant-shell';
import { Badge, Card, StatCard } from '../../../components/merchant-ui';
import { IconAlert, IconCheck, IconWallet } from '../../../components/icons';

export default function MerchantTransactionsPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [rows, setRows] = useState<MerchantTransactionView[]>([]);
  const [review, setReview] = useState<MerchantReviewStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/transactions');
        return;
      }
      setEmail(who.data.email);
      const [tx, status] = await Promise.all([
        listMerchantTransactions(),
        getMerchantReviewStatus(),
      ]);
      if (!active) return;
      if (!isOk(tx)) {
        setError(tx.error.message);
        setLoading(false);
        return;
      }
      if (!isOk(status)) {
        setError(status.error.message);
        setLoading(false);
        return;
      }
      setRows(tx.data);
      setReview(status.data);
      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [router]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  if (loading) {
    return (
      <div className="auth-page">
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      </div>
    );
  }

  const totalsByCurrency = new Map<string, { order: number; refund: number }>();
  for (const row of rows) {
    const bucket = totalsByCurrency.get(row.currency) ?? { order: 0, refund: 0 };
    if (row.type === 'ORDER') bucket.order += row.amount_minor;
    else bucket.refund += row.amount_minor;
    totalsByCurrency.set(row.currency, bucket);
  }
  const currencies = [...totalsByCurrency.keys()].sort();

  return (
    <MerchantShell email={email} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">交易与账务记录</h1>
          <p className="ui-subtitle">订单金额快照 · 退款记录 · 财务事件关联（只读）</p>
        </div>
        <Badge tone={review?.operational_status === 'active' ? 'mint' : 'amber'} dot>
          {review?.operational_status ?? '—'}
        </Badge>
      </div>

      {error && (
        <p className="alert alert-error" role="alert">
          <IconAlert size={16} /> {error}
        </p>
      )}

      <div className="alert alert-amber">
        本页仅展示订单与退款的交易记录和财务事件关联；无钱包、可提现余额、资金池或 Ledger 修改入口。
        {review?.review_decision_source === 'MERCHANT_REVIEW'
          ? ` KYB 审核状态：${review.review_decision}；审核状态不改变店铺可用性。`
          : review?.review_decision_source === 'NOT_IMPLEMENTED'
            ? ' 正式商户审核状态尚未部署。'
            : ' 尚未提交正式 KYB 审核。'}
      </div>

      <div
        className="ui-stat-grid"
        style={{
          gridTemplateColumns: `repeat(${Math.max(1, currencies.length + 1)}, minmax(180px, 1fr))`,
          marginBottom: 20,
        }}
      >
        {currencies.length === 0 ? (
          <StatCard
            label="订单金额合计"
            value="无数据"
            sub="暂无可汇总的交易记录"
            icon={<IconWallet size={20} />}
            tone="brand"
          />
        ) : (
          currencies.map((currency) => {
            const total = totalsByCurrency.get(currency)!;
            return (
              <div key={currency} style={{ display: 'contents' }}>
                <StatCard
                  label={`${currency} 订单合计`}
                  value={(total.order / 100).toFixed(2)}
                  sub={currency}
                  icon={<IconWallet size={20} />}
                  tone="brand"
                />
                <StatCard
                  label={`${currency} 退款合计`}
                  value={(total.refund / 100).toFixed(2)}
                  sub={currency}
                  icon={<IconAlert size={20} />}
                  tone="amber"
                />
              </div>
            );
          })
        )}
        <StatCard
          label="账务事件数"
          value={rows.filter((r) => r.ledger?.event_id).length}
          sub="通过财务事件函数关联"
          icon={<IconCheck size={20} />}
          tone="mint"
        />
      </div>

      <Card title="交易明细">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>类型</th>
                <th>订单号</th>
                <th>金额</th>
                <th>状态</th>
                <th>账务状态</th>
                <th>财务事件 / 证据</th>
                <th>时间</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.type}:${row.reference}`}>
                  <td>
                    <Badge tone={row.type === 'ORDER' ? 'brand' : 'amber'} dot>
                      {row.type}
                    </Badge>
                  </td>
                  <td>
                    <code>{row.order_no}</code>
                  </td>
                  <td>
                    {(row.amount_minor / 100).toFixed(2)} {row.currency}
                  </td>
                  <td>{row.status}</td>
                  <td>{row.ledger_status}</td>
                  <td>
                    {row.ledger?.event_id ? <code>{row.ledger.event_id}</code> : null}
                    {row.evidence_digest ? (
                      <div className="subtle">
                        证据 <code>{row.evidence_digest.slice(0, 12)}…</code>
                      </div>
                    ) : !row.ledger?.event_id ? (
                      '—'
                    ) : null}
                  </td>
                  <td>{new Date(row.created_at).toLocaleString('zh-CN')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <p className="muted" style={{ padding: 16 }}>
              暂无交易记录。
            </p>
          )}
        </div>
      </Card>
    </MerchantShell>
  );
}
