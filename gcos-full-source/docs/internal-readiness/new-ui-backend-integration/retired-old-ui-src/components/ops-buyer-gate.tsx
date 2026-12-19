'use client';

import { useEffect, useState } from 'react';
import { AsyncError, AsyncLoading } from './async-state';
import { buyerOpsApi } from '../lib/ops-api';

const SESSION_KEY = 'gcos_ops_buyer_session';

/**
 * Buyer identity gate for internal-ops pages. It establishes a buyer session
 * through the real API and exposes only the CSRF token to child pages; the
 * token is a request header, never a business field.
 */
export function OpsBuyerGate({ children }: { children: (csrfToken: string) => React.ReactNode }) {
  const [csrfToken, setCsrfToken] = useState('');
  const [email, setEmail] = useState('');
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const saved = sessionStorage.getItem(SESSION_KEY);
    if (saved) setCsrfToken(saved);
    setChecking(false);
  }, []);

  async function start(): Promise<void> {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('请输入有效的买家邮箱以建立会话');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const session = await buyerOpsApi.ensureSession(email.trim());
      sessionStorage.setItem(SESSION_KEY, session.csrfToken);
      setCsrfToken(session.csrfToken);
    } catch (e) {
      setError(e instanceof Error ? e.message : '买家会话建立失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  if (checking) return <AsyncLoading label="正在检查买家会话…" />;

  if (!csrfToken) {
    return (
      <div className="card" style={{ maxWidth: 520 }}>
        <div className="card-head">
          <h2>买家身份验证</h2>
        </div>
        <div className="card-body">
          <p className="ui-subtitle">客服与争议模块需要买家会话。输入邮箱以建立本地模拟会话。</p>
          {error && <AsyncError message={error} />}
          <label className="field">
            邮箱
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="buyer@example.com"
            />
          </label>
          <div style={{ marginTop: 12 }}>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy}
              onClick={() => void start()}
            >
              {busy ? '建立中…' : '建立买家会话'}
            </button>
          </div>
          <p className="subtle" style={{ marginTop: 8 }}>
            INTERNAL_SIMULATION / LOCAL_ONLY · 无真实资金与外发通知
          </p>
        </div>
      </div>
    );
  }

  return <>{children(csrfToken)}</>;
}
