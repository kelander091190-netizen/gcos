'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  me,
  logout,
  isOk,
  getProfile,
  updateProfile,
  type MerchantProfileView,
} from '../../../../lib/auth-api';
import { MerchantShell } from '../../../../components/merchant-shell';
import { Badge, Card } from '../../../../components/merchant-ui';
import { IconAlert, IconCheck, IconSettings } from '../../../../components/icons';
import {
  validateProfileForm,
  hasErrors,
  profileErrorMessage,
  type ProfileFormErrors,
} from '../../../../lib/profile-form';

export default function ProfileSettingsPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<string | undefined>();
  const [profile, setProfile] = useState<MerchantProfileView | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [errors, setErrors] = useState<ProfileFormErrors>({});
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/settings/profile');
        return;
      }
      setEmail(who.data.email);
      setRole(who.data.role);
      const p = await getProfile();
      if (!active) return;
      if (isOk(p)) {
        setProfile(p.data);
        setDisplayName(p.data.display_name);
        setContactEmail(p.data.contact_email ?? '');
      } else {
        setError(p.error?.message || '无法加载商户资料');
      }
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

  function cancel() {
    if (!profile) return;
    setDisplayName(profile.display_name);
    setContactEmail(profile.contact_email ?? '');
    setErrors({});
    setError('');
    setNotice('');
    setEditing(false);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const found = validateProfileForm({ displayName, contactEmail });
    setErrors(found);
    if (hasErrors(found)) return;
    setBusy(true);
    try {
      const res = await updateProfile({
        displayName: displayName.trim(),
        // Empty input clears the business contact email (null), not the login email.
        contactEmail: contactEmail.trim() ? contactEmail.trim() : null,
      });
      if (isOk(res)) {
        setProfile(res.data);
        setDisplayName(res.data.display_name);
        setContactEmail(res.data.contact_email ?? '');
        setEditing(false);
        setNotice('商户资料已保存');
      } else {
        setError(profileErrorMessage(res.error));
      }
    } catch {
      setError('无法连接服务，请稍后再试');
    } finally {
      setBusy(false);
    }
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

  return (
    <MerchantShell email={email} role={role} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">商户资料</h1>
          <p className="ui-subtitle">
            <IconSettings size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />{' '}
            维护对外展示的商户名称与业务联系邮箱
          </p>
        </div>
        <div className="ui-head-actions">
          <Badge tone={editing ? 'amber' : 'mint'} dot>
            {editing ? '编辑中' : '已同步'}
          </Badge>
        </div>
      </div>

      <div
        className="ui-notice"
        style={{
          background: 'var(--brand-50)',
          border: '1px solid var(--border)',
          marginBottom: 20,
        }}
      >
        <IconAlert size={16} />
        <span>
          此处修改的是<strong>商户展示名称</strong>与<strong>业务联系邮箱</strong>
          ，与登录账户邮箱、店铺名称相互独立，不会同步或覆盖其它名称。
          如需修改登录邮箱或密码，本版本尚未开放。
        </span>
      </div>

      {notice && (
        <p className="alert alert-success" role="status">
          <IconCheck size={16} /> {notice}
        </p>
      )}
      {error && (
        <p className="alert alert-error" role="alert">
          <IconAlert size={16} /> {error}
        </p>
      )}

      <Card
        title="基础信息"
        extra={
          !editing ? (
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => {
                setErrors({});
                setError('');
                setNotice('');
                setEditing(true);
              }}
            >
              编辑
            </button>
          ) : undefined
        }
      >
        {!editing ? (
          <div className="ui-info-grid">
            <div>
              <div className="subtle" style={{ fontSize: 12 }}>
                商户展示名称
              </div>
              <div style={{ fontWeight: 600, fontSize: '1.05rem' }}>
                {profile?.display_name || '—'}
              </div>
            </div>
            <div>
              <div className="subtle" style={{ fontSize: 12 }}>
                业务联系邮箱
              </div>
              <div>{profile?.contact_email || <span className="subtle">未设置</span>}</div>
            </div>
            <div>
              <div className="subtle" style={{ fontSize: 12 }}>
                所属租户标识
              </div>
              <div>
                <code>{profile?.tenant_id || '—'}</code>
              </div>
            </div>
            <div>
              <div className="subtle" style={{ fontSize: 12 }}>
                最近更新
              </div>
              <div>
                {profile?.updated_at ? new Date(profile.updated_at).toLocaleString('zh-CN') : '—'}
              </div>
            </div>
          </div>
        ) : (
          <form className="form" onSubmit={save} style={{ maxWidth: 'none' }}>
            <div className="field">
              <label htmlFor="displayName">商户展示名称</label>
              <input
                id="displayName"
                type="text"
                required
                maxLength={120}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="对外展示的商户名称"
              />
              {errors.displayName && (
                <span className="field-hint" style={{ color: 'var(--danger-fg)' }} role="alert">
                  {errors.displayName}
                </span>
              )}
              <span className="field-hint">
                这是商户对外展示名称，不是店铺名称，也不是租户内部名称。
              </span>
            </div>
            <div className="field">
              <label htmlFor="contactEmail">业务联系邮箱</label>
              <input
                id="contactEmail"
                type="email"
                maxLength={254}
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="business@example.com（留空表示不设置）"
              />
              {errors.contactEmail && (
                <span className="field-hint" style={{ color: 'var(--danger-fg)' }} role="alert">
                  {errors.contactEmail}
                </span>
              )}
              <span className="field-hint">
                业务联系邮箱与当前登录账户邮箱不同；修改此处不会改变登录方式。
              </span>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn btn-primary" type="submit" disabled={busy}>
                {busy ? <span className="spinner" /> : null}
                {busy ? '保存中…' : '保存'}
              </button>
              <button className="btn btn-ghost" type="button" onClick={cancel} disabled={busy}>
                取消
              </button>
            </div>
          </form>
        )}
      </Card>
    </MerchantShell>
  );
}
