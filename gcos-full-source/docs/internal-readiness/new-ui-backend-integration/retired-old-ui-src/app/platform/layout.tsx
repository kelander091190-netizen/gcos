'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { PlatformShell } from '../../components/platform-shell';
import { AsyncError } from '../../components/async-state';
import {
  platformMe,
  platformLogout,
  hasPlatformPermission,
  type PlatformIdentity,
} from '../../lib/platform-api';

const ROUTE_PERMISSIONS: ReadonlyArray<{ prefix: string; permission: string }> = [
  { prefix: '/platform/dashboard', permission: 'platform:dashboard:read' },
  { prefix: '/platform/merchants', permission: 'platform:merchant:read' },
  { prefix: '/platform/stores', permission: 'platform:store:read' },
  { prefix: '/platform/products', permission: 'platform:product:read' },
  { prefix: '/platform/orders', permission: 'platform:order:read' },
  { prefix: '/platform/refunds', permission: 'platform:refund:read' },
  { prefix: '/platform/ledger', permission: 'platform:ledger:read' },
  { prefix: '/platform/risk', permission: 'platform:risk:read' },
  { prefix: '/platform/audit', permission: 'platform:audit:read' },
  { prefix: '/platform/identity/cases', permission: 'platform:merchant:read' },
  { prefix: '/platform/disputes', permission: 'platform:order:read' },
  { prefix: '/platform/tickets', permission: 'platform:order:read' },
  { prefix: '/platform/notifications', permission: 'platform:dashboard:read' },
  { prefix: '/platform/reconciliation', permission: 'platform:ledger:read' },
  { prefix: '/platform/users', permission: 'platform:role:manage' },
  { prefix: '/platform/roles', permission: 'platform:role:manage' },
  { prefix: '/platform/settings', permission: 'platform:role:manage' },
];

export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [identity, setIdentity] = useState<PlatformIdentity | null>(null);
  const [checking, setChecking] = useState(true);
  const [checkError, setCheckError] = useState<string | null>(null);
  const isLogin = pathname === '/platform/login';

  useEffect(() => {
    if (isLogin) {
      setChecking(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        const r = await platformMe();
        if (!active) return;
        if (!r.ok) {
          router.replace('/platform/login?next=' + encodeURIComponent(pathname));
          return;
        }
        setIdentity(r.data);
        setCheckError(null);
      } catch (e) {
        if (active) setCheckError(e instanceof Error ? e.message : '身份校验服务不可用');
      } finally {
        if (active) setChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isLogin, pathname, router]);

  async function doLogout() {
    await platformLogout();
    setIdentity(null);
    router.replace('/platform/login');
    router.refresh();
  }

  if (isLogin) return <>{children}</>;

  if (checking || (!identity && !checkError)) {
    return (
      <div className="buyer-shell">
        <main className="page-content" style={{ maxWidth: 400, margin: '80px auto' }}>
          <p className="loading">
            <span className="spinner" /> 正在校验平台身份…
          </p>
        </main>
      </div>
    );
  }

  if (!identity && checkError) {
    return (
      <div className="buyer-shell">
        <main className="page-content" style={{ maxWidth: 520, margin: '80px auto' }}>
          <AsyncError
            message={`平台身份校验失败：${checkError}`}
            onRetry={() => window.location.reload()}
          />
        </main>
      </div>
    );
  }

  if (!identity) return null;

  const required = ROUTE_PERMISSIONS.find((entry) => pathname.startsWith(entry.prefix))?.permission;
  const denied = required ? !hasPlatformPermission(identity, required) : false;

  if (denied) {
    return (
      <PlatformShell identity={identity} onLogout={doLogout}>
        <div className="card" style={{ maxWidth: 640, margin: '48px auto' }}>
          <div className="card-head">
            <h2>无权限访问</h2>
          </div>
          <div className="card-body">
            <p className="alert alert-error">当前平台角色缺少访问该模块所需的权限：{required}。</p>
            <p className="muted">
              服务端已执行真实权限拒绝；此提示用于避免进入页面后才发现无权限。
            </p>
            <a className="btn" href="/platform">
              返回平台仪表板
            </a>
          </div>
        </div>
      </PlatformShell>
    );
  }

  return (
    <PlatformShell identity={identity} onLogout={doLogout}>
      {children}
    </PlatformShell>
  );
}
