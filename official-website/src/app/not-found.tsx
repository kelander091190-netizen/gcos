import Link from "next/link";
import { Compass, ArrowLeft } from "lucide-react";

/**
 * 全局 404。不猜测用户意图、不自动跳转，只给出三条确定的去路。
 * 触发场景：未知商品 ID、未知订单号、未知商户 ID、未知争议 ID。
 */
export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-canvas px-6">
      <div className="w-full max-w-md text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
          <Compass className="h-6 w-6" />
        </span>
        <h1 className="mt-5 text-[22px] font-semibold tracking-tight text-ink">找不到这个页面</h1>
        <p className="mt-2 text-[13px] leading-6 text-slate-500">
          链接指向的对象不存在，或当前演示数据中没有这个编号。服务器未返回任何替代数据，
          因此这里不会显示另一个对象的详情。
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Link
            href="/dashboard"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-sm hover:bg-brand-700"
          >
            <ArrowLeft className="h-4 w-4" /> 返回商户后台
          </Link>
          <Link
            href="/platform"
            className="inline-flex h-10 items-center rounded-lg border border-surface-line bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            平台后台
          </Link>
          <Link
            href="/"
            className="inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium text-slate-600 hover:bg-slate-100"
          >
            返回官网
          </Link>
        </div>
        <p className="mt-6 text-[11px] text-slate-400">COMMERCIAL_RELEASE: NOT_READY · 演示环境</p>
      </div>
    </div>
  );
}
