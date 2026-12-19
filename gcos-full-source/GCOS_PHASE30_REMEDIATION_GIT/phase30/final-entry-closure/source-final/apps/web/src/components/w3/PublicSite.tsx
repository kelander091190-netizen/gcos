import Link from 'next/link';
import { Globe, TriangleAlert } from 'lucide-react';

import { API_BASE } from '@/lib/api-client';
import { fillPath } from '@/lib/api-endpoints';
import { API_PATHS } from '@/lib/api-endpoints';
import { DEMO_FILE_MAP, DEMO_PAGES, DEMO_PRODUCT_MAP, DEMO_SITE, DEMO_THEME } from '@/lib/w3/demo';
import {
  SiteRenderer,
  commerceEntryHref,
  formatMoney,
  type RenderContext,
  type SiteProduct,
} from '@/lib/w3/render';
import type { PublicProductRaw } from '@/lib/w3/api';
import type { BlockNode, Device } from '@/lib/w3/types';

export interface PublicSiteData {
  slug: string;
  title: string;
  pages: Array<{ slug: string; title: string; isHome: boolean; blocks: BlockNode[] }>;
  theme: Record<string, string>;
  source: 'live' | 'demo';
  storeSlug?: string;
  /**
   * 服务端返回的真实商品投影。
   * undefined = 接口没有返回商品字段，渲染层必须标记为「商品数据源不可用」；
   * [] = 接口正常返回但该站点没有任何可展示商品。两者语义不同，不能混同。
   */
  rawProducts?: PublicProductRaw[];
  /** 已通过安全校验的图片 id 白名单；商品主图必须在白名单内才允许渲染。 */
  imageIds?: string[];
}

/**
 * 站点真实的商业入口路径（实现见 lib/w3/render.tsx，公开站与预览共用）。
 */
export { commerceEntryHref };

/**
 * 把服务端商品投影映射成渲染器需要的 SiteProduct。
 *
 * 严格边界：
 *   - 名称、价格、状态全部来自服务端；前端不生成、不补全、不推断；
 *   - 价格只做单位换算与排版（formatMoney），任何不合法输入 → 不填 priceLabel，
 *     由渲染器显示「价格待商品系统返回」；
 *   - 主图必须在服务端给出的已校验图片白名单内，否则不渲染图片（fail-closed），
 *     避免把未通过扫描或不属于本租户的文件地址暴露给访客。
 */
export function mapPublicProducts(
  rawProducts: PublicProductRaw[],
  imageIds: string[] | undefined,
  fileUrl: (fileId: string) => string | null,
): Record<string, SiteProduct | undefined> {
  const allowed = imageIds ? new Set(imageIds) : null;
  const out: Record<string, SiteProduct | undefined> = {};
  for (const raw of rawProducts) {
    const priceLabel =
      raw.amountMinor === null ? undefined : formatMoney(raw.amountMinor, raw.pricingCurrency);
    const cover =
      raw.coverFileId && allowed && allowed.has(raw.coverFileId) ? fileUrl(raw.coverFileId) : null;
    out[raw.id] = {
      id: raw.id,
      title: raw.name,
      ...(priceLabel ? { priceLabel } : {}),
      ...(cover ? { imageUrl: cover } : {}),
      ...(raw.status ? { status: raw.status } : {}),
    };
  }
  return out;
}

/**
 * 公开站渲染。与编辑器画布、预览共用同一个 SiteRenderer，
 * 因此「编辑器里看到的」和「访客看到的」不会出现两套渲染逻辑。
 */
export function PublicSiteView({
  data,
  pageSlug,
  fileUrl,
  products,
  device = 'desktop',
}: {
  data: PublicSiteData;
  pageSlug?: string;
  fileUrl: (fileId: string) => string | null;
  products?: Record<string, SiteProduct | undefined>;
  device?: Device;
}) {
  const page =
    data.pages.find((p) => (pageSlug ? p.slug === pageSlug : p.isHome)) ??
    (pageSlug ? data.pages.find((p) => p.slug === pageSlug) : data.pages[0]);

  if (!page) {
    return (
      <div className="mx-auto max-w-md px-6 py-24 text-center">
        <TriangleAlert className="mx-auto h-6 w-6 text-amber-500" />
        <h1 className="mt-3 text-[16px] font-semibold text-ink">页面不存在</h1>
        <p className="mt-2 text-[12px] leading-6 text-slate-500">
          该网站没有路径为 <code className="font-mono">/{pageSlug}</code> 的页面。
        </p>
        <Link
          href={`/w/${data.slug}`}
          className="mt-4 inline-flex h-9 items-center rounded-lg bg-brand-600 px-3 text-[12px] text-white"
        >
          回到首页
        </Link>
      </div>
    );
  }

  const isDemo = data.source === 'demo';
  // 真实站点：只有服务端确实返回了商品数组才敢标 live。
  // 接口没返回 products 字段时必须标 unavailable，否则会把「整条链路断了」
  // 伪装成「数据正常、只是没有商品」。
  const productDataPresent = isDemo || Array.isArray(data.rawProducts);
  const resolvedProducts =
    products ??
    (isDemo
      ? {}
      : Array.isArray(data.rawProducts)
        ? mapPublicProducts(data.rawProducts, data.imageIds, fileUrl)
        : {});
  const entryHref = commerceEntryHref(data.storeSlug);

  const ctx: RenderContext = {
    mode: 'public',
    device,
    theme: data.theme,
    products: resolvedProducts,
    productSource: isDemo ? 'demo' : productDataPresent ? 'live' : 'unavailable',
    imageUrl: fileUrl,
    productHref: entryHref,
    checkoutHref: entryHref,
    interactiveLinks: true,
  };

  return (
    <>
      {data.source === 'demo' ? (
        <div className="flex items-center justify-center gap-2 bg-amber-50 px-4 py-1.5 text-[11px] text-amber-800">
          <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[9px] font-semibold">
            演示站点
          </span>
          未连接建站后端，以下内容是本地演示数据，不代表任何商户的真实网站。
        </div>
      ) : null}
      <SiteRenderer blocks={page.blocks} ctx={ctx} />
      {data.pages.length > 1 ? (
        <div className="flex flex-wrap items-center justify-center gap-3 border-t border-slate-200 px-4 py-4">
          {data.pages.map((p) => (
            <Link
              key={p.slug}
              href={p.slug ? `/w/${data.slug}/${p.slug}` : `/w/${data.slug}`}
              className="text-[11px] text-slate-500 hover:text-ink"
            >
              {p.title}
            </Link>
          ))}
        </div>
      ) : null}
      <div className="flex items-center justify-center gap-1.5 pb-5 text-[10px] text-slate-400">
        <Globe className="h-3 w-3" /> Powered by GCOS W3
      </div>
    </>
  );
}

/** 公开站图片地址：走契约里的 public images 端点。 */
export function publicImageUrl(slug: string) {
  return (fileId: string): string | null => {
    if (!fileId) return null;
    return `${API_BASE}${fillPath(API_PATHS.website.public_websites_slug_images_fileId_get, { slug, fileId })}`;
  };
}

export function demoData(): PublicSiteData {
  return {
    slug: DEMO_SITE.slug,
    title: DEMO_SITE.name,
    pages: DEMO_PAGES.map((p) => ({
      slug: p.slug,
      title: p.title,
      isHome: p.isHome,
      blocks: p.blocks,
    })),
    theme: DEMO_THEME as Record<string, string>,
    source: 'demo',
  };
}

export function demoFileUrl(fileId: string): string | null {
  return DEMO_FILE_MAP[fileId] ?? null;
}

export function demoProducts(): Record<string, SiteProduct | undefined> {
  return DEMO_PRODUCT_MAP;
}
