import Link from "next/link";
import type { ReactNode } from "react";
import { ShoppingBag, Search, User } from "lucide-react";

/**
 * 买家端外壳。与商户/平台控制台完全不同的视觉：轻量、商戶品牌化、无侧栏。
 * 买家不登录也可浏览与下单（guest checkout），登录后才有订单中心与通知。
 */
export default function BuyerLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="sticky top-0 z-40 border-b border-black/5 bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-5">
          <Link href="/" className="text-[14px] font-semibold tracking-tight text-ink">
            GCOS 店铺
          </Link>
          <nav className="hidden items-center gap-5 text-[12.5px] text-slate-600 sm:flex">
            <Link href="/" className="hover:text-ink">全部商品</Link>
            <Link href="/orders" className="hover:text-ink">我的订单</Link>
            <Link href="/library" className="hover:text-ink">数字商品库</Link>
            <Link href="/support/tickets" className="hover:text-ink">帮助与工单</Link>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <Link
              href="/"
              aria-label="搜索商品"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <Search className="h-4 w-4" />
            </Link>
            <Link
              href="/orders"
              aria-label="我的订单"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <User className="h-4 w-4" />
            </Link>
            <Link
              href="/cart/recover"
              aria-label="恢复购物车"
              className="relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <ShoppingBag className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-black/5 bg-surface-canvas">
        <div className="mx-auto max-w-6xl px-5 py-10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-semibold text-ink">GCOS 店铺</div>
              <p className="mt-1 text-[11.5px] text-slate-500">
                由 GCOS 提供商业基础设施
              </p>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-[11.5px] text-slate-500">
              <Link href="/legal/terms" className="hover:text-ink">服务条款</Link>
              <Link href="/legal/privacy" className="hover:text-ink">隐私政策</Link>
              <Link href="/support/new" className="hover:text-ink">联系商户</Link>
              <Link href="/library" className="hover:text-ink">数字商品库</Link>
              <Link href="/help" className="hover:text-ink">帮助中心</Link>
            </div>
          </div>
          <p className="mt-6 text-[10.5px] leading-5 text-slate-400">
            店铺、商品与价格以服务端返回为准；本外壳不展示任何示例商品或示例价格。
          </p>
        </div>
      </footer>
    </div>
  );
}
