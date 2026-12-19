'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BuyerShell } from '../../../components/buyer-shell';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';
import {
  BuyerCartApiError,
  claimBuyerCart,
  ensureBuyerCartSession,
  recoverBuyerCarts,
  type BuyerCartRecoveryView,
} from '../../../lib/buyer-cart-api';

const CSRF_COOKIE = 'gcos_buyer_csrf';

function readCsrfCookie(): string {
  if (typeof document === 'undefined') return '';
  const entry = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${CSRF_COOKIE}=`));
  return entry ? decodeURIComponent(entry.slice(CSRF_COOKIE.length + 1)) : '';
}

function messageOf(error: unknown): string {
  if (error instanceof BuyerCartApiError) {
    return error.requestId ? `${error.message}（request_id: ${error.requestId}）` : error.message;
  }
  return error instanceof Error ? error.message : '恢复购物车失败，请重试';
}

export default function BuyerCartRecoverPage() {
  const router = useRouter();
  const abortRef = useRef<AbortController | null>(null);
  const [view, setView] = useState<BuyerCartRecoveryView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [authGate, setAuthGate] = useState(false);
  const [email, setEmail] = useState('');
  const [csrfToken, setCsrfToken] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const next = await recoverBuyerCarts(signal);
      setView(next);
      setCsrfToken(readCsrfCookie());
      setAuthGate(false);
    } catch (cause) {
      if (cause instanceof BuyerCartApiError && cause.status === 401) {
        setAuthGate(true);
        setError('请先验证买家邮箱，再恢复该邮箱关联的购物车。');
      } else if (!(cause instanceof BuyerCartApiError && cause.code === 'ABORTED')) {
        setError(messageOf(cause));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function verifySession() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('请输入有效的邮箱地址');
      return;
    }
    setBusy('auth');
    setError('');
    try {
      const session = await ensureBuyerCartSession(email, abortRef.current?.signal);
      setCsrfToken(session.csrfToken);
      await load(abortRef.current?.signal);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy('');
    }
  }

  async function claim(cartId: string) {
    if (!csrfToken) {
      setAuthGate(true);
      setError('请先验证买家邮箱后再恢复购物车');
      return;
    }
    setBusy(cartId);
    setError('');
    try {
      const next = await claimBuyerCart(cartId, csrfToken);
      router.push(`/cart/${encodeURIComponent(next.cart.cartId)}`);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy('');
    }
  }

  return (
    <BuyerShell subtitle="恢复购物车">
      <Link href="/" className="back-link">
        ← 返回首页
      </Link>
      <h1>恢复跨设备购物车</h1>
      <p className="muted">
        系统只列出由服务端凭证关联的购物车；不会信任页面传入的 buyerId，也不会自动合并多个购物车。
      </p>
      {error && <AsyncError message={error} />}

      {authGate && (
        <div className="card">
          <div className="card-head">
            <h2>验证买家邮箱</h2>
          </div>
          <div className="field">
            <label>
              邮箱地址
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="buyer@example.com"
              />
            </label>
            <span className="field-hint">仅验证已与该买家会话关联的邮箱。</span>
          </div>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => void verifySession()}
            disabled={busy === 'auth'}
          >
            {busy === 'auth' ? '验证中…' : '验证并查找购物车'}
          </button>
        </div>
      )}

      {loading && !view ? (
        <AsyncLoading label="正在查找可恢复购物车…" />
      ) : !view ? null : view.candidates.length === 0 ? (
        <AsyncEmpty
          message="没有找到可恢复的购物车"
          hint="请确认使用了同一买家邮箱，或从商品页重新加入购物车。"
        />
      ) : (
        <div className="card">
          <div className="card-head">
            <h2>可恢复购物车</h2>
            <span className="badge badge-amber">{view.mode}</span>
          </div>
          <div className="card-body">
            <div className="alert alert-amber">
              恢复策略：{view.conflictStrategy}。请选择其中一个购物车继续；系统不会静默合并。
            </div>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {view.candidates.map((candidate) => (
                <li
                  key={candidate.cartId}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 12,
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 0',
                    borderBottom: '1px solid var(--border, #ddd)',
                  }}
                >
                  <div>
                    <strong>{candidate.storeSlug}</strong>
                    <div className="subtle">
                      <code>{candidate.cartId}</code> · {candidate.status} ·{' '}
                      {new Date(candidate.updatedAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    className="btn btn-primary"
                    type="button"
                    disabled={busy !== ''}
                    onClick={() => void claim(candidate.cartId)}
                  >
                    {busy === candidate.cartId ? '恢复中…' : '恢复此购物车'}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </BuyerShell>
  );
}
