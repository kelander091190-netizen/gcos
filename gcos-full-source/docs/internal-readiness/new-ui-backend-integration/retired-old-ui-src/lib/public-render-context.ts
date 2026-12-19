/**
 * W1-C — pure mapping from the filtered PUBLIC API payload to the render
 * context consumed by the W1-B BlockRenderer. Kept DOM-free so it can be unit
 * tested in Node; the actual DOM rendering is validated in a real browser.
 *
 * Security invariants enforced here:
 *  - Only file IDs present in `image_ids` (server-qualified) get a URL, and that
 *    URL is a same-origin authorized proxy path — never a raw MinIO/object path.
 *  - Only real products from the server payload enter the product map; the
 *    renderer reads prices from there, never from block props.
 *  - Incomplete/unknown pages or blocks are skipped, never crash the view.
 */
import type { RenderProduct } from '../components/website-editor/block-renderer';
import type { Block } from './website-blocks';
import type { PublicProduct, PublicWebsite } from './public-website-api';
import { publicImageUrl } from './public-website-api';

export interface PublicRenderContext {
  /** Public store slug from the published website; never the website slug. */
  storeSlug?: string;
  products: Map<string, RenderProduct>;
  imageUrl: (fileId: string) => string | undefined;
  fileValid: (fileId: string) => boolean;
}

export function buildPublicRenderContext(site: PublicWebsite, slug: string): PublicRenderContext {
  const qualified = new Set<string>(Array.isArray(site.image_ids) ? site.image_ids : []);
  const products = new Map<string, RenderProduct>();
  for (const p of (site.products ?? []) as PublicProduct[]) {
    if (!p || typeof p.id !== 'string' || p.status !== 'active') continue;
    products.set(p.id, {
      id: p.id,
      name: typeof p.name === 'string' ? p.name : '',
      amount_minor: Number(p.amount_minor) || 0,
      pricing_currency: typeof p.pricing_currency === 'string' ? p.pricing_currency : 'USD',
      status: p.status,
      cover_file_id: typeof p.cover_file_id === 'string' ? p.cover_file_id : null,
    });
  }
  return {
    storeSlug: typeof site.store_slug === 'string' && site.store_slug ? site.store_slug : undefined,
    products,
    imageUrl: (fileId) => (qualified.has(fileId) ? publicImageUrl(slug, fileId) : undefined),
    fileValid: (fileId) => qualified.has(fileId),
  };
}

/** Flatten published pages into the ordered block list the renderer consumes. */
export function flattenPublicBlocks(site: PublicWebsite): Block[] {
  if (!site || !Array.isArray(site.pages)) return [];
  const blocks: Block[] = [];
  for (const page of site.pages) {
    if (!page || !Array.isArray(page.blocks)) continue;
    for (const block of page.blocks) {
      if (block && typeof block === 'object' && typeof block.type === 'string') blocks.push(block);
    }
  }
  return blocks;
}
