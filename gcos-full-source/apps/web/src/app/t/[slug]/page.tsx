import type { Metadata } from "next";
import {
  buildTrackingView,
  isValidTrackingSlug,
  type TrackingView,
} from "@/lib/public-tracking";

/**
 * 匿名公开追踪页 `/t/[slug]`。
 *
 * - 匿名可访问：不读取任何会话 Cookie，请求不附带身份凭据（fetch 使用同源默认策略，不设置凭据选项）。
 * - 只输出「跳转目标 + 一个按钮」；不输出内部主键 / 租户 / Lead / 订单信息。
 * - 不存在 / 停用 / 过期统一友好文案，不暴露内部原因。
 * - 刻意不引入任何后台 UI 组件（无 console/merchant 组件、无 MediaKit、无 dashboard 布局），
 *   以免把后台 bundle 带给匿名访问者。
 */
export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "链接跳转",
  description: "外部推广链接跳转页",
  robots: { index: false, follow: false },
};

function resolveApiBase(): string {
  const upstream = process.env.API_UPSTREAM;
  if (upstream && /^https?:\/\//i.test(upstream)) {
    return `${upstream.replace(/\/+$/, "")}/api/v1`;
  }
  const configured = process.env.NEXT_PUBLIC_API_BASE;
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  return process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1";
}

async function resolveTracking(slug: string): Promise<TrackingView> {
  const base = resolveApiBase();
  let response: Response;
  try {
    response = await fetch(`${base}/t/${encodeURIComponent(slug)}`, {
      method: "GET",
      cache: "no-store",
      headers: { accept: "application/json" },
    });
  } catch {
    return buildTrackingView({ ok: false, status: 0 });
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    return buildTrackingView({ ok: false, status: response.status });
  }

  if (!response.ok) {
    return buildTrackingView({ ok: false, status: response.status });
  }

  const envelope = payload as { data?: unknown } | null;
  const data =
    envelope && typeof envelope === "object" && "data" in envelope ? envelope.data : payload;
  return buildTrackingView({ ok: true, status: response.status, payload: data });
}

export default async function PublicTrackingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const view = isValidTrackingSlug(slug)
    ? await resolveTracking(slug)
    : buildTrackingView({ ok: false, status: 404 });

  return (
    <main className="flex min-h-screen items-center justify-center bg-white px-6 py-16 text-slate-900">
      <div className="w-full max-w-md rounded-xl border border-slate-200 p-6 shadow-sm">
        <h1 className="text-base font-semibold">链接跳转</h1>
        {view.kind === "ready" && view.destination ? (
          <>
            <p className="mt-2 text-sm text-slate-600">{view.message}</p>
            <p className="mt-3 break-all rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700">
              {view.label}
            </p>
            <a
              className="mt-5 inline-flex w-full items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white"
              href={view.destination}
              rel="noopener noreferrer nofollow"
            >
              继续前往
            </a>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm text-slate-600" role="status">
              {view.message}
            </p>
            <p className="mt-4 text-xs text-slate-400">
              如果你是在推广内容中点击到此处，请联系发布方确认链接是否仍然有效。
            </p>
          </>
        )}
      </div>
    </main>
  );
}
