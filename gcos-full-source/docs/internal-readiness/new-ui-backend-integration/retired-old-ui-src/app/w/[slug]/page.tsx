import type { Metadata } from 'next';

/**
 * GCOS Website Builder — PUBLIC website home `/w/{slug}`.
 *
 * SERVER component (Next.js App Router): data is fetched through the NestJS
 * public read service with cache:no-store, so the initial HTML already carries
 * published-release content AND SSR metadata. No client-side document.head
 * writes, no static/mock data, no internal ids or draft fields.
 */
import { fetchPublishedWebsite, getRequestOrigin } from '../../../lib/public-website-server';
import { buildPublicMetadata } from '../../../lib/public-website-metadata';
import { PublicWebsiteView } from './public-website-view';
import { PublicUnavailable } from './public-unavailable';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const site = await fetchPublishedWebsite(slug);
  return buildPublicMetadata(site, slug, await getRequestOrigin());
}

export default async function PublicWebsitePage({ params }: Props) {
  const { slug } = await params;
  const site = await fetchPublishedWebsite(slug);
  if (!site) return <PublicUnavailable />;
  return <PublicWebsiteView site={site} slug={slug} />;
}
