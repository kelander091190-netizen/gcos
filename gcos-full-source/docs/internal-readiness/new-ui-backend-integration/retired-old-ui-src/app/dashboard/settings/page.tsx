'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  me,
  logout,
  isOk,
  getMerchantKybStatus,
  submitMerchantKyb,
  type MerchantKybStatus,
} from '../../../lib/auth-api';
import { MerchantShell } from '../../../components/merchant-shell';
import { Card, Badge } from '../../../components/merchant-ui';
import { IconSettings, IconStore, IconUsers, IconChevronRight } from '../../../components/icons';

type KybForm = {
  legalName: string;
  registrationNumber: string;
  countryCode: string;
  registeredAddress: string;
  contactEmail: string;
  note: string;
};

const EMPTY_FORM: KybForm = {
  legalName: '',
  registrationNumber: '',
  countryCode: '',
  registeredAddress: '',
  contactEmail: '',
  note: '',
};

/** Unified settings entry with Phase 3.1 A KYB self-service submission. */
export default function SettingsIndexPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<string | undefined>();
  const [kyb, setKyb] = useState<MerchantKybStatus | null>(null);
  const [form, setForm] = useState<KybForm>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/settings');
        return;
      }
      setEmail(who.data.email);
      setRole(who.data.role);
      const kybResult = await getMerchantKybStatus();
      if (isOk(kybResult)) setKyb(kybResult.data);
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

  function updateField(key: keyof KybForm, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
    setMessage(null);
  }

  async function submitKyb(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage(null);
    const result = await submitMerchantKyb({
      legalName: form.legalName,
      registrationNumber: form.registrationNumber || null,
      countryCode: form.countryCode,
      registeredAddress: form.registeredAddress,
      contactEmail: form.contactEmail || null,
      note: form.note || null,
      supplement: (kyb?.submission_count ?? 0) > 0,
    });
    setSubmitting(false);
    if (!isOk(result)) {
      setMessage(`提交失败：${result.error.message}`);
      return;
    }
    setKyb(result.data);
    setForm((current) => ({ ...current, note: '' }));
    setMessage('已提交 KYB 资料（当前为非持久化源码实现，重启后不会保留）。');
  }

  if (loading) {
    return (
      <MerchantShell email={email} role={role} onLogout={signOut}>
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      </MerchantShell>
    );
  }

  const entries = [
    {
      href: '/dashboard/settings/profile',
      icon: <IconSettings size={18} />,
      title: '商户资料',
      desc: '编辑商户展示名称与业务联系邮箱',
    },
    {
      href: '/dashboard/store',
      icon: <IconStore size={18} />,
      title: '店铺设置',
      desc: '店铺名称、简介、公开状态（现有功能）',
    },
    {
      href: '/dashboard/settings/account',
      icon: <IconUsers size={18} />,
      title: '账户信息',
      desc: '查看当前登录账户与所属商户（只读）',
    },
  ];

  const terminal = kyb?.display_state === 'APPROVED' || kyb?.display_state === 'REJECTED';

  return (
    <MerchantShell email={email} role={role} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">基础设置</h1>
          <p className="ui-subtitle">统一管理商户资料、KYB 提交、店铺与账户信息</p>
        </div>
        <div className="ui-head-actions">
          <Badge tone="brand">
            {kyb?.display_state === 'NOT_SUBMITTED' ? '待提交 KYB' : `KYB ${kyb?.display_state}`}
          </Badge>
        </div>
      </div>

      <div className="alert alert-amber" style={{ marginBottom: 20 }}>
        当前 KYB 状态：{kyb?.display_state ?? '未知'}；提交次数：{kyb?.submission_count ?? 0}。
        审核状态不改变店铺可用性；最终审核只由平台方作出。
      </div>

      <Card>
        <h2 style={{ marginTop: 0 }}>KYB 企业主体资料</h2>
        <p className="subtle" style={{ fontSize: 12, marginTop: 0 }}>
          本入口仅提交企业主体业务资料，不接收身份证件号码、出生日期或证件文件。 当前为 A-D
          源码实现，数据保存在进程内存中，不构成正式持久化或合规闭环。
        </p>
        <form onSubmit={submitKyb} className="form-grid">
          <label>
            法定企业名称
            <input
              required
              minLength={2}
              maxLength={160}
              value={form.legalName}
              onChange={(e) => updateField('legalName', e.target.value)}
              placeholder="请输入营业执照上的企业名称"
            />
          </label>
          <label>
            注册号 / 统一社会信用代码（可选）
            <input
              maxLength={64}
              value={form.registrationNumber}
              onChange={(e) => updateField('registrationNumber', e.target.value)}
              placeholder="业务主体标识，不是身份证件号"
            />
          </label>
          <label>
            注册国家 / 地区代码
            <input
              required
              maxLength={2}
              pattern="[A-Z]{2}"
              value={form.countryCode}
              onChange={(e) => updateField('countryCode', e.target.value.toUpperCase())}
              placeholder="CN"
            />
          </label>
          <label>
            业务联系邮箱（可选）
            <input
              type="email"
              maxLength={254}
              value={form.contactEmail}
              onChange={(e) => updateField('contactEmail', e.target.value)}
              placeholder="business@example.com"
            />
          </label>
          <label style={{ gridColumn: '1 / -1' }}>
            注册地址
            <input
              required
              minLength={2}
              maxLength={300}
              value={form.registeredAddress}
              onChange={(e) => updateField('registeredAddress', e.target.value)}
              placeholder="请输入注册地址"
            />
          </label>
          <label style={{ gridColumn: '1 / -1' }}>
            补充说明 / 补充材料说明（可选）
            <textarea
              maxLength={500}
              rows={3}
              value={form.note}
              onChange={(e) => updateField('note', e.target.value)}
              placeholder="如为补充或重新提交，请说明本次变更"
            />
          </label>
          <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="btn btn-primary" type="submit" disabled={submitting || terminal}>
              {submitting
                ? '提交中…'
                : terminal
                  ? '终态不可重开'
                  : kyb?.submission_count
                    ? '补充 / 重新提交'
                    : '提交 KYB'}
            </button>
            {kyb?.last_submitted_at ? (
              <span className="subtle" style={{ fontSize: 12 }}>
                最近提交：{new Date(kyb.last_submitted_at).toLocaleString()}
              </span>
            ) : null}
          </div>
          {message ? <p className="subtle">{message}</p> : null}
        </form>
      </Card>

      <div style={{ height: 20 }} />

      <Card>
        <div className="ui-quick-grid">
          {entries.map((e) => (
            <Link key={e.href} href={e.href} className="ui-quick">
              <span
                className="ui-stat-icon tone-brand"
                style={{
                  width: 40,
                  height: 40,
                  background: 'var(--brand-50)',
                  color: 'var(--brand)',
                }}
              >
                {e.icon}
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span className="ui-quick-label">{e.title}</span>
                <span className="subtle" style={{ fontSize: 12 }}>
                  {e.desc}
                </span>
              </span>
              <IconChevronRight size={15} className="ui-quick-arrow" />
            </Link>
          ))}
        </div>
      </Card>

      <p className="subtle">
        其它设置（团队成员、角色权限、账户安全、经营偏好等）尚未开放，未提供入口。
      </p>
    </MerchantShell>
  );
}
