import type { MetadataRoute } from 'next';

import { buildRobotsTxt, resolveSiteOrigin, robotsMetadata } from '@/lib/seo/static-seo';

/**
 * robots.txt 生成器。
 * - 默认导出：Next.js App Router metadata route（服务 /robots.txt）。
 * - 命名 GET：直接可测的 handler，返回 text/plain；与默认导出共用同一事实来源。
 * base URL 未配置时输出显式 NOT_CONFIGURED 占位，绝不冒充正式域名。
 */
export default function robots(): MetadataRoute.Robots {
  return robotsMetadata(resolveSiteOrigin());
}

export function GET(): Response {
  return new Response(buildRobotsTxt(resolveSiteOrigin()), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=3600',
    },
  });
}
