import { buildRobotsTxt, resolveSiteOrigin } from '@/lib/seo/static-seo';

/**
 * /robots.txt 路由处理器（App Router Route Handler）。
 *
 * 为什么不用 metadata 约定文件 app/robots.ts：
 * Next 15 的 metadata route loader 会为 robots.ts / sitemap.ts 自动注入 `export async function GET()`，
 * 与文件内手写的命名 `GET` 冲突（Production build 报 `Duplicate export 'GET'`）。
 * 改为纯 Route Handler 后：
 * - 输出的仍是 static-seo.ts 的唯一事实来源 buildRobotsTxt()（含未配置 base URL 时的 NOT_CONFIGURED 显式警告）；
 * - GET 可被单测直接导入验证；
 * - 不虚构任何动态店铺 URL，不引入新的 base URL 来源。
 */
export const dynamic = 'force-static';

export function GET(): Response {
  return new Response(buildRobotsTxt(resolveSiteOrigin()), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=3600',
    },
  });
}
