import type { Metadata } from 'next';

/**
 * W2 — per-page public route `/w/{slug}/{pageSlug}`. Both the page body and its
 * metadata come from the SAME server-side published-release read. An unknown
 * page slug degrades to a uniform calm state (fail-closed, no draft fallback).
 */
import { fetchPublishedWebsite, getRequestOrigin } from '../../../../lib/public-website-server';
import { buildPublicMetadata } from '../../../../lib/public-website-metadata';
import { PublicWebsiteView } from '../public-website-view';
import { PublicUnavailable } from '../public-unavailable';

type Props = { params: Promise<{ slug: string; pageSlug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, pageSlug } = await params;
  const site = await fetchPublishedWebsite(slug);
  const page = site?.pages.find((p) => p.slug === pageSlug) ?? null;
  return buildPublicMetadata(site, slug, await getRequestOrigin(), page);
}

export default async function PublicWebsitePageRoute({ params }: Props) {
  const { slug, pageSlug } = await params;
  const site = await fetchPublishedWebsite(slug);
  const page = site?.pages.find((p) => p.slug === pageSlug) ?? null;
  if (!site || !page) return <PublicUnavailable label="页面暂不可用" />;
  return <PublicWebsiteView site={site} slug={slug} activeSlug={pageSlug} />;
}
