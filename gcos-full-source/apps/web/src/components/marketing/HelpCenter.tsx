"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search, ArrowRight, BookOpen, Store, Package, Truck, Wallet, ShieldCheck, Globe2 } from "lucide-react";

const CATEGORIES = [
  { icon: Store, title: "快速开始", desc: "注册、准入与店铺初始化", href: "/#flow" },
  { icon: Globe2, title: "建站与页面", desc: "W1/W2/W3、模板、域名与发布", href: "/#build" },
  { icon: Package, title: "商品与版本", desc: "数字商品、委托服务与草稿版本", href: "/#features" },
  { icon: Truck, title: "订单与履约", desc: "订单状态、交付与里程碑", href: "/#features" },
  { icon: Wallet, title: "收款与结算", desc: "Provider 状态、结算与对账", href: "/#features" },
  { icon: ShieldCheck, title: "安全与权限", desc: "MFA、团队角色与审计", href: "/#positioning" },
];

const ARTICLES = [
  { cat: "快速开始", title: "如何完成商户准入与 KYC/KYB", desc: "提交资料 → 平台审核 → Provider onboarding → 可上线。未通过前店铺不可 Live。" },
  { cat: "快速开始", title: "为什么注册后还不能收款", desc: "真实资金流需逐市场审查并取得支付服务商书面批准，未获批前所有支付为隔离或模拟状态。" },
  { cat: "建站与页面", title: "W1、W2、W3 有什么区别", desc: "W1 问卷生成、W2 模板替换、W3 可视化编辑；三者共享同一 Website/Page/Block 内核与发布流程。" },
  { cat: "建站与页面", title: "如何绑定自定义域名", desc: "在店铺设置中提交域名并通过 DNS 校验，校验通过后由服务端签发证书。" },
  { cat: "建站与页面", title: "发布后如何回滚", desc: "每次发布生成不可变 Release；在发布管理中选择历史 Release 执行回滚。" },
  { cat: "商品与版本", title: "草稿与已发布版本的关系", desc: "草稿可反复编辑；发布后历史订单绑定的商品版本不随编辑改变。" },
  { cat: "商品与版本", title: "委托服务如何设置里程碑", desc: "在服务档案中定义阶段与交付物，买家按阶段确认，履约事件写入订单时间线。" },
  { cat: "订单与履约", title: "订单状态为什么不能手动改", desc: "订单与履约状态由服务端状态机驱动，前端只展示服务端返回的事实。" },
  { cat: "订单与履约", title: "买家未收到文件怎么办", desc: "先确认文件扫描与确认状态；被隔离的文件不可下载，需重新上传合规文件。" },
  { cat: "收款与结算", title: "结算金额为什么与订单金额不同", desc: "结算由 Provider 回报驱动，含费用与退款抵扣；前端只展示服务端结果，不参与计算。" },
  { cat: "收款与结算", title: "退款为什么无法提交", desc: "退款需权威证据；缺失时返回 422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING，冻结语义不放宽。" },
  { cat: "安全与权限", title: "如何开启两步验证", desc: "账户安全 → MFA 绑定 → 确认验证码；敏感操作将触发 step-up 二次验证。" },
  { cat: "安全与权限", title: "团队角色有哪些", desc: "Owner / Admin / Staff / Finance；权限由服务端 Guard 与 RLS 执行，前端仅做 UI 收敛。" },
];

export function HelpCenter() {
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return ARTICLES;
    return ARTICLES.filter(
      (a) => a.title.toLowerCase().includes(k) || a.desc.toLowerCase().includes(k) || a.cat.includes(k)
    );
  }, [q]);

  return (
    <div className="mx-auto max-w-5xl px-5 lg:px-8">
      <div className="text-center">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-brand-600">帮助中心</span>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">找到你要的答案</h1>
        <p className="mt-3 text-[14px] text-slate-500">按主题浏览，或直接搜索关键词。</p>
      </div>

      <div className="mx-auto mt-8 max-w-xl">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索：结算、退款、W3、MFA…"
            aria-label="搜索帮助文章"
            className="h-11 w-full rounded-xl border border-surface-line bg-white pl-10 pr-3 text-sm text-ink shadow-card outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          />
        </div>
      </div>

      {!q && (
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CATEGORIES.map((c) => {
            const Icon = c.icon;
            return (
              <Link
                key={c.title}
                href={c.href}
                className="group rounded-2xl border border-surface-line bg-white p-5 shadow-card transition hover:-translate-y-0.5 hover:shadow-pop"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="mt-3.5 text-[14px] font-semibold text-ink">{c.title}</div>
                <div className="mt-1 text-[12px] leading-5 text-slate-500">{c.desc}</div>
                <div className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-brand-600 opacity-0 transition group-hover:opacity-100">
                  查看 <ArrowRight className="h-3 w-3" />
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <div className="mt-12">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            <BookOpen className="h-4 w-4 text-slate-400" />
            {q ? `搜索结果（${filtered.length}）` : "常见问题与操作指南"}
          </h2>
          {q && (
            <button onClick={() => setQ("")} className="text-[12px] font-medium text-brand-600 hover:underline">
              清除搜索
            </button>
          )}
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-surface-line bg-white p-10 text-center">
            <p className="text-[13px] text-slate-500">没有匹配「{q}」的文章。</p>
            <Link href="/contact" className="mt-3 inline-block text-[12px] font-medium text-brand-600 hover:underline">
              联系我们获取帮助
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-surface-line overflow-hidden rounded-2xl border border-surface-line bg-white">
            {filtered.map((a) => (
              <div key={a.title} className="group p-5 transition hover:bg-slate-50/60">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                    {a.cat}
                  </span>
                </div>
                <div className="mt-1.5 text-[14px] font-medium text-ink">{a.title}</div>
                <p className="mt-1 text-[12px] leading-6 text-slate-500">{a.desc}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="mt-8 text-center text-[11px] text-slate-400">
        帮助内容为演示文本，正式知识库接入后将由文档系统统一治理。
      </p>
    </div>
  );
}
