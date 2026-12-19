'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { register, isOk } from '../../lib/auth-api';
import { IconLogo, IconAlert } from '../../components/icons';
import { ThemeToggle } from '../../components/theme-toggle';

export default function RegisterPage() {
  const router = useRouter();
  const [merchantName, setMerchantName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('密码至少需要 8 个字符');
      return;
    }
    setBusy(true);
    try {
      const res = await register({ email, password, merchantName });
      if (isOk(res)) {
        router.push('/dashboard');
        router.refresh();
      } else {
        setError(res.error.message || '注册失败');
      }
    } catch {
      setError('无法连接服务，请稍后再试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div style={{ position: 'fixed', top: 20, right: 20 }}>
        <ThemeToggle />
      </div>
      <div className="auth-logo">
        <span className="mark">
          <IconLogo size={20} />
        </span>
        GCOS
      </div>
      <div className="auth-card">
        <h1>建立商户工作区</h1>
        <p className="auth-sub">注册后会自动建立你的商户租户与所有者身份</p>
        <form className="form" onSubmit={submit} style={{ maxWidth: 'none' }}>
          <div className="field">
            <label htmlFor="merchantName">商户名称</label>
            <input
              id="merchantName"
              type="text"
              required
              maxLength={120}
              value={merchantName}
              onChange={(e) => setMerchantName(e.target.value)}
              placeholder="例如：星野数字工作室"
            />
          </div>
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
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
            />
            <span className="field-hint">至少 8 个字符</span>
          </div>
          {error && (
            <p className="alert alert-error" role="alert">
              <IconAlert size={16} />
              {error}
            </p>
          )}
          <button className="btn" type="submit" disabled={busy}>
            {busy ? <span className="spinner" /> : null}
            {busy ? '建立中…' : '建立商户工作区'}
          </button>
        </form>
        <p className="auth-alt">
          已有账号？<Link href="/login">登录</Link>
        </p>
      </div>
    </div>
  );
}
