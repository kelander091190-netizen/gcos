import type { BlockNode } from './block-registry';
import type { SiteSettings } from './site-settings';

/**
 * GCOS Website Builder W1-C — PUBLIC read DTOs.
 *
 * These views are the COMPLETE, minimal public boundary of a published site.
 * They deliberately EXCLUDE: tenant_id, website_id, release_id, version_id,
 * page_id, note, internal DB fields, payment config, merchant private data and
 * any MinIO/object-store path. Image references are opaque file IDs that the
 * browser resolves ONLY through the authorized public image proxy.
 */

export interface PublicProductView {
  id: string;
  name: string;
  /** Real, authoritative price from the product table (integer minor units). */
  amount_minor: number;
  pricing_currency: string;
  /** Always 'active' — non-active products are never returned. */
  status: 'active';
  /** Opaque file ID (not an object path), null when no cover. */
  cover_file_id: string | null;
  /** ISO-4217 minor-unit exponent (null when the currency is unusable). */
  currency_exponent: number | null;
  /** Unified display string ('$299.00'); null when it cannot be built. */
  display_amount: string | null;
  /** 'OK' or the MoneyIssue code; never a fabricated amount. */
  amount_status: string;
}

export interface PublicPageView {
  slug: string;
  title: string | null;
  is_home: boolean;
  blocks: BlockNode[];
}

export interface PublicWebsiteView {
  slug: string;
  /** Public store slug resolved from the published website's own store. */
  store_slug: string;
  name: string;
  theme: Record<string, string>;
  pages: PublicPageView[];
  products: PublicProductView[];
  /** Opaque file IDs that are referenced by the release AND currently qualified. */
  image_ids: string[];
  /**
   * SEO/social metadata frozen into the CURRENT published release. Optional so
   * legacy releases (no settings snapshot) stay backward compatible.
   */
  settings?: Omit<SiteSettings, 'pageOrder'>;
}
