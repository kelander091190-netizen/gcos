"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu, X, ArrowRight } from "lucide-react";
import { Logo } from "@/components/brand/Logo";

/**
 * 官网导航。契约（02_PAGE_INVENTORY）只定义 / /login /register /help /help/faq
 * /contact /legal/{doc} 七类路由，因此功能/流程/套餐以首页锚点承载，不新造路由。
 */
const links = [
  { label: "产品定位", href: "/#positioning" },
  { label: "核心功能", href: "/#features" },
  { label: "使用流程", href: "/#flow" },
  { label: "套餐", href: "/#pricing" },
  { label: "帮助中心", href: "/help" },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-50 border-b border-black/5 bg-white/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-8 px-5 lg:px-8">
        <Link href="/" aria-label="GCOS 首页">
          <Logo size={34} />
        </Link>
        <nav className="hidden items-center gap-7 md:flex">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="text-[13px] font-medium text-slate-600 transition hover:text-ink"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <Link
            href="/login"
            className="hidden text-[13px] font-medium text-slate-600 hover:text-ink sm:block"
          >
            登录
          </Link>
          <Link
            href="/register"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink px-4 text-[13px] font-medium text-white transition hover:bg-ink-soft"
          >
            开始使用 <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <button
            className="md:hidden"
            aria-label="打开导航"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>
      {open && (
        <nav className="animate-fade-in border-t border-black/5 bg-white px-5 py-3 md:hidden">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={() => setOpen(false)}
              className="block py-2.5 text-sm text-slate-700"
            >
              {l.label}
            </Link>
          ))}
          <Link
            href="/login"
            onClick={() => setOpen(false)}
            className="block py-2.5 text-sm font-medium text-brand-600"
          >
            登录
          </Link>
        </nav>
      )}
    </header>
  );
}
