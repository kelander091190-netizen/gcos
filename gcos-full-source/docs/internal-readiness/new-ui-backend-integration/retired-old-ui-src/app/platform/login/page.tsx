'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { platformLogin } from '../../../lib/platform-api';
import { IconLogo, IconAlert } from '../../../components/icons';

function AuthBrand() {
  return (
    <aside className="gcos-auth-brand">
      <div className="gcos-auth-brand-top">
        <IconLogo size={36} />
        <span>GCOS</span>
      </div>
      <div className="gcos-auth-brand-main">
        <h1>
          平台管理后台
          <br />
          审核 · 风控 · 结算 · 治理
        </h1>
        <p>
          独立的平台运营工作空间，与商户租户数据严格分离。商户身份不会自动获得平台权限，所有跨租户操作通过受控接口执行。
        </p>
        <div className="gcos-auth-metrics">
          <div>
            <strong>10</strong>
            <span>运营工作域</span>
          </div>
          <div>
            <strong>RBAC</strong>
            <span>角色权限</span>
          </div>
          <div>
            <strong>AUDIT</strong>
            <span>操作留痕</span>
          </div>
        </div>
      </div>
      <div className="gcos-auth-brand-foot">GCOS Platform Console · Internal use only</div>
    </aside>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const r = await platformLogin(email.trim(), password);
      if (!r.ok) {
        setError(r.error.message);
        return;
      }
      const next = params.get('next');
      router.replace(next && next.startsWith('/platform') ? next : '/platform');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page gcos-auth">
      <AuthBrand />
      <section className="gcos-auth-panel">
        <div className="gcos-auth-card">
          <h1>平台管理员登录</h1>
          <p>此入口仅供 GCOS 平台运营人员使用，与商户后台完全分离。</p>

          <form className="form" onSubmit={submit}>
            <div className="field">
              <label htmlFor="p-email">管理员邮箱</label>
              <input
                id="p-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="p-pass">密码</label>
              <input
                id="p-pass"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {error && (
              <p className="alert alert-error" role="alert">
                <IconAlert size={16} />
                {error}
              </p>
            )}
            <button className="btn" type="submit" disabled={busy}>
              {busy ? <span className="spinner" /> : null}
              {busy ? '登录中…' : '登录平台后台'}
            </button>
          </form>
          <p className="auth-alt">
            <Link href="/login">返回商户登录</Link> · <Link href="/help">帮助中心</Link>
          </p>
        </div>
      </section>
    </div>
  );
}

export default function PlatformLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="auth-page gcos-auth">
          <AuthBrand />
          <section className="gcos-auth-panel">
            <p className="loading">
              <span className="spinner" /> 加载中…
            </p>
          </section>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
