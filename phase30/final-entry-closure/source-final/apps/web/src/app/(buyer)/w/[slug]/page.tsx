import Link from 'next/link';
import { TriangleAlert } from 'lucide-react';

import { DEMO_SITE } from '@/lib/w3/demo';
import * as api from '@/lib/w3/api';
import { PublicSiteResponsive } from '@/components/w3/PublicSiteResponsive';
import { demoData } from '@/components/w3/PublicSite';

export const dynamic = 'force-dynamic';

/**
 * 已发布网站入口 /w/{slug}。
 * 只渲染 GET /public/websites/:slug 返回的公开投影（不含 draft / 内部 ID）。
 * 接口不可达时：只有演示站点 slug 会回落到本地演示内容，并显式标注「演示站点」；
 * 其它 slug 直接报错，不用任何内容顶替。
 */
export default async function PublishedSitePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const res = await api.getPublicWebsite(slug);

  if (res.ok && res.data && res.data.pages.length > 0) {
    return (
      <PublicSiteResponsive
        slug={slug}
        data={{
          slug: res.data.slug,
          title: res.data.title,
          pages: res.data.pages,
          theme: res.data.themeTokens,
          source: 'live',
          storeSlug: res.data.storeSlug,
          // 商品与图片白名单原样透传；接口没返回就保持 undefined，
          // 渲染层据此判定「商品数据源不可用」，不做任何补全。
          ...(res.data.products === undefined ? {} : { rawProducts: res.data.products }),
          ...(res.data.imageIds === undefined ? {} : { imageIds: res.data.imageIds }),
        }}
      />
    );
  }

  if (slug === DEMO_SITE.slug) {
    return <PublicSiteResponsive slug={slug} data={demoData()} />;
  }

  const code = res.ok ? 'WEBSITE_NOT_PUBLISHED' : res.error.code;
  const requestId = res.ok ? res.request_id : res.error.request_id;

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <TriangleAlert className="h-6 w-6 text-amber-500" />
      <h1 className="mt-3 text-[17px] font-semibold text-ink">打不开这个网站</h1>
      <p className="mt-2 text-[12px] leading-6 text-slate-500">
        服务端返回 <code className="rounded bg-slate-100 px-1 font-mono">{code}</code>
        ，request_id 为 <code className="rounded bg-slate-100 px-1 font-mono">{requestId}</code>。
      </p>
      <p className="mt-1.5 text-[11px] leading-5 text-slate-400">
        可能原因：网站还未发布、已被下线，或该路径不存在。这里不会展示任何替代内容。
      </p>
      <Link
        href="/"
        className="mt-5 inline-flex h-9 items-center rounded-lg bg-brand-600 px-4 text-[12px] text-white"
      >
        返回 GCOS 首页
      </Link>
    </div>
  );
}
