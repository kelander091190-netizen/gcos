'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { me, logout, isOk, type Identity } from '../../../../lib/auth-api';
import {
  identityApi,
  identityResult,
  INTERNAL_SIMULATION_NOTICE,
  type MerchantKybStatus,
  type MerchantKybHistoryEntry,
  type MerchantEntityBindingView,
  type IdentityRelationshipView,
  type IdentityCaseView,
  type IdentityAccessAuditView,
} from '../../../../lib/identity-api';
import { MerchantShell } from '../../../../components/merchant-shell';
import { Card, StatusBadge } from '../../../../components/merchant-ui';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../../components/async-state';

type KybForm = {
  legalName: string;
  registrationNumber: string;
  countryCode: string;
  registeredAddress: string;
  contactEmail: string;
  note: string;
};

const EMPTY_KYB: KybForm = {
  legalName: '',
  registrationNumber: '',
  countryCode: 'CN',
  registeredAddress: '',
  contactEmail: '',
  note: '',
};

const ROLE_LABELS: Record<IdentityRelationshipView['role'], string> = {
  UBO: 'UBO 受益所有人',
  DIRECTOR: '董事',
  LEGAL_REPRESENTATIVE: '法定代表人',
  AUTHORIZED_REPRESENTATIVE: '授权代表',
  CONTROL_PERSON: '控制人',
  OTHER: '其他',
};

export default function MerchantIdentityPage() {
  const router = useRouter();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [kyb, setKyb] = useState<MerchantKybStatus | null>(null);
  const [history, setHistory] = useState<MerchantKybHistoryEntry[]>([]);
  const [binding, setBinding] = useState<MerchantEntityBindingView | null>(null);
  const [relationships, setRelationships] = useState<IdentityRelationshipView[]>([]);
  const [cases, setCases] = useState<IdentityCaseView[]>([]);
  const [audit, setAudit] = useState<IdentityAccessAuditView[]>([]);
  const [form, setForm] = useState<KybForm>(EMPTY_KYB);
  const [personName, setPersonName] = useState('');
  const [personId, setPersonId] = useState('');
  const [relationshipRole, setRelationshipRole] = useState<IdentityRelationshipView['role']>('UBO');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [statusResult, historyResult, bindingResult, relResult, casesResult, auditResult] =
      await Promise.all([
        identityResult.merchant.kybStatus(),
        identityResult.merchant.kybHistory(),
        identityResult.merchant.binding(),
        identityResult.merchant.relationships(),
        identityResult.merchant.cases(),
        identityResult.merchant.accessAudit(),
      ]);
    const failed = [
      statusResult,
      historyResult,
      bindingResult,
      relResult,
      casesResult,
      auditResult,
    ].find((r) => !r.ok);
    if (failed && !failed.ok) {
      setError(failed.error.message);
      setLoading(false);
      return;
    }
    if (
      statusResult.ok &&
      historyResult.ok &&
      bindingResult.ok &&
      relResult.ok &&
      casesResult.ok &&
      auditResult.ok
    ) {
      setKyb(statusResult.data);
      setHistory(historyResult.data);
      setBinding(bindingResult.data);
      setRelationships(relResult.data);
      setCases(casesResult.data);
      setAudit(auditResult.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/settings/identity');
        return;
      }
      setIdentity(who.data);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    void load();
  }, [load, reload]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage(success);
      setReload((n) => n + 1);
    } catch (e) {
      setMessage(`操作失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const terminal = kyb?.display_state === 'APPROVED' || kyb?.display_state === 'REJECTED';
  const kybPayload = {
    legalName: form.legalName,
    registrationNumber: form.registrationNumber || null,
    countryCode: form.countryCode,
    registeredAddress: form.registeredAddress,
    contactEmail: form.contactEmail || null,
  };

  return (
    <MerchantShell email={identity?.email ?? ''} role={identity?.role} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">身份合规与资料管理</h1>
          <p className="ui-subtitle">KYB 主体资料、关系人、审核历史与访问审计</p>
        </div>
        <div className="ui-head-actions">
          <StatusBadge s={kyb?.display_state ?? 'NOT_SUBMITTED'} human />
        </div>
      </div>

      <div className="alert alert-amber">{INTERNAL_SIMULATION_NOTICE}</div>
      {message ? <div className="alert alert-info">{message}</div> : null}

      {loading ? <AsyncLoading /> : null}
      {!loading && error ? (
        <AsyncError message={error} onRetry={() => setReload((n) => n + 1)} />
      ) : null}

      {!loading && !error ? (
        <>
          <div className="ui-stat-grid" style={{ marginBottom: 20 }}>
            <Card title="审核模式">
              <p>verification_mode：{kyb?.verification_mode ?? 'INTERNAL_SIMULATION'}</p>
              <p>provider_verification：{kyb?.provider_verification ?? 'NOT_PERFORMED'}</p>
              <p>
                review_authority_label：
                {kyb?.review_authority_label ?? 'PLATFORM_INTERNAL_SIMULATION'}
              </p>
              <p className="subtle">
                storage_mode：{kyb?.storage_mode ?? 'NON_PERSISTENT_MOCK'}（语义不变）
              </p>
            </Card>
            <Card title="主体绑定">
              {binding ? (
                <>
                  <p>binding_id：{binding.binding_id}</p>
                  <p>entity_id：{binding.entity_id}</p>
                  <p>status：{binding.status}</p>
                </>
              ) : (
                <AsyncEmpty
                  message="尚无主体绑定记录"
                  hint="提交 KYB 后生成内部模拟绑定（不激活商户）"
                />
              )}
            </Card>
          </div>

          <Card title="KYB 主体资料提交 / 补充 / 重新提交">
            <p className="subtle">
              最近提交：
              {kyb?.last_submitted_at ? new Date(kyb.last_submitted_at).toLocaleString() : '无'}；
              提交次数：{kyb?.submission_count ?? 0}； 最近拒绝原因：
              {kyb?.last_rejection_reason ?? '无'}。
            </p>
            <div className="form-grid">
              <label>
                法定企业名称
                <input
                  value={form.legalName}
                  maxLength={160}
                  onChange={(e) => setForm({ ...form, legalName: e.target.value })}
                />
              </label>
              <label>
                注册号（业务标识）
                <input
                  value={form.registrationNumber}
                  maxLength={64}
                  onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })}
                />
              </label>
              <label>
                国家代码
                <input
                  value={form.countryCode}
                  maxLength={2}
                  onChange={(e) => setForm({ ...form, countryCode: e.target.value.toUpperCase() })}
                />
              </label>
              <label>
                业务联系邮箱
                <input
                  value={form.contactEmail}
                  maxLength={254}
                  onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>
                注册地址
                <input
                  value={form.registeredAddress}
                  maxLength={300}
                  onChange={(e) => setForm({ ...form, registeredAddress: e.target.value })}
                />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>
                补充说明 / 拒绝原因回应
                <textarea
                  value={form.note}
                  maxLength={500}
                  rows={3}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                />
              </label>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <button
                className="btn btn-primary"
                disabled={busy || terminal}
                onClick={() =>
                  void run(
                    () =>
                      identityApi.merchant.submitKyb({ ...kybPayload, note: form.note || null }),
                    '已提交 KYB（内部模拟）',
                  )
                }
              >
                首次提交
              </button>
              <button
                className="btn"
                disabled={busy || terminal || !form.note.trim()}
                onClick={() =>
                  void run(
                    () => identityApi.merchant.supplementKyb({ ...kybPayload, note: form.note }),
                    '已补充 KYB 资料（内部模拟）',
                  )
                }
              >
                补充资料
              </button>
              <button
                className="btn"
                disabled={busy || terminal || !form.note.trim()}
                onClick={() =>
                  void run(
                    () => identityApi.merchant.resubmitKyb({ ...kybPayload, note: form.note }),
                    '已重新提交 KYB（内部模拟）',
                  )
                }
              >
                重新提交
              </button>
            </div>
            {terminal ? <p className="subtle">终态审核不可由商户重开。</p> : null}
            <p className="subtle" style={{ fontSize: 12 }}>
              身份资料仅记录元数据与 SHA-256；证件字节下载 / 导出在源码层标记
              NOT_SUPPORTED_IN_SOURCE_IMPL。
            </p>
          </Card>

          <div style={{ height: 20 }} />

          <Card title="审核历史（append-only）">
            {history.length === 0 ? (
              <AsyncEmpty message="暂无审核历史" />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>动作</th>
                    <th>从状态</th>
                    <th>到状态</th>
                    <th>原因</th>
                    <th>操作者</th>
                    <th>时间</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.action}</td>
                      <td>{entry.from_state ?? '—'}</td>
                      <td>{entry.to_state ?? '—'}</td>
                      <td>{entry.reason_code ?? '—'}</td>
                      <td>{entry.actor_ref}</td>
                      <td>{new Date(entry.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <div style={{ height: 20 }} />

          <Card title="关系人（UBO / 董事 / 法代 / 授权代表）">
            {relationships.length === 0 ? (
              <AsyncEmpty message="暂无关系人记录" hint="新增自然人后将其关联到主体" />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>角色</th>
                    <th>person_id</th>
                    <th>范围</th>
                    <th>有效期</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {relationships.map((r) => (
                    <tr key={r.id}>
                      <td>{ROLE_LABELS[r.role] ?? r.role}</td>
                      <td>{r.person_id}</td>
                      <td>{r.scope ?? '—'}</td>
                      <td>
                        {r.valid_from ?? '—'} ~ {r.valid_to ?? '—'}
                      </td>
                      <td>{r.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="form-grid" style={{ marginTop: 16 }}>
              <label>
                新增自然人姓名
                <input
                  value={personName}
                  maxLength={120}
                  onChange={(e) => setPersonName(e.target.value)}
                />
              </label>
              <button
                className="btn"
                disabled={busy || !personName.trim()}
                onClick={() =>
                  void run(async () => {
                    const created = await identityApi.merchant.createPerson({
                      displayName: personName,
                    });
                    setPersonId(created.id);
                  }, `已创建自然人：请将返回的 person_id 用于关联`)
                }
              >
                创建自然人
              </button>
              <label>
                person_id（关联对象）
                <input
                  value={personId}
                  maxLength={26}
                  onChange={(e) => setPersonId(e.target.value)}
                />
              </label>
              <label>
                角色
                <select
                  value={relationshipRole}
                  onChange={(e) =>
                    setRelationshipRole(e.target.value as IdentityRelationshipView['role'])
                  }
                >
                  {Object.entries(ROLE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="btn"
                disabled={busy || !binding || !personId.trim()}
                onClick={() =>
                  void run(
                    () =>
                      identityApi.merchant.createRelationship({
                        entityId: binding!.entity_id,
                        personId,
                        role: relationshipRole,
                      }),
                    '关系人已关联（内部模拟）',
                  )
                }
              >
                关联到主体
              </button>
            </div>
          </Card>

          <div style={{ height: 20 }} />

          <Card title="KYC 个案（与 KYB 状态独立）">
            {cases.length === 0 ? (
              <AsyncEmpty message="暂无 KYC 个案" />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>case_id</th>
                    <th>类型</th>
                    <th>状态</th>
                    <th>主体</th>
                    <th>审核模式</th>
                  </tr>
                </thead>
                <tbody>
                  {cases.map((c) => (
                    <tr key={c.id}>
                      <td>{c.id}</td>
                      <td>{c.type}</td>
                      <td>{c.state}</td>
                      <td>{c.subject_id}</td>
                      <td>{c.verification_mode}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button
                className="btn"
                disabled={busy || !personId.trim()}
                onClick={() =>
                  void run(
                    () => identityApi.merchant.openKycCase(personId, '内部模拟 KYC 个案'),
                    '已开启 KYC 个案（内部模拟）',
                  )
                }
              >
                为上述 person_id 开启 KYC
              </button>
            </div>
          </Card>

          <div style={{ height: 20 }} />

          <Card title="身份资料访问审计">
            {audit.length === 0 ? (
              <AsyncEmpty message="暂无访问审计记录" />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>动作</th>
                    <th>对象</th>
                    <th>个案</th>
                    <th>结果</th>
                    <th>时间</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.map((a) => (
                    <tr key={a.id}>
                      <td>{a.action}</td>
                      <td>{a.object_id ?? '—'}</td>
                      <td>{a.case_id ?? '—'}</td>
                      <td>{a.result}</td>
                      <td>{new Date(a.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="subtle" style={{ fontSize: 12 }}>
              DOWNLOAD / EXPORT 在源码层始终返回
              NOT_SUPPORTED_IN_SOURCE_IMPL；无证件字节下载或批量导出。
            </p>
          </Card>
        </>
      ) : null}
    </MerchantShell>
  );
}
