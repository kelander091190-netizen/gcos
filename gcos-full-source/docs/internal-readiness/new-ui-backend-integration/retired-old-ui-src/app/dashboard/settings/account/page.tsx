'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { me, logout, isOk, type Identity } from '../../../../lib/auth-api';
import { MerchantShell } from '../../../../components/merchant-shell';
import { Badge, Card } from '../../../../components/merchant-ui';
import { IconAlert, IconLock, IconUsers } from '../../../../components/icons';

/**
 * Read-only account information (MVP-04.2A-B4).
 * Data comes exclusively from /auth/me. No email/password/MFA/session/role
 * management is presented — those capabilities are not implemented and are
 * explicitly out of scope for this batch.
 */
export default function AccountInfoPage() {
  const router = useRouter();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/settings/account');
        return;
      }
      setIdentity(who.data);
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
      <MerchantShell email="" onLogout={signOut}>
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      </MerchantShell>
    );
  }

  return (
    <MerchantShell email={identity?.email ?? ''} role={identity?.role} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">账户信息</h1>
          <p className="ui-subtitle">
            <IconUsers size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />{' '}
            当前登录身份与所属商户（只读）
          </p>
        </div>
        <div className="ui-head-actions">
          <Badge tone="gray">
            <IconLock size={12} /> 只读
          </Badge>
        </div>
      </div>

      <div className="ui-notice amber" style={{ marginBottom: 20 }}>
        <IconLock size={16} />
        <span>
          本页信息仅供查看。修改登录邮箱、密码、双重验证、活跃会话、团队成员及角色权限属于独立安全能力，当前版本均未开放，请勿依赖第三方工具自行更改。
        </span>
      </div>

      <Card title="登录账户">
        <div className="ui-info-grid">
          <div>
            <div className="subtle" style={{ fontSize: 12 }}>
              登录邮箱（app_user.email）
            </div>
            <div style={{ fontWeight: 600 }}>{identity?.email || '—'}</div>
          </div>
          <div>
            <div className="subtle" style={{ fontSize: 12 }}>
              账户身份 / 角色
            </div>
            <div>
              <Badge tone="brand">{identity?.role || '—'}</Badge>
            </div>
          </div>
          <div>
            <div className="subtle" style={{ fontSize: 12 }}>
              账户 ID
            </div>
            <div>
              <code>{identity?.user_id || '—'}</code>
            </div>
          </div>
        </div>
      </Card>

      <Card title="所属商户与租户">
        <div className="ui-info-grid">
          <div>
            <div className="subtle" style={{ fontSize: 12 }}>
              租户内部名称（tenant.name）
            </div>
            <div>{identity?.tenant_name || '—'}</div>
          </div>
          <div>
            <div className="subtle" style={{ fontSize: 12 }}>
              商户展示名称（merchant_profile.display_name）
            </div>
            <div>{identity?.merchant_name || '—'}</div>
          </div>
          <div>
            <div className="subtle" style={{ fontSize: 12 }}>
              租户 ID
            </div>
            <div>
              <code>{identity?.tenant_id || '—'}</code>
            </div>
          </div>
        </div>
        <p className="subtle" style={{ marginTop: 16 }}>
          <IconAlert size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
          登录邮箱属于账户身份；商户展示名称与业务联系邮箱属于商户资料（可在「商户资料」中维护）；店铺名称属于店铺设置。三者在数据上相互独立。
        </p>
      </Card>

      <div className="ui-card">
        <div className="ui-card-head">
          <h2>安全设置</h2>
        </div>
        <div className="ui-card-body">
          <div className="ui-notice amber">
            <IconLock size={16} />
            <span>
              修改邮箱、修改密码、找回 /
              重置密码、双重验证（MFA）、活跃会话、远程注销、登录设备管理、账户删除、团队成员与角色权限：以上功能均未开放，页面不提供任何占位交互。
            </span>
          </div>
        </div>
      </div>
    </MerchantShell>
  );
}
