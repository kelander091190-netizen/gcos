'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { apiClient } from '../lib/api-client';
import {
  IconLogo,
  IconDashboard,
  IconStore,
  IconPackage,
  IconArchive,
  IconShoppingBag,
  IconWallet,
  IconSettings,
  IconMenu,
  IconLock,
  IconChevronRight,
  IconUsers,
  IconSearch,
  IconBell,
} from './icons';
import { ThemeToggle } from './theme-toggle';
import {
  canMerchant,
  MerchantPermission as MP,
  type MerchantPermissionValue,
} from '../lib/merchant-permissions';

type NavEntry = {
  label: string;
  href?: string;
  icon?: React.ReactNode;
  locked?: string;
  /** UX-only visibility filter; server MerchantRoleGuard is the real authority. */
  permission?: MerchantPermissionValue;
};
type NavGroup = { id: string; title: string; icon: React.ReactNode; items: NavEntry[] };

/**
 * Merchant navigation — visual grouping mirrors the reference design.
 * Items without an href are intentionally disabled: the production API/page
 * does not exist yet, and we never present unimplemented modules as usable.
 */
/**
 * Merchant information architecture — the eight work domains required by the
 * remediation task. Duplicate entries removed: `/transactions` lives only in
 * finance, `/store` only in store, `/reports` only in analytics. Each entry
 * carries a UX visibility permission; the DB-backed MerchantRoleGuard remains
 * the authoritative authorization layer.
 */
const groups: NavGroup[] = [
  {
    id: 'overview',
    title: '1 经营总览',
    icon: <IconDashboard size={16} />,
    items: [
      {
        label: '经营仪表板',
        href: '/dashboard',
        icon: <IconDashboard size={16} />,
        permission: MP.READ,
      },
    ],
  },
  {
    id: 'store',
    title: '2 店铺与建站',
    icon: <IconStore size={16} />,
    items: [
      {
        label: '店铺设置',
        href: '/dashboard/store',
        icon: <IconStore size={16} />,
        permission: MP.SETTINGS_MANAGE,
      },
      {
        label: '店铺装修',
        href: '/dashboard/website',
        icon: <IconLogo size={16} />,
        permission: MP.PUBLISH,
      },
      { label: '域名管理', locked: '域名管理尚未开放', permission: MP.SETTINGS_MANAGE },
    ],
  },
  {
    id: 'products',
    title: '3 商品与服务',
    icon: <IconPackage size={16} />,
    items: [
      {
        label: '商品列表',
        href: '/dashboard/products',
        icon: <IconPackage size={16} />,
        permission: MP.READ,
      },
      {
        label: '文件与交付物',
        href: '/dashboard/files',
        icon: <IconArchive size={16} />,
        permission: MP.READ,
      },
      { label: '分类管理', locked: '分类管理尚未开放', permission: MP.CREATE },
    ],
  },
  {
    id: 'orders',
    title: '4 订单与履约',
    icon: <IconShoppingBag size={16} />,
    items: [
      {
        label: '订单列表',
        href: '/dashboard/orders',
        icon: <IconShoppingBag size={16} />,
        permission: MP.READ,
      },
      {
        label: '服务履约（内部）',
        href: '/dashboard/fulfillment',
        icon: <IconShoppingBag size={16} />,
        permission: MP.UPDATE,
      },
      {
        label: '退款管理',
        href: '/dashboard/refunds',
        icon: <IconShoppingBag size={16} />,
        permission: MP.REFUND,
      },
    ],
  },
  {
    id: 'customers',
    title: '5 客户与支持',
    icon: <IconUsers size={16} />,
    items: [
      {
        label: '客户管理',
        href: '/dashboard/customers',
        icon: <IconUsers size={16} />,
        permission: MP.READ,
      },
      {
        label: '客服工单',
        href: '/dashboard/tickets',
        icon: <IconUsers size={16} />,
        permission: MP.READ,
      },
      {
        label: '争议处理',
        href: '/dashboard/disputes',
        icon: <IconShoppingBag size={16} />,
        permission: MP.REVIEW,
      },
      {
        label: '通知中心',
        href: '/dashboard/notifications',
        icon: <IconSettings size={16} />,
        permission: MP.READ,
      },
    ],
  },
  {
    id: 'finance',
    title: '6 财务与结算观察',
    icon: <IconWallet size={16} />,
    items: [
      {
        label: '交易与账务记录',
        href: '/dashboard/transactions',
        icon: <IconWallet size={16} />,
        permission: MP.SETTLEMENT_READ,
      },
      {
        label: '结算中心（七状态）',
        href: '/dashboard/settlement',
        icon: <IconWallet size={16} />,
        permission: MP.SETTLEMENT_READ,
      },
      {
        label: '结算提现',
        locked: '提现须 Provider 正式支持并获批',
        permission: MP.SETTLEMENT_REQUEST,
      },
      { label: '发票管理', locked: '发票管理尚未开放', permission: MP.SETTLEMENT_READ },
    ],
  },
  {
    id: 'analytics',
    title: '7 数据分析',
    icon: <IconDashboard size={16} />,
    items: [
      {
        label: '经营报表',
        href: '/dashboard/reports',
        icon: <IconDashboard size={16} />,
        permission: MP.READ,
      },
    ],
  },
  {
    id: 'account',
    title: '8 团队与账户',
    icon: <IconSettings size={16} />,
    items: [
      {
        label: '设置总览',
        href: '/dashboard/settings',
        icon: <IconSettings size={16} />,
        permission: MP.SETTINGS_MANAGE,
      },
      {
        label: '商户资料',
        href: '/dashboard/settings/profile',
        icon: <IconSettings size={16} />,
        permission: MP.SETTINGS_MANAGE,
      },
      {
        label: '账户信息',
        href: '/dashboard/settings/account',
        icon: <IconUsers size={16} />,
        permission: MP.READ,
      },
      {
        label: '身份合规（内部模拟）',
        href: '/dashboard/settings/identity',
        icon: <IconSettings size={16} />,
        permission: MP.SETTINGS_MANAGE,
      },
      {
        label: 'Provider 能力（待确认）',
        href: '/dashboard/settings/provider',
        icon: <IconSettings size={16} />,
        permission: MP.SETTINGS_MANAGE,
      },
      {
        label: '团队成员',
        href: '/dashboard/settings/team',
        icon: <IconUsers size={16} />,
        permission: MP.MEMBER_MANAGE,
      },
      {
        label: '订阅与用量',
        href: '/dashboard/settings/subscription',
        icon: <IconSettings size={16} />,
        permission: MP.READ,
      },
    ],
  },
];

export function MerchantShell({
  children,
  email,
  onLogout,
  role,
}: {
  children: React.ReactNode;
  email: string;
  onLogout: () => void;
  role?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [navOpen, setNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [health, setHealth] = useState<'checking' | 'ok' | 'error'>('checking');
  const [menuOpen, setMenuOpen] = useState(false);
  const initial = (email || 'G').slice(0, 1).toUpperCase();

  // UX-only filtering. The server re-checks role on every API call.
  const visibleGroups = groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => !i.permission || canMerchant(role, i.permission)),
    }))
    .filter((g) => g.items.length > 0);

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

  function toggleGroup(id: string) {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = search.trim();
    if (!q) return;
    router.push(`/dashboard/orders?orderNo=${encodeURIComponent(q)}`);
  }

  return (
    <div className="app-shell">
      <div className={`scrim ${navOpen ? 'show' : ''}`} onClick={() => setNavOpen(false)} />
      <aside className={`sidebar ${navOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <span className="mark">
            <IconLogo size={18} />
          </span>
          <span>
            <span style={{ display: 'block' }}>GCOS</span>
            <span style={{ display: 'block', fontSize: 10, color: 'var(--fg-3)', fontWeight: 400 }}>
              商户后台
            </span>
          </span>
        </div>

        <nav className="sidebar-nav">
          {visibleGroups.map((group) => {
            const isOpen = !collapsed[group.id];
            const active = group.items.some((i) => i.href && pathname === i.href);
            return (
              <div className="nav-group" key={group.id}>
                <button
                  type="button"
                  className={`nav-collapse-btn ${active ? 'active' : ''}`}
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isOpen}
                >
                  {group.icon}
                  <span>{group.title}</span>
                  <IconChevronRight
                    size={13}
                    className={`nav-collapse-chevron ${isOpen ? 'open' : 'closed'}`}
                  />
                </button>
                <div className={`nav-children ${isOpen ? '' : 'closed'}`}>
                  <div
                    style={{
                      marginLeft: 14,
                      paddingLeft: 8,
                      borderLeft: '1px solid var(--border)',
                    }}
                  >
                    {group.items.map((item) =>
                      item.href ? (
                        <Link
                          key={item.label}
                          href={item.href}
                          className={`nav-child ${pathname === item.href ? 'on' : ''}`}
                          onClick={() => setNavOpen(false)}
                        >
                          <span className="nav-dot" />
                          <span>{item.label}</span>
                        </Link>
                      ) : (
                        <div
                          key={item.label}
                          className="nav-child disabled"
                          title={item.locked}
                          aria-disabled="true"
                        >
                          <span className="nav-dot" />
                          <span>{item.label}</span>
                          <IconLock size={12} className="lock" />
                        </div>
                      ),
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-user">
            <span className="avatar">{initial}</span>
            <span style={{ minWidth: 0, flex: 1 }}>
              <span className="su-name" style={{ display: 'block' }}>
                {email || '商户用户'}
              </span>
              <span className="su-role">{role || 'MERCHANT'}</span>
            </span>
          </div>
        </div>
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
            <span className="topbar-title">商户工作台</span>
          </div>
          <div className="topbar-right">
            <form className="shell-search" role="search" onSubmit={submitSearch}>
              <IconSearch size={15} />
              <input
                aria-label="搜索订单号"
                placeholder="输入订单号搜索…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </form>
            <span className={`shell-sync ${health}`} title="来自真实健康检查 /api/v1/health/live">
              <i /> {health === 'ok' ? '服务已连接' : health === 'error' ? '服务不可用' : '检查中…'}
            </span>
            <Link
              className="btn btn-icon shell-bell"
              href="/dashboard/notifications"
              aria-label="查看通知"
              title="查看通知"
            >
              <IconBell size={18} />
            </Link>
            <div className="shell-identity">
              <button
                type="button"
                className="shell-user-btn"
                aria-expanded={menuOpen}
                aria-label="账户菜单"
                onClick={() => setMenuOpen((v) => !v)}
              >
                <span className="shell-avatar">{initial}</span>
                <strong>{role || 'MERCHANT'}</strong>
              </button>
              {menuOpen ? (
                <div className="shell-user-menu" role="menu">
                  <Link
                    href="/dashboard/settings/profile"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                  >
                    账户资料
                  </Link>
                  <Link
                    href="/dashboard/settings"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                  >
                    安全设置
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
