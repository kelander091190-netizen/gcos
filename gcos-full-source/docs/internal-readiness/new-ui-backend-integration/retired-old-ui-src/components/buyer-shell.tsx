'use client';

import Link from 'next/link';
import { IconLogo } from './icons';
import { ThemeToggle } from './theme-toggle';

/** Lightweight public storefront shell — no merchant session, no dashboard nav. */
export function BuyerShell({
  children,
  subtitle,
}: {
  children: React.ReactNode;
  subtitle?: string;
}) {
  return (
    <div className="buyer-shell">
      <header className="buyer-topbar">
        <Link href="/" className="buyer-brand">
          <span className="mark">
            <IconLogo size={18} />
          </span>
          <span>GCOS</span>
        </Link>
        {subtitle && <span className="subtle">{subtitle}</span>}
        <div
          className="buyer-topbar-right"
          style={{ display: 'flex', gap: 12, alignItems: 'center' }}
        >
          <Link href="/orders">我的订单</Link>
          <Link href="/refunds">退款申请</Link>
          <Link href="/notifications">消息通知</Link>
          <Link href="/support/new">客服支持</Link>
          <Link href="/support/tickets">我的工单</Link>
          <ThemeToggle />
        </div>
      </header>
      <main className="buyer-main">{children}</main>
      <nav className="buyer-mobile-nav" aria-label="买家快捷导航">
        <Link href="/">首页</Link>
        <Link href="/orders">订单</Link>
        <Link href="/refunds">退款</Link>
        <Link href="/notifications">通知</Link>
      </nav>
      <footer className="buyer-foot subtle">
        由 GCOS 提供支持 · 数字商品演示店铺 · 支付为模拟支付（Mock）
      </footer>
    </div>
  );
}
