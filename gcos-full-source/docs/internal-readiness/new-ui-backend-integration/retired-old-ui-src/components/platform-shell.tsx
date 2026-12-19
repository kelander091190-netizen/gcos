'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { apiClient } from '../lib/api-client';
import {
  IconDashboard,
  IconStore,
  IconPackage,
  IconShoppingBag,
  IconUsers,
  IconSettings,
  IconMenu,
  IconLock,
  IconSearch,
  IconBell,
  IconLogo,
} from './icons';
import { ThemeToggle } from './theme-toggle';
import { hasPlatformPermission, type PlatformIdentity } from '../lib/platform-api';

type NavEntry = {
  label: string;
  href?: string;
  icon: React.ReactNode;
  permission?: string;
  locked?: boolean;
};
type NavGroup = { title: string; items: NavEntry[]; permission?: string };

/** Platform navigation — visually and structurally separate from the merchant shell. */
const groups: NavGroup[] = [
  {
    title: '1 平台概览',
    items: [
      {
        label: '运营仪表板',
        href: '/platform',
        icon: <IconDashboard size={17} />,
        permission: 'platform:dashboard:read',
      },
    ],
  },
  {
    title: '2 商户生命周期',
    items: [
      {
        label: '商户管理',
        href: '/platform/merchants',
        icon: <IconUsers size={17} />,
        permission: 'platform:merchant:read',
      },
      {
        label: '店铺管理',
        href: '/platform/stores',
        icon: <IconStore size={17} />,
        permission: 'platform:store:read',
      },
      {
        label: '商品管理',
        href: '/platform/products',
        icon: <IconPackage size={17} />,
        permission: 'platform:product:read',
      },
    ],
  },
  {
    title: '3 交易与订单',
    items: [
      {
        label: '订单查询',
        href: '/platform/orders',
        icon: <IconShoppingBag size={17} />,
        permission: 'platform:order:read',
      },
      {
        label: '退款审核',
        href: '/platform/refunds',
        icon: <IconShoppingBag size={17} />,
        permission: 'platform:refund:read',
      },
      {
        label: '争议处理',
        href: '/platform/disputes',
        icon: <IconShoppingBag size={17} />,
        permission: 'platform:order:read',
      },
    ],
  },
  {
    title: '4 财务与资金观察',
    items: [
      {
        label: '账务 Ledger',
        href: '/platform/ledger',
        icon: <IconSettings size={17} />,
        permission: 'platform:ledger:read',
      },
      {
        label: '财务观察/对账',
        href: '/platform/reconciliation',
        icon: <IconSettings size={17} />,
        permission: 'platform:ledger:read',
      },
    ],
  },
  {
    title: '5 风险与合规',
    items: [
      {
        label: '风险提示',
        href: '/platform/risk',
        icon: <IconLock size={17} />,
        permission: 'platform:risk:read',
      },
      {
        label: '身份复核（内部模拟）',
        href: '/platform/identity/cases',
        icon: <IconLock size={17} />,
        permission: 'platform:merchant:read',
      },
      {
        label: '事故与 SLA',
        href: '/platform/incidents',
        icon: <IconLock size={17} />,
        permission: 'platform:audit:read',
      },
    ],
  },
  {
    title: '6 平台运营',
    items: [
      {
        label: '客服工单',
        href: '/platform/tickets',
        icon: <IconUsers size={17} />,
        permission: 'platform:order:read',
      },
      {
        label: '通知中心',
        href: '/platform/notifications',
        icon: <IconSettings size={17} />,
        permission: 'platform:dashboard:read',
      },
      {
        label: '运营报表',
        href: '/platform/reports',
        icon: <IconDashboard size={17} />,
        permission: 'platform:dashboard:read',
      },
    ],
  },
  {
    title: '8 安全与治理',
    items: [
      {
        label: '用户管理',
        href: '/platform/users',
        icon: <IconUsers size={17} />,
        permission: 'platform:role:manage',
      },
      {
        label: '角色权限',
        href: '/platform/roles',
        icon: <IconLock size={17} />,
        permission: 'platform:role:manage',
      },
      {
        label: '审计日志',
        href: '/platform/audit',
        icon: <IconSettings size={17} />,
        permission: 'platform:audit:read',
      },
    ],
  },
  {
    title: '9 系统与可靠性',
    items: [
      {
        label: '系统状态探针',
        href: '/platform/system',
        icon: <IconDashboard size={17} />,
        permission: 'platform:dashboard:read',
      },
      {
        label: '系统配置',
        href: '/platform/settings',
        icon: <IconSettings size={17} />,
        permission: 'platform:role:manage',
      },
    ],
  },
  {
    title: '10 外部集成',
    items: [
      {
        label: 'Provider 对接（待合同与 Sandbox 确认）',
        icon: <IconLock size={17} />,
        locked: true,
        permission: 'platform:dashboard:read',
      },
    ],
  },
];

export function PlatformShell({
  children,
  identity,
  onLogout,
}: {
  children: React.ReactNode;
  identity: PlatformIdentity | null;
  onLogout: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [navOpen, setNavOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [health, setHealth] = useState<'checking' | 'ok' | 'error'>('checking');
  const [menuOpen, setMenuOpen] = useState(false);
  const initial = (identity?.display_name || identity?.email || 'P').slice(0, 1).toUpperCase();

  useEffect(() => {
    let active = true;
    void (async () => {
      const r = await apiClient.health();
      if (active) setHealth('error' in (r as object) ? 'error' : 'ok');
    })().catch(() => {
      if (active) setHealth('error');
    });
    return () => {
      active = false;
    };
  }, []);

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = search.trim();
    if (!q) return;
    router.push(`/platform/merchants?q=${encodeURIComponent(q)}`);
  }

  return (
    <div className="app-shell platform-shell">
      <div className={`scrim ${navOpen ? 'show' : ''}`} onClick={() => setNavOpen(false)} />
      <aside className={`sidebar ${navOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <span className="mark platform-mark">
            <IconLogo size={18} />
          </span>
          <span>
            <span style={{ display: 'block' }}>GCOS</span>
            <span style={{ display: 'block', fontSize: 10, color: 'var(--fg-3)', fontWeight: 400 }}>
              平台管理后台
            </span>
          </span>
        </div>
        <nav className="sidebar-nav">
          {groups.map((group) => {
            const visible = group.items.filter(
              (i) => !i.permission || hasPlatformPermission(identity, i.permission),
            );
            if (visible.length === 0) return null;
            return (
              <div className="nav-group" key={group.title}>
                <div className="nav-group-title">{group.title}</div>
                {visible.map((item) =>
                  item.href ? (
                    <Link
                      key={item.label}
                      href={item.href}
                      className={`nav-item ${pathname === item.href ? 'active' : ''}`}
                      onClick={() => setNavOpen(false)}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </Link>
                  ) : (
                    <div key={item.label} className="nav-item disabled" aria-disabled="true">
                      {item.icon}
                      <span>{item.label}</span>
                      <IconLock size={13} className="lock" />
                    </div>
                  ),
                )}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-foot subtle">GCOS Platform Console · v0.4.1</div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="btn btn-icon menu-toggle"
              type="button"
              aria-label="打开导航"
              onClick={() => setNavOpen((v) => !v)}
            >
              <IconMenu size={20} />
            </button>
            <span className="topbar-title">平台管理后台</span>
            <span className="badge badge-brand" style={{ marginLeft: 10 }}>
              {identity?.role ?? '—'}
            </span>
          </div>
          <div className="topbar-right">
            <form className="shell-search" role="search" onSubmit={submitSearch}>
              <IconSearch size={15} />
              <input
                aria-label="搜索商户"
                placeholder="输入商户名称 / ID 搜索…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </form>
            <span className={`shell-sync ${health}`} title="来自真实健康检查 /api/v1/health/live">
              <i /> {health === 'ok' ? '服务已连接' : health === 'error' ? '服务不可用' : '检查中…'}
            </span>
            <Link
              className="btn btn-icon shell-bell"
              href="/platform/notifications"
              aria-label="查看通知"
              title="查看通知"
            >
              <IconBell size={18} />
            </Link>
            <div className="who">
              <button
                type="button"
                className="shell-user-btn"
                aria-expanded={menuOpen}
                aria-label="账户菜单"
                onClick={() => setMenuOpen((v) => !v)}
              >
                <span className="avatar platform-avatar">{initial}</span>
                <span>{identity?.display_name || identity?.email || '平台用户'}</span>
              </button>
              {menuOpen ? (
                <div className="shell-user-menu" role="menu">
                  <Link
                    href="/platform/settings"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                  >
                    平台设置
                  </Link>
                  <Link href="/platform/system" role="menuitem" onClick={() => setMenuOpen(false)}>
                    系统状态
                  </Link>
                  <button type="button" role="menuitem" onClick={onLogout}>
                    登出
                  </button>
                </div>
              ) : null}
            </div>
            <ThemeToggle />
          </div>
        </header>
        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
