'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  me,
  logout,
  isOk,
  isAuthoritativeEvidenceMissing,
  listMerchantRefunds,
  requestMerchantRefund,
  getMerchantRefund,
  type MerchantRefundView,
} from '../../../lib/auth-api';
import { MerchantShell } from '../../../components/merchant-shell';
import { Badge, Card, StatCard } from '../../../components/merchant-ui';
import { IconAlert, IconCheck, IconShoppingBag } from '../../../components/icons';

function tone(status: string): 'mint' | 'amber' | 'brand' | 'gray' {
  if (['SUCCEEDED', 'APPROVED'].includes(status)) return 'mint';
  if (['UNKNOWN', 'NEEDS_REVIEW', 'PROCESSING'].includes(status)) return 'amber';
  if (['REQUESTED', 'UNDER_REVIEW'].includes(status)) return 'brand';
  return 'gray';
}

export default function MerchantRefundsPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [rows, setRows] = useState<MerchantRefundView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [orderNo, setOrderNo] = useState('');
  const [filterOrderNo, setFilterOrderNo] = useState('');
  const [detail, setDetail] = useState<MerchantRefundView | null>(null);
  const [amountMinor, setAmountMinor] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError('');
    setNotice('');
    const amount = Number(amountMinor);
    if (!orderNo.trim() || !Number.isSafeInteger(amount) || amount <= 0 || !reason.trim()) {
      setError('请填写订单号、有效金额和退款原因');
      return;
    }
    setBusy(true);
    try {
      const r = await requestMerchantRefund({
        orderNo: orderNo.trim(),
        amountMinor: amount,
        reason: reason.trim(),
      });
      if (isOk(r)) {
        setNotice(`退款申请已提交：${r.data.refundId}`);
        setOrderNo('');
        setAmountMinor('');
        setReason('');
        const list = await listMerchantRefunds();
        if (isOk(list)) setRows(list.data);
        else setError(list.error.message);
      } else if (isAuthoritativeEvidenceMissing(r)) {
        setError('不可退款：该订单缺少订单权威 Binding 与支付凭证，无法进入退款流程。');
      } else setError(r.error.message);
    } catch {
      setError('无法连接服务，请稍后再试');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function load() {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/refunds');
        return;
      }
      setEmail(who.data.email);
      const r = await listMerchantRefunds(filterOrderNo.trim() || undefined);
      if (!active) return;
      if (isOk(r)) setRows(r.data);
      else setError(r.error.message);
      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [router, filterOrderNo]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  async function openDetail(refundId: string) {
    setError('');
    const r = await getMerchantRefund(refundId);
    if (isOk(r)) setDetail(r.data);
    else setError(r.error.message);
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

  const activeCount = rows.filter((r) =>
    ['REQUESTED', 'UNDER_REVIEW', 'PROCESSING', 'UNKNOWN'].includes(r.status),
  ).length;

  return (
    <MerchantShell email={email} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">退款管理</h1>
          <p className="ui-subtitle">查看本店买家的退款申请与处理进度；商户无权审批退款</p>
        </div>
        <Badge tone="brand" dot>
          只读进度
        </Badge>
      </div>

      {error && (
        <p className="alert alert-error" role="alert">
          <IconAlert size={16} /> {error}
        </p>
      )}
      {notice && (
        <p className="alert alert-success" role="status">
          <IconCheck size={16} /> {notice}
        </p>
      )}

      <Card title="发起退款申请">
        <div className="form-grid">
          <label>
            订单号
            <input
              value={orderNo}
              onChange={(e) => setOrderNo(e.target.value)}
              placeholder="输入本店订单号"
            />
          </label>
          <label>
            退款金额（最小货币单位，如「分」）
            <input
              type="number"
              min={1}
              value={amountMinor}
              onChange={(e) => setAmountMinor(e.target.value)}
              placeholder="例如 1000 表示 10.00"
            />
          </label>
          <label>
            退款原因
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="请说明退款原因"
            />
          </label>
        </div>
        <div style={{ marginTop: 12 }}>
          <button
            className="btn btn-primary"
            type="button"
            disabled={busy}
            onClick={() => void submit()}
          >
            {busy ? '提交中…' : '提交退款申请'}
          </button>
        </div>
        <p className="subtle" style={{ marginTop: 8 }}>
          商户仅可发起申请；审批、提交 Provider 与 UNKNOWN 恢复均由平台执行。 若订单缺少订单权威
          Binding 与支付凭证，将返回「不可退款」而不会创建退款单。
        </p>
      </Card>

      <Card title="退款记录筛选">
        <div className="form-grid">
          <label>
            按订单号筛选
            <input
              value={filterOrderNo}
              onChange={(e) => setFilterOrderNo(e.target.value)}
              placeholder="输入订单号后自动筛选"
            />
          </label>
        </div>
      </Card>

      {detail && (
        <Card title={`退款详情：${detail.refundId}`}>
          <dl className="kv">
            <div>
              <dt>状态</dt>
              <dd>{detail.status}</dd>
            </div>
            <div>
              <dt>账务状态</dt>
              <dd>{detail.ledgerStatus}</dd>
            </div>
            <div>
              <dt>退款金额</dt>
              <dd>
                {Number(detail.amountMinor) / 100} {detail.currency}
              </dd>
            </div>
            <div>
              <dt>代次</dt>
              <dd>{detail.generation}</dd>
            </div>
          </dl>
          <h3>状态历史</h3>
          {detail.statusHistory.length === 0 ? (
            <p className="muted">暂无状态历史。</p>
          ) : (
            <ul>
              {detail.statusHistory.map((h, i) => (
                <li key={`${h.createdAt ?? ''}:${i}`}>
                  {h.createdAt ? new Date(h.createdAt).toLocaleString('zh-CN') : '—'} ·{' '}
                  {h.action ?? '状态变更'} · {h.reasonCode ?? '—'}
                </li>
              ))}
            </ul>
          )}
          <button className="btn btn-ghost btn-sm" onClick={() => setDetail(null)}>
            关闭详情
          </button>
        </Card>
      )}

      <div
        className="ui-stat-grid"
        style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: 20 }}
      >
        <StatCard
          label="退款总数"
          value={rows.length}
          sub="本租户退款记录"
          icon={<IconShoppingBag size={20} />}
          tone="brand"
        />
        <StatCard
          label="处理中"
          value={activeCount}
          sub="等待平台处理或人工恢复"
          icon={<IconAlert size={20} />}
          tone="amber"
        />
        <StatCard
          label="已完成"
          value={rows.filter((r) => r.status === 'SUCCEEDED').length}
          sub="全额退款会撤销交付权限"
          icon={<IconCheck size={20} />}
          tone="mint"
        />
      </div>

      <Card title="退款记录">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>退款单号</th>
                <th>订单号</th>
                <th>金额</th>
                <th>退款状态</th>
                <th>账务状态</th>
                <th>申请时间</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.refundId}>
                  <td>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => void openDetail(row.refundId)}
                    >
                      <code>{row.refundId}</code>
                    </button>
                  </td>
                  <td>
                    <code>{row.orderNo}</code>
                  </td>
                  <td>
                    {Number(row.amountMinor) / 100} {row.currency}
                  </td>
                  <td>
                    <Badge tone={tone(row.status)} dot>
                      {row.status}
                    </Badge>
                  </td>
                  <td>
                    <Badge tone={row.ledgerStatus === 'NEEDS_REVIEW' ? 'amber' : 'gray'} dot>
                      {row.ledgerStatus}
                    </Badge>
                  </td>
                  <td>{new Date(row.createdAt).toLocaleString('zh-CN')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <p className="muted" style={{ padding: 16 }}>
              暂无退款申请。
            </p>
          )}
        </div>
      </Card>
    </MerchantShell>
  );
}
