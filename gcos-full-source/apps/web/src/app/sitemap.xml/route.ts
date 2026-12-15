import { buildSitemapXml, resolveSiteOrigin } from '@/lib/seo/static-seo';

/**
 * /sitemap.xml 路由处理器（App Router Route Handler）。
 *
 * 为什么不用 metadata 约定文件 app/sitemap.ts：
 * Next 15 的 metadata route loader 会为 sitemap.ts 自动注入 `export async function GET(_, ctx)`，
 * 与文件内手写的命名 `GET` 冲突（Production build 报 `Duplicate export 'GET'`）。
 * 改为纯 Route Handler 后：
 * - 输出的仍是 static-seo.ts 的唯一事实来源 buildSitemapXml()（只列可确证的静态公开路由）；
 * - 未配置 base URL 时显式输出 NOT_CONFIGURED 警告，不冒充正式域名；
 * - 动态店铺/站点因无后端 list 端点不虚构 URL（DYNAMIC_SITEMAP_NOTE 原样保留）。
 */
export const dynamic = 'force-static';

export function GET(): Response {
  return new Response(buildSitemapXml(resolveSiteOrigin()), {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=3600',
    },
  });
}
