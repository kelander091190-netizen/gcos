'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  platformApi,
  platformMe,
  hasPlatformPermission,
  formatMoney,
  fmtDate,
  type AuditRow,
  type MerchantDetail,
  type PlatformIdentity,
  type PlatformMerchantReview,
} from '../../../../lib/platform-api';

export default function PlatformMerchantDetailPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<MerchantDetail | null>(null);
  const [me, setMe] = useState<PlatformIdentity | null>(null);
  const [review, setReview] = useState<PlatformMerchantReview | null>(null);
  const [error, setError] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [reason, setReason] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [reviewReason, setReviewReason] = useState('');
  const [reviewPassword, setReviewPassword] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [auditError, setAuditError] = useState('');
  const [auditRequestId, setAuditRequestId] = useState('');

  async function load() {
    const [r, reviews] = await Promise.all([
      platformApi.merchantDetail(params.id),
      platformApi.merchantReviews(),
    ]);
    if (r.ok) setData(r.data);
    else setError(r.error.message);
    if (reviews.ok) {
      setReview(reviews.data.find((row) => row.tenantId === params.id) ?? null);
      setReviewError('');
    } else setReviewError(reviews.error.message);
  }

  useEffect(() => {
    void load();
    void platformMe().then((r) => {
      if (r.ok) setMe(r.data);
    });
  }, [params.id]);

  // Read-only audit projection. The /platform/audit endpoint is guarded by
  // PlatformGuard with platform:audit:read; filtering here only narrows the
  // already-authorized response and never bypasses server permissions.
  useEffect(() => {
    if (!hasPlatformPermission(me, 'platform:audit:read')) return;
    let active = true;
    (async () => {
      const r = await platformApi.audit(200);
      if (!active) return;
      if (r.ok) {
        setAuditRows(r.data.filter((a) => a.target_type === 'tenant' && a.target_id === params.id));
        setAuditRequestId(r.request_id);
        setAuditError('');
      } else setAuditError(r.error.message);
    })();
    return () => {
      active = false;
    };
  }, [me, params.id]);

  const canSuspend = hasPlatformPermission(me, 'platform:merchant:suspend');
  const canReview = canSuspend;

  function allowedReviewDecisions(
    state: string | undefined,
  ): Array<'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_INFO'> {
    if (state === 'NOT_SUBMITTED') return ['PENDING'];
    if (state === 'PENDING') return ['APPROVED', 'REJECTED', 'NEEDS_INFO'];
    if (state === 'NEEDS_INFO') return ['PENDING'];
    return [];
  }

  async function decideReview(decision: 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_INFO') {
    if (reviewReason.trim().length < 3) {
      setReviewError('请填写审核原因（至少 3 个字符，记入审计）');
      return;
    }
    if (!reviewPassword) {
      setReviewError('KYB 审核必须输入平台账号密码进行二次授权');
      return;
    }
    setReviewError('');
    setReviewBusy(true);
    const r = await platformApi.decideMerchantReview(
      params.id,
      decision,
      reviewReason.trim(),
      reviewPassword,
    );
    setReviewBusy(false);
    if (!r.ok) {
      setReviewError(r.error.message);
      return;
    }
    setReviewPassword('');
    await load();
  }

  async function changeStatus(status: 'active' | 'suspended') {
    if (reason.trim().length < 3) {
      setError('请填写操作原因（至少 3 个字符）');
      return;
    }
    if (!confirmPassword) {
      setError('敏感操作必须输入平台账号密码进行二次授权');
      return;
    }
    setError('');
    setBusy(true);
    const r = await platformApi.setStatus(params.id, status, reason.trim(), confirmPassword);
    setBusy(false);
    if (!r.ok) {
      setError(r.error.message);
      return;
    }
    setReason('');
    setConfirmPassword('');
    await load();
  }

  if (error && !data) return <div className="alert alert-error">{error}</div>;
  if (!data)
    return (
      <p className="loading">
        <span className="spinner" /> 加载中…
      </p>
    );
  const m = data.merchant;

  return (
    <div>
      <Link href="/platform/merchants" className="btn btn-sm btn-ghost">
        ← 返回商户列表
      </Link>
      <h1 style={{ marginTop: 12 }}>{m?.display_name || m?.name || '商户详情'}</h1>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-head">
          <h2>商户信息</h2>
          {m && (
            <span className={`badge ${m.status === 'active' ? 'badge-mint' : 'badge-amber'}`}>
              {m.status}
            </span>
          )}
        </div>
        <dl className="kv">
          <div>
            <dt>商户 ID</dt>
            <dd>
              <code>{m?.id}</code>
            </dd>
          </div>
          <div>
            <dt>名称</dt>
            <dd>{m?.name}</dd>
          </div>
          <div>
            <dt>联系邮箱</dt>
            <dd>{m?.contact_email || '—'}</dd>
          </div>
          <div>
            <dt>注册时间</dt>
            <dd>{m ? fmtDate(m.created_at) : '—'}</dd>
          </div>
        </dl>
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <div className="card-head">
          <h2>KYB 审核（Migration 0026）</h2>
          {review && (
            <span className={`badge ${review.state === 'APPROVED' ? 'badge-mint' : 'badge-amber'}`}>
              {review.state}
            </span>
          )}
        </div>
        {reviewError && <div className="alert alert-error">{reviewError}</div>}
        {!review && <p className="muted">{reviewError ? '' : '该商户尚未提交正式 KYB 审核。'}</p>}
        {review && (
          <>
            <dl className="kv">
              <div>
                <dt>原因码</dt>
                <dd>{review.reasonCode || '—'}</dd>
              </div>
              <div>
                <dt>审核人</dt>
                <dd>{review.reviewerUserId || '—'}</dd>
              </div>
              <div>
                <dt>审核时间</dt>
                <dd>{review.reviewedAt ? fmtDate(review.reviewedAt) : '—'}</dd>
              </div>
              <div>
                <dt>策略版本</dt>
                <dd>{review.policyVersion}</dd>
              </div>
              <div>
                <dt>最近更新</dt>
                <dd>{fmtDate(review.updatedAt)}</dd>
              </div>
            </dl>
            <p className="muted">KYB 审核状态独立于店铺运营状态；审核通过不会自动启用商户。</p>
            {canReview && allowedReviewDecisions(review.state).length > 0 && (
              <>
                <div className="field">
                  <label htmlFor="reviewReason">审核原因（必填，记入审计）</label>
                  <input
                    id="reviewReason"
                    value={reviewReason}
                    onChange={(e) => setReviewReason(e.target.value)}
                    placeholder="例如：资料核验完成"
                  />
                </div>
                <div className="field">
                  <label htmlFor="reviewPassword">二次授权密码（平台账号密码）</label>
                  <input
                    id="reviewPassword"
                    type="password"
                    value={reviewPassword}
                    onChange={(e) => setReviewPassword(e.target.value)}
                    placeholder="再次输入平台账号密码"
                  />
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                  {allowedReviewDecisions(review.state).map((decision) => (
                    <button
                      key={decision}
                      className={`btn ${decision === 'REJECTED' ? 'btn-danger' : ''}`}
                      disabled={reviewBusy}
                      onClick={() => void decideReview(decision)}
                    >
                      {decision === 'PENDING'
                        ? '提交审核'
                        : decision === 'APPROVED'
                          ? '批准'
                          : decision === 'REJECTED'
                            ? '驳回'
                            : '需补充资料'}
                    </button>
                  ))}
                </div>
              </>
            )}
            {canReview && allowedReviewDecisions(review.state).length === 0 && (
              <p className="subtle">当前审核状态为终态，不能继续修改。</p>
            )}
          </>
        )}
      </div>

      {canSuspend && m && (
        <div className="card">
          <div className="card-head">
            <h2>商户状态管理</h2>
            <span className={`badge ${m.status === 'active' ? 'badge-mint' : 'badge-amber'}`}>
              当前状态：{m.status === 'active' ? 'active（正常）' : 'suspended（已限制）'}
            </span>
          </div>
          <p className="muted">
            限制后：商户无法登录与管理商品、公开店铺不可访问、无法新建订单；
            <strong>已支付买家仍可继续下载已购买商品，合法交付权益不受影响</strong>。
            恢复前须复核商户申诉材料（身份合规申诉请在
            <Link href="/platform/identity/cases"> 身份合规案件 </Link>
            中查看）；每次变更均记录审计日志，理由将原样写入。
          </p>
          <div className="field">
            <label htmlFor="reason">限制 / 恢复 / 申诉复核理由（必填，记入审计）</label>
            <textarea
              id="reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="限制：说明违规事实与依据；恢复：说明申诉复核结论与证据"
            />
          </div>
          <div className="field">
            <label htmlFor="confirmPassword">二次授权密码（平台账号密码）</label>
            <input
              id="confirmPassword"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="再次输入平台账号密码"
            />
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button
              className="btn btn-danger"
              disabled={busy || m.status === 'suspended'}
              onClick={() => void changeStatus('suspended')}
            >
              限制商户
            </button>
            <button
              className="btn"
              disabled={busy || m.status === 'active'}
              onClick={() => void changeStatus('active')}
            >
              恢复商户（申诉复核）
            </button>
          </div>
        </div>
      )}

      {hasPlatformPermission(me, 'platform:audit:read') && (
        <section className="card" style={{ marginTop: 18 }}>
          <div className="card-head">
            <h2>状态与申诉操作审计</h2>
            <span className="subtle">只读 · 来自 /platform/audit</span>
          </div>
          <p className="muted">
            仅展示目标为该商户（tenant）的审计记录；服务端按平台权限返回，前端过滤不扩大可见范围。
            {auditRequestId && (
              <>
                {' '}
                查询 Request ID：<code>{auditRequestId}</code>
              </>
            )}
          </p>
          {auditError && <div className="alert alert-error">{auditError}</div>}
          {auditRows.length === 0 && !auditError ? (
            <p className="muted" style={{ padding: 16 }}>
              暂无该商户的状态/申诉操作记录。
            </p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>时间</th>
                    <th>操作者</th>
                    <th>角色</th>
                    <th>操作</th>
                    <th>理由</th>
                    <th>结果</th>
                  </tr>
                </thead>
                <tbody>
                  {auditRows.map((a) => (
                    <tr key={a.id}>
                      <td>{fmtDate(a.created_at)}</td>
                      <td>
                        <code>{a.actor_user_id}</code>
                      </td>
                      <td>{a.actor_role}</td>
                      <td>{a.action_type}</td>
                      <td>{a.reason || '—'}</td>
                      <td>
                        <code>{a.result}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <div className="platform-two-col">
        <section className="card">
          <div className="card-head">
            <h2>关联用户</h2>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>邮箱</th>
                  <th>角色</th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.user_id}>
                    <td>{u.email}</td>
                    <td>{u.role}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>店铺</h2>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>名称</th>
                  <th>Slug</th>
                  <th>公开</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {data.stores.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>
                      <code>{s.slug}</code>
                    </td>
                    <td>{s.is_public ? '是' : '否'}</td>
                    <td>{s.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>商品</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>名称</th>
                <th>状态</th>
                <th>金额</th>
              </tr>
            </thead>
            <tbody>
              {data.products.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>
                    <span
                      className={`badge ${p.status === 'active' ? 'badge-mint' : 'badge-amber'}`}
                    >
                      {p.status}
                    </span>
                  </td>
                  <td>{formatMoney(p.amount_minor, p.pricing_currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>订单</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>订单号</th>
                <th>买家</th>
                <th>金额</th>
                <th>支付状态</th>
                <th>创建时间</th>
              </tr>
            </thead>
            <tbody>
              {data.orders.map((o) => (
                <tr key={o.order_no}>
                  <td>
                    <code>{o.order_no}</code>
                  </td>
                  <td>{o.buyer_email}</td>
                  <td>{formatMoney(o.amount_minor, o.pricing_currency)}</td>
                  <td>
                    <span className="badge">{o.status}</span>{' '}
                    {o.is_mock_payment && <span className="subtle">Mock</span>}
                  </td>
                  <td>{fmtDate(o.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
