'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { isOk, logout, me } from '../../../lib/auth-api';
import {
  getSettlementCenter,
  listSettlementApplications,
  isOk as isSettlementOk,
  type SettlementApplicationView,
  type SettlementCenterView,
  type SettlementDomainStatus,
} from '../../../lib/settlement-api';
import { MerchantShell } from '../../../components/merchant-shell';
import { Badge, Card } from '../../../components/merchant-ui';
import { IconAlert, IconWallet } from '../../../components/icons';

function formatAt(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN');
}

function tone(status: string): 'mint' | 'amber' | 'red' | 'gray' {
  if (status === 'VERIFIED' || status === 'FULFILLED' || status === 'ELIGIBLE') return 'mint';
  if (status === 'NOT_SUPPORTED' || status === 'NOT_ELIGIBLE' || status === 'OPEN') return 'red';
  if (status === 'NONE' || status === 'REQUESTED') return 'gray';
  return 'amber';
}

function DomainCard({ title, value }: { title: string; value: SettlementDomainStatus }) {
  return (
    <Card title={title}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <Badge tone={tone(value.status)} dot>
          {value.status}
        </Badge>
        <span className="subtle">{formatAt(value.observed_at)}</span>
      </div>
      <p className="muted" style={{ margin: '12px 0 8px' }}>
        {value.description}
      </p>
      <p className="subtle" style={{ margin: 0, fontSize: 12 }}>
        数据来源：<code>{value.source}</code>
      </p>
    </Card>
  );
}

export default function MerchantSettlementPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [center, setCenter] = useState<SettlementCenterView | null>(null);
  const [applications, setApplications] = useState<SettlementApplicationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/settlement');
        return;
      }
      setEmail(who.data.email);
      const [statusResult, applicationResult] = await Promise.all([
        getSettlementCenter(),
        listSettlementApplications(),
      ]);
      if (!active) return;
      if (!isSettlementOk(statusResult)) {
        setError(statusResult.error.message);
        setLoading(false);
        return;
      }
      if (!isSettlementOk(applicationResult)) {
        setError(applicationResult.error.message);
        setLoading(false);
        return;
      }
      setCenter(statusResult.data);
      setApplications(applicationResult.data);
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

  const factLabel =
    center?.fact_mode === 'UNVERIFIED' ? 'NOT_VERIFIED' : (center?.fact_mode ?? '—');

  return (
    <MerchantShell email={email} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">商户结算中心</h1>
          <p className="ui-subtitle">七域事实状态 · 申请记录 · 时间线（只读）</p>
        </div>
        <Badge tone={factLabel === 'OBSERVATION_ONLY' ? 'blue' : 'amber'} dot>
          FACT_MODE {factLabel}
        </Badge>
      </div>

      {error && (
        <p className="alert alert-error" role="alert">
          <IconAlert size={16} /> {error}
        </p>
      )}

      <div className="alert alert-amber" style={{ marginBottom: 20 }}>
        本页只呈现状态与数据来源，不展示任何资金数额，也没有资金执行入口。 当前事实标记为 MOCK /
        NOT_CONFIGURED / NOT_VERIFIED；申请仅为审核请求，不代表资金已支付或已完成。
      </div>

      {center ? (
        <>
          <div
            className="ui-stat-grid"
            style={{
              gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
              marginBottom: 20,
            }}
          >
            <DomainCard title="Provider 资金事实" value={center.provider_funds_status} />
            <DomainCard title="履约状态" value={center.fulfillment_status} />
            <DomainCard title="争议状态" value={center.dispute_status} />
            <DomainCard title="观察期状态" value={center.observation_status} />
            <DomainCard title="结算资格" value={center.settlement_eligibility} />
            <DomainCard title="结算申请状态" value={center.settlement_request_status} />
            <DomainCard title="资金执行状态" value={center.payout_status} />
          </div>

          <Card title="不可结算原因">
            {center.ineligible_reasons.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                当前无阻断原因；仍需服务端能力闸门通过。
              </p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 20 }}>
                {center.ineligible_reasons.map((reason) => (
                  <li key={reason}>
                    <code>{reason}</code>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled
              title="当前 Provider 能力未确认，申请入口保持关闭"
              style={{ marginTop: 14 }}
            >
              <IconWallet size={15} />
              提交结算申请（当前关闭）
            </button>
          </Card>

          <Card title="数据来源" extra={<span className="subtle">{center.sources.length} 项</span>}>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>域</th>
                    <th>来源</th>
                    <th>说明</th>
                    <th>时间</th>
                  </tr>
                </thead>
                <tbody>
                  {center.sources.map((source) => (
                    <tr key={source.domain}>
                      <td>
                        <code>{source.domain}</code>
                      </td>
                      <td>
                        <code>{source.table}</code>
                      </td>
                      <td>{source.note}</td>
                      <td>{formatAt(source.observed_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card
            title="事实时间线"
            extra={<span className="subtle">{center.timeline.length} 条</span>}
          >
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>时间</th>
                    <th>域</th>
                    <th>事件</th>
                    <th>说明</th>
                  </tr>
                </thead>
                <tbody>
                  {center.timeline.map((entry, index) => (
                    <tr key={`${entry.at}:${entry.domain}:${index}`}>
                      <td>{formatAt(entry.at)}</td>
                      <td>
                        <code>{entry.domain}</code>
                      </td>
                      <td>
                        <code>{entry.event}</code>
                      </td>
                      <td>{entry.detail}</td>
                    </tr>
                  ))}
                  {center.timeline.length === 0 && (
                    <tr>
                      <td colSpan={4} className="muted">
                        暂无事实时间线。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="申请记录" extra={<span className="subtle">{applications.length} 条</span>}>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>申请号</th>
                    <th>订单号</th>
                    <th>状态</th>
                    <th>事实标记</th>
                    <th>提交时间</th>
                  </tr>
                </thead>
                <tbody>
                  {applications.map((application) => (
                    <tr key={application.application_id}>
                      <td>
                        <code>{application.application_id}</code>
                      </td>
                      <td>
                        <code>{application.order_no}</code>
                      </td>
                      <td>
                        <Badge tone={tone(application.status)}>{application.status}</Badge>
                      </td>
                      <td>{application.fact_mode}</td>
                      <td>{formatAt(application.requested_at)}</td>
                    </tr>
                  ))}
                  {applications.length === 0 && (
                    <tr>
                      <td colSpan={5} className="muted">
                        暂无结算申请记录。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : (
        <p className="alert alert-error" role="alert">
          结算状态未能加载。
        </p>
      )}
    </MerchantShell>
  );
}
