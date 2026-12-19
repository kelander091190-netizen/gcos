import type { Metadata } from 'next';
import { publicImageUrl, type PublicPage, type PublicWebsite } from './public-website-api';

/**
 * Pure metadata builder for the published public site. `origin` is supplied by
 * the server page so this function is unit-testable without Next.js headers.
 * Only published-release settings are used; no draft field is ever read.
 */
export function buildPublicMetadata(
  site: PublicWebsite | null,
  slug: string,
  origin: string,
  page?: PublicPage | null,
): Metadata {
  if (!site) {
    return { title: '网站暂不可用', robots: { index: false, follow: false } };
  }
  const settings = site.settings;
  const title = page?.title || settings?.seoTitle || site.name || slug;
  const description = settings?.seoDescription || '';
  const absolute = (path: string) => `${origin.replace(/\/+$/, '')}${path}`;
  const ogImages = settings?.ogImage
    ? [{ url: absolute(publicImageUrl(slug, settings.ogImage)) }]
    : undefined;
  const icon = settings?.favicon ? absolute(publicImageUrl(slug, settings.favicon)) : undefined;
  const path = page ? `/w/${slug}/${encodeURIComponent(page.slug)}` : `/w/${slug}`;

  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title,
      description,
      type: 'website',
      siteName: site.name,
      images: ogImages,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: ogImages?.map((i) => i.url),
    },
    icons: icon ? { icon } : undefined,
    robots: { index: true, follow: true },
  };
}
