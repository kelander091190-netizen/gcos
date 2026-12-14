import type { MetadataRoute } from 'next';

import { buildSitemapXml, resolveSiteOrigin, sitemapMetadata } from '@/lib/seo/static-seo';

/**
 * sitemap.xml 生成器。
 * - 默认导出：Next.js App Router metadata route（服务 /sitemap.xml）。
 * - 命名 GET：直接可测的 handler，返回 application/xml；与默认导出共用同一事实来源。
 * 只列可确证的静态公开路由；动态店铺/站点因无后端 list 端点而不虚构 URL（见 static-seo.ts 的 DYNAMIC_SITEMAP_NOTE）。
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapMetadata(resolveSiteOrigin());
}

export function GET(): Response {
  return new Response(buildSitemapXml(resolveSiteOrigin()), {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=3600',
    },
  });
}
