'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { login, isOk } from '../../lib/auth-api';
import { IconLogo, IconAlert } from '../../components/icons';

function AuthBrand() {
  return (
    <aside className="gcos-auth-brand">
      <div className="gcos-auth-brand-top">
        <IconLogo size={36} />
        <span>GCOS</span>
      </div>
      <div className="gcos-auth-brand-main">
        <h1>
          建站 · 收款 · 交付
          <br />
          合规结算，一套打通
        </h1>
        <p>
          面向全球数字创作者的商业作业系统。商户搭建自己的品牌店铺，买家直接进入店铺下单；资金流转由持牌机构负责，平台全程不碰本金。
        </p>
        <div className="gcos-auth-metrics">
          <div>
            <strong>46+</strong>
            <span>业务模块</span>
          </div>
          <div>
            <strong>T+7</strong>
            <span>结算周期示意</span>
          </div>
          <div>
            <strong>5</strong>
            <span>语言市场</span>
          </div>
        </div>
      </div>
      <div className="gcos-auth-brand-foot">© 2026 GCOS · 全球创作者商业作业系统</div>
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
      const res = await login({ email, password });
      if (isOk(res)) {
        router.push(params.get('next') || '/dashboard');
        router.refresh();
      } else {
        setError(res.error.message || '登录失败');
      }
    } catch {
      setError('无法连接服务，请稍后再试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page gcos-auth">
      <AuthBrand />
      <section className="gcos-auth-panel">
        <div className="gcos-auth-card">
          <h1>欢迎回来</h1>
          <p>登录你的商户工作台，继续经营与交付。</p>

          <form className="form" onSubmit={submit}>
            <div className="field">
              <label htmlFor="email">邮箱</label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
            </div>
            <div className="field">
              <label htmlFor="password">密码</label>
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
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
              {busy ? '登录中…' : '登录商户后台'}
            </button>
          </form>
          <p className="auth-alt">
            还没有账号？<Link href="/register">注册商户</Link> ·{' '}
            <Link href="/platform/login">平台后台入口</Link>
          </p>
        </div>
      </section>
    </div>
  );
}

export default function LoginPage() {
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
