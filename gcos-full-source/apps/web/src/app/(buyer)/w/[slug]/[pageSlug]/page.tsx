import Link from "next/link";
import { TriangleAlert } from "lucide-react";

import { DEMO_SITE } from "@/lib/w3/demo";
import * as api from "@/lib/w3/api";
import { PublicSiteResponsive } from "@/components/w3/PublicSiteResponsive";
import { demoData } from "@/components/w3/PublicSite";

export const dynamic = "force-dynamic";

/** 已发布网站的子页面 /w/{slug}/{pageSlug}，与首页共用同一渲染器与公开投影。 */
export default async function PublishedSubPage({
  params,
}: {
  params: Promise<{ slug: string; pageSlug: string }>;
}) {
  const { slug, pageSlug } = await params;
  const res = await api.getPublicWebsite(slug);

  if (res.ok && res.data && res.data.pages.length > 0) {
    return (
      <PublicSiteResponsive
        slug={slug}
        pageSlug={pageSlug}
        data={{
          slug: res.data.slug,
          title: res.data.title,
          pages: res.data.pages,
          theme: res.data.themeTokens,
          source: "live",
          storeSlug: res.data.storeSlug,
        }}
      />
    );
  }

  if (slug === DEMO_SITE.slug) {
    return <PublicSiteResponsive slug={slug} pageSlug={pageSlug} data={demoData()} />;
  }

  const code = res.ok ? "WEBSITE_NOT_PUBLISHED" : res.error.code;
  const requestId = res.ok ? res.request_id : res.error.request_id;

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <TriangleAlert className="h-6 w-6 text-amber-500" />
      <h1 className="mt-3 text-[17px] font-semibold text-ink">页面打不开</h1>
      <p className="mt-2 text-[12px] leading-6 text-slate-500">
        {code} · request_id={requestId}
      </p>
      <Link href={`/w/${slug}`} className="mt-5 inline-flex h-9 items-center rounded-lg bg-brand-600 px-4 text-[12px] text-white">
        返回网站首页
      </Link>
    </div>
  );
}
