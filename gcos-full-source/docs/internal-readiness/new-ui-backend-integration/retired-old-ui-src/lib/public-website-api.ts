/**
 * GCOS Website Builder W1-C — PUBLIC website API client.
 *
 * Anonymous by design: NO credentials, NO session, NO tenant id. Every call is
 * same-origin /api/v1 (proxied to the single NestJS business API) and uses
 * no-store so Unpublish / Rollback are reflected immediately. The browser
 * never receives internal ids, draft data, private paths or MinIO endpoints.
 */
import type { ApiResult } from './auth-api';
import type { Block } from './website-blocks';
import type { ThemeTokens } from './website-api';

export interface PublicProduct {
  id: string;
  name: string;
  amount_minor: number;
  pricing_currency: string;
  status: 'active';
  cover_file_id: string | null;
}

export interface PublicPage {
  slug: string;
  title: string | null;
  is_home: boolean;
  blocks: Block[];
}

/** SEO/social metadata frozen into the PUBLISHED release (never draft). */
export interface PublicSiteSettings {
  seoTitle: string | null;
  seoDescription: string | null;
  /** Opaque file id, resolved only through the authorized public image proxy. */
  ogImage: string | null;
  favicon: string | null;
  socialLinks: Array<{ platform: string; url: string; label?: string }>;
  themePreset: string | null;
}

export interface PublicWebsite {
  slug: string;
  /** Public store slug resolved server-side from the published website. */
  store_slug?: string;
  name: string;
  theme: ThemeTokens;
  pages: PublicPage[];
  products: PublicProduct[];
  image_ids: string[];
  /** Optional for legacy releases published before W2. */
  settings?: PublicSiteSettings;
}

/** Fetch a published website anonymously. Fail-closed errors are surfaced by the caller. */
export function getPublicWebsite(slug: string): Promise<ApiResult<PublicWebsite>> {
  return fetch(`/api/v1/public/websites/${encodeURIComponent(slug)}`, {
    credentials: 'omit',
    cache: 'no-store',
    headers: { accept: 'application/json' },
  }).then((res) => res.json() as Promise<ApiResult<PublicWebsite>>);
}

/**
 * Authorized image URL. Opaque file id -> same-origin proxy path. The server
 * re-authorizes on every request; a stale/invalid id returns 404 (broken img),
 * never a private object-store URL.
 */
export function publicImageUrl(slug: string, fileId: string): string {
  return `/api/v1/public/websites/${encodeURIComponent(slug)}/images/${encodeURIComponent(fileId)}`;
}
