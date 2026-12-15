"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  ChevronDown, Search, Bell, Plus, Menu, X, ExternalLink,
  Check, Store, ShieldCheck, Globe, UserRound,
} from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { DemoRibbon } from "@/components/layout/DemoRibbon";
import { Badge, Dot } from "@/components/ui/primitives";
import {
  merchantNav, platformNav, siteNav, type NavGroup, type NavItem,
} from "@/config/navigation";
import { cn } from "@/lib/utils";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS, DEMO_MODE } from "@/lib/api-client";

type Workspace = "merchant" | "platform" | "site";

const workspaceMeta: Record<
  Workspace,
  { label: string; sub: string; icon: typeof Store; home: string; nav: NavGroup[] | NavItem[] }
> = {
  // 不冒充具体商户：副标题只写中性工作区名，真实商户名由 GET /auth/me 填充（失败则保持中性）。
  merchant: { label: "商户后台", sub: "商户工作台", icon: Store, home: "/dashboard", nav: merchantNav },
  platform: { label: "平台后台", sub: "GCOS Operations", icon: ShieldCheck, home: "/platform", nav: platformNav },
  site: { label: "建站中心", sub: "站点工作台", icon: Globe, home: "/dashboard/website", nav: [{ title: "建站", items: siteNav }] },
};

export function ConsoleShell({
  workspace,
  children,
}: {
  workspace: Workspace;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [q, setQ] = useState("");
  /**
   * 沉浸式路由：W3 编辑器需要完整视口高度与宽度。
   * 在此模式下隐藏控制台顶栏与外边距，避免双层外壳挤压画布。
   */
  const immersive = pathname?.startsWith("/dashboard/website/editor/") ?? false;
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  const meta = workspaceMeta[workspace];
  const MetaIcon = meta.icon;
  /**
   * 顶栏/侧栏的会话标识：商户工作区尝试读取 GET /auth/me 的真实 merchant_name；
   * 加载中、失败或非商户工作区一律回退中性文案「当前会话」，绝不虚构姓名/租户。
   */
  const me = useApiDetail<{ merchant_name?: string; tenant_name?: string; email?: string }>(
    !DEMO_MODE && workspace === "merchant" ? API_PATHS.auth.auth_me_get : null,
  );
  const sessionName = workspace === "merchant" ? (me.data?.merchant_name?.trim() || "当前会话") : "当前会话";
  // 副标题只说明会话来源为服务端认证，不编造角色名（如 "Owner"）。
  const sessionSub = "服务端认证";
  const workspaceSub = workspace === "merchant" && me.data?.merchant_name ? sessionName : meta.sub;

  const groups = meta.nav as NavGroup[];

  return (
    <div className={cn("flex min-h-screen flex-col", immersive && "h-screen overflow-hidden")}>
      <DemoRibbon />
      <div className="flex min-h-0 flex-1">
        {/* 侧栏 */}
        <aside
          className={cn(
            "sticky top-0 hidden h-screen shrink-0 flex-col bg-ink text-white transition-all duration-200 md:flex",
            // 沉浸式（W3 编辑器）：整个侧栏让位给画布，编辑器顶栏有明确的返回入口
            immersive && "md:hidden",
            collapsed ? "w-[76px]" : "w-[248px]"
          )}
        >
          {/* 品牌 + 工作区切换 */}
          <div className="relative border-b border-white/10 px-4 py-4">
            <Link href="/" className="flex items-center gap-2.5">
              <Logo size={30} showWord={!collapsed} inverse />
            </Link>
            {!collapsed && (
              <button
                onClick={() => setWsOpen((v) => !v)}
                className="mt-4 flex w-full items-center gap-2.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-left transition hover:bg-white/10"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-brand-600">
                  <MetaIcon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-semibold text-white">{meta.label}</span>
                  <span className="block truncate text-[10px] text-white/50">{workspaceSub}</span>
                </span>
                <ChevronDown className={cn("h-3.5 w-3.5 text-white/50 transition", wsOpen && "rotate-180")} />
              </button>
            )}
            {wsOpen && !collapsed && (
              <div className="absolute left-4 right-4 top-[104px] z-30 animate-fade-in rounded-lg border border-white/10 bg-ink-soft p-1 shadow-pop">
                {(Object.keys(workspaceMeta) as Workspace[]).map((ws) => {
                  const WsIcon = workspaceMeta[ws].icon;
                  return (
                    <Link
                      key={ws}
                      href={workspaceMeta[ws].home}
                      onClick={() => setWsOpen(false)}
                      className={cn(
                        "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs",
                        ws === workspace ? "bg-brand-600 text-white" : "text-white/70 hover:bg-white/10"
                      )}
                    >
                      <WsIcon className="h-3.5 w-3.5" />
                      {workspaceMeta[ws].label}
                      {ws === workspace && <Check className="ml-auto h-3.5 w-3.5" />}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          {/* 导航 */}
          <nav className="flex-1 overflow-y-auto px-3 py-4">
            {groups.map((group) => (
              <div key={group.title} className="mb-5">
                {!collapsed && (
                  <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-white/35">
                    {group.title}
                  </div>
                )}
                <div className="space-y-0.5">
                  {group.items.map((item) => (
                    <NavLink
                      key={item.href}
                      item={item}
                      active={pathname === item.href || (item.href !== meta.home && pathname.startsWith(item.href))}
                      collapsed={collapsed}
                    />
                  ))}
                </div>
              </div>
            ))}
          </nav>

          {/* 底部：商业状态 */}
          <div className="border-t border-white/10 p-3">
            {!collapsed ? (
              <div className="rounded-lg border border-white/10 bg-white/5 p-3">
                <div className="flex items-center gap-2 text-[11px] font-medium text-white/80">
                  <Dot tone="red" /> 商业发布 NOT_READY
                </div>
                <p className="mt-1 text-[10px] leading-4 text-white/40">
                  当前为演示环境，需 LTP 与商业试点验收
                </p>
              </div>
            ) : (
              <div className="flex justify-center py-2"><Dot tone="red" /></div>
            )}
          </div>
        </aside>

        {/* 移动端侧栏遮罩 */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
            <aside className="absolute inset-y-0 left-0 w-[260px] bg-ink p-4 text-white">
              <div className="mb-4 flex items-center justify-between">
                <Logo inverse />
                <button onClick={() => setMobileOpen(false)}><X className="h-5 w-5" /></button>
              </div>
              {groups.map((g) => (
                <div key={g.title} className="mb-4">
                  <div className="mb-1 text-[10px] uppercase text-white/40">{g.title}</div>
                  {g.items.map((item) => {
                    const ItemIcon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMobileOpen(false)}
                        className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-white/75 hover:bg-white/10"
                      >
                        <ItemIcon className="h-4 w-4" /> {item.label}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </aside>
          </div>
        )}

        {/* 主区 */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* 顶栏 —— 沉浸式编辑器路由下隐藏，把空间让给画布 */}
          {!immersive && (
          <header className="sticky top-0 z-40 flex h-16 shrink-0 items-center gap-3 border-b border-surface-line bg-white/90 px-4 backdrop-blur md:px-6">
            <button className="md:hidden" onClick={() => setMobileOpen(true)}>
              <Menu className="h-5 w-5" />
            </button>
            <button
              className="hidden rounded-md p-1.5 text-slate-400 hover:bg-slate-100 md:block"
              onClick={() => setCollapsed((v) => !v)}
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <form
              className="relative max-w-sm flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                const target =
                  workspace === "platform"
                    ? "/platform/orders"
                    : workspace === "site"
                      ? "/dashboard/website"
                      : "/dashboard/orders";
                router.push(q.trim() ? `${target}?q=${encodeURIComponent(q.trim())}` : target);
              }}
            >
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={workspace === "platform" ? "搜索商户、订单、工单…" : "搜索订单、商品、客户…"}
                aria-label="全局搜索"
                className="h-9 w-full rounded-lg border border-surface-line bg-slate-50 pl-9 pr-3 text-sm placeholder:text-slate-400 focus:border-brand-400 focus:bg-white focus:outline-none"
              />
            </form>
            <div className="ml-auto flex items-center gap-2">
              <Link href="/">
                <button className="hidden items-center gap-1.5 rounded-lg border border-surface-line px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50 sm:flex">
                  查看官网 <ExternalLink className="h-3.5 w-3.5" />
                </button>
              </Link>
              <Link
                href={workspace === "platform" ? "/platform/notifications" : "/dashboard/notifications"}
                className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                aria-label="通知中心"
              >
                <Bell className="h-4.5 w-4.5" />
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-up" />
              </Link>
              <Link
                href={workspace === "platform" ? "/platform/merchants" : "/dashboard/products/new"}
                className="hidden items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 sm:flex"
              >
                <Plus className="h-3.5 w-3.5" /> {workspace === "platform" ? "审核" : "新建"}
              </Link>
              <div className="ml-1 flex items-center gap-2 border-l border-surface-line pl-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                  <UserRound className="h-4 w-4" />
                </span>
                <div className="hidden leading-tight lg:block">
                  <div className="text-xs font-medium text-ink">{sessionName}</div>
                  <div className="text-[10px] text-slate-400">{sessionSub}</div>
                </div>
              </div>
            </div>
          </header>
          )}

          <main className={immersive ? "min-h-0 flex-1 overflow-hidden" : "flex-1 p-4 md:p-6 lg:p-7"}>
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

function NavLink({
  item,
  active,
  collapsed,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
}) {
  const NavIcon = item.icon;
  const content = (
    <>
      <NavIcon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-white" : "text-white/55")} />
      {!collapsed && <span className="flex-1 truncate text-[13px]">{item.label}</span>}
      {!collapsed && item.badge && (
        <Badge tone={item.badge === "核心" || item.badge === "W3" ? "brand" : "red"} className="border-0 bg-white/10 text-white/80">
          {item.badge}
        </Badge>
      )}
      {collapsed && item.badge && (
        <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-brand-400" />
      )}
    </>
  );
  const cls = cn(
    "relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition",
    active ? "bg-brand-600 text-white shadow-sm" : "text-white/65 hover:bg-white/10 hover:text-white"
  );
  return collapsed ? (
    <Link href={item.href} title={item.label} className={cls}>{content}</Link>
  ) : (
    <Link href={item.href} className={cls}>{content}</Link>
  );
}
