import Link from "next/link";
import { Logo } from "@/components/brand/Logo";

/** 页脚链接全部落在契约路由或首页锚点上，不新造路由。 */
const groups = [
  {
    title: "产品",
    links: [
      ["核心功能", "/#features"],
      ["使用流程", "/#flow"],
      ["套餐定价", "/#pricing"],
      ["W1/W2/W3 建站", "/#build"],
    ],
  },
  {
    title: "资源",
    links: [
      ["帮助中心", "/help"],
      ["常见问题", "/help/faq"],
      ["联系我们", "/contact"],
      ["商户后台", "/dashboard"],
      ["平台后台", "/platform"],
    ],
  },
  {
    title: "合规",
    links: [
      ["隐私政策", "/legal/privacy"],
      ["服务条款", "/legal/terms"],
      ["数据处理协议", "/legal/dpa"],
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-black/5 bg-white">
      <div className="mx-auto max-w-7xl px-5 py-14 lg:px-8">
        <div className="grid gap-10 md:grid-cols-5">
          <div className="md:col-span-2">
            <Logo size={36} />
            <p className="mt-4 max-w-xs text-[13px] leading-6 text-slate-500">
              Global Commerce OS —— 让每一位数字商品与服务创作者拥有属于自己的商业操作系统。
            </p>
            <p className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-700">
              演示环境 · COMMERCIAL_RELEASE: NOT_READY
            </p>
          </div>
          {groups.map((g) => (
            <div key={g.title}>
              <div className="mb-3 text-[12px] font-semibold text-ink">{g.title}</div>
              <div className="space-y-2.5">
                {g.links.map(([label, href]) => (
                  <Link
                    key={label}
                    href={href}
                    className="block text-[12px] text-slate-500 transition hover:text-brand-600"
                  >
                    {label}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-black/5 pt-6 text-[11px] text-slate-400">
          <span>© 2026 GCOS. 亚洲优先 · 逐国准入。</span>
          <span>本演示不构成商业发布许可或支付服务商批准。</span>
        </div>
      </div>
    </footer>
  );
}
