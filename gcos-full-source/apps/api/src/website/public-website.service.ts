import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { S3_CLIENT, S3_BUCKET } from '../files/minio.module';
import { apiError } from '../common/api-error';
import { moneyViewFields } from '../common/money-view';
import { BlockNode, validateBlocks } from './block-registry';
import { parseReleaseSnapshot, SiteSettings } from './site-settings';
import { PublicPageView, PublicProductView, PublicWebsiteView } from './public-website.dto';

/**
 * GCOS Website Builder W1-C — PublicWebsiteService.
 *
 * TRUST MODEL (mirrors the already-approved public storefront pattern):
 *  1. The public entry is `public_website_index`: a NO-RLS, public-metadata-only
 *     table maintained atomically by a SECURITY DEFINDER trigger. It holds only
 *     slug + ids + current_release_id + is_public. A plain pool lookup on it is
 *     safe and exposes no row content.
 *  2. tenantId is resolved FROM THE INDEX (never accepted from the client).
 *  3. ALL business reads then run through `withTenant(pool, { tenantId })` so
 *     RLS FORCE is bound via SET LOCAL. No superuser / no BYPASSRLS / no widening
 *     of grants on product, file_object or any other business table.
 *  4. Only the CURRENT release is read, verified to belong to this exact
 *     website + tenant, and only its IMMUTABLE version snapshots are rendered.
 *     Draft blocks are never queried. A missing/invalid release => fail-closed.
 *  5. Prices come from the real product table (active, correct store), never
 *     from block props. Images are opaque IDs; bytes are served only through
 *     the authorized proxy after a FRESH per-request qualification check.
 */

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** Image content types allowed through the public proxy (no SVG: script risk). */
function isPublicImageContentType(ct: unknown): boolean {
  return typeof ct === 'string' && /^image\/(png|jpeg|jpg|gif|webp|avif|bmp)$/i.test(ct);
}

interface QualifiedFile {
  objectKey: string;
  versionId: string;
  contentType: string;
}

interface ResolvedPublic {
  tenantId: string;
  websiteId: string;
  storeId: string;
  storeSlug: string;
  name: string;
  theme: Record<string, string>;
  settings: SiteSettings;
  pages: PublicPageView[];
  products: PublicProductView[];
  /** fileId -> qualified object ref; populated only with currently-valid files. */
  qualifiedFiles: Map<string, QualifiedFile>;
}

@Injectable()
export class PublicWebsiteService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    @Inject(S3_BUCKET) private readonly bucket: string,
  ) {}

  /** Uniform, non-enumerable public failure: missing / unpublished / invalid all look identical. */
  private notPublic(): NotFoundException {
    return new NotFoundException(
      JSON.stringify(apiError('WEBSITE_NOT_FOUND', 'Website is not available', 'slug')),
    );
  }

  /**
   * Defensive re-validation of published block snapshots. The W1-A publish
   * pipeline already validated + normalized these blocks; we re-apply the same
   * backend authority at render time so that a tampered/incomplete/unknown
   * block is SKIPPED rather than crashing the public site or emitting unsafe
   * props. Collects only REAL product/file references from valid blocks.
   */
  private sanitizeBlocks(raw: unknown): {
    blocks: BlockNode[];
    productIds: Set<string>;
    fileIds: Set<string>;
  } {
    const blocks: BlockNode[] = [];
    const productIds = new Set<string>();
    const fileIds = new Set<string>();
    if (!Array.isArray(raw)) return { blocks, productIds, fileIds };
    for (const node of raw) {
      try {
        const result = validateBlocks([node]);
        blocks.push(...result.blocks);
        for (const ref of result.productRefs) productIds.add(ref.productId);
        for (const ref of result.fileRefs) fileIds.add(ref.fileId);
      } catch {
        // Unknown / invalid / unsafe block => safely skip this node only.
        continue;
      }
    }
    return { blocks, productIds, fileIds };
  }

  /**
   * Resolve a slug to a fully authorized, filtered public view. Every call
   * re-checks publish status, release ownership, product validity and file
   * qualification — there is no cached trust.
   */
  private async resolvePublished(slug: string): Promise<ResolvedPublic> {
    if (typeof slug !== 'string' || slug.length < 3 || slug.length > 40 || !SLUG_RE.test(slug)) {
      throw this.notPublic();
    }

    // (1) Public, no-RLS index lookup — the ONLY anonymous entry point.
    const idx = await this.pool.query(
      `SELECT website_id, tenant_id, current_release_id, is_public
         FROM public_website_index WHERE slug = $1`,
      [slug],
    );
    if ((idx.rowCount ?? 0) === 0) throw this.notPublic();
    const head = idx.rows[0];
    if (!head.is_public || !head.current_release_id) throw this.notPublic();

    const tenantId = head.tenant_id as string;
    const websiteId = head.website_id as string;
    const releaseId = head.current_release_id as string;
    if (!ULID_RE.test(tenantId) || !ULID_RE.test(websiteId) || !ULID_RE.test(releaseId)) {
      throw this.notPublic();
    }

    // (2) Suspended/closed merchants are not publicly visible (MVP-04.1).
    const active = await this.pool.query(`SELECT gcos_tenant_is_active($1) AS active`, [tenantId]);
    if (!active.rows[0]?.active) throw this.notPublic();

    // (3) Everything below runs under RLS FORCE for the resolved tenant.
    return withTenant(this.pool, { tenantId }, async (client) => {
      const site = await client.query(
        `SELECT w.name, w.store_id, s.slug AS store_slug
           FROM website w
           JOIN store s
             ON s.id = w.store_id AND s.tenant_id = w.tenant_id AND s.deleted_at IS NULL
          WHERE w.id = $1 AND w.tenant_id = $2
            AND w.deleted_at IS NULL AND w.status = 'published'`,
        [websiteId, tenantId],
      );
      if ((site.rowCount ?? 0) === 0 || !site.rows[0].store_slug) throw this.notPublic();
      const storeId = site.rows[0].store_id as string;
      const storeSlug = site.rows[0].store_slug as string;
      const name = site.rows[0].name as string;

      // Release MUST be the current pointer, belong to this website+tenant,
      // and be immutable. No draft, no guessed id, no cross-tenant release.
      const rel = await client.query(
        `SELECT pages, theme_snapshot FROM website_release
          WHERE id = $1 AND website_id = $2 AND tenant_id = $3 AND immutable = TRUE`,
        [releaseId, websiteId, tenantId],
      );
      if ((rel.rowCount ?? 0) === 0) throw this.notPublic();

      const releasePages = rel.rows[0].pages;
      if (!Array.isArray(releasePages) || releasePages.length === 0) {
        throw this.notPublic();
      }

      // ONLY the immutable release snapshot is read here — never draft state.
      // A tampered settings blob is parsed fail-safe, never exposed raw.
      const { theme, settings } = parseReleaseSnapshot(rel.rows[0].theme_snapshot);

      // Read each immutable version snapshot and confirm its page_id matches
      // the release manifest (defense in depth against tampered JSONB).
      const productIds = new Set<string>();
      const fileIds = new Set<string>();
      const pages: PublicPageView[] = [];
      const pageMeta = new Map<string, { slug: string; title: string | null; is_home: boolean }>();

      const versionIds: string[] = [];
      const pageIds: string[] = [];
      for (const entry of releasePages) {
        if (
          typeof entry !== 'object' ||
          entry === null ||
          typeof entry.version_id !== 'string' ||
          typeof entry.page_id !== 'string' ||
          !ULID_RE.test(entry.version_id) ||
          !ULID_RE.test(entry.page_id)
        ) {
          throw this.notPublic();
        }
        versionIds.push(entry.version_id);
        pageIds.push(entry.page_id);
      }

      if (versionIds.length) {
        const vres = await client.query(
          `SELECT id, page_id, blocks FROM website_version
            WHERE id = ANY($1::char(26)[]) AND website_id = $2 AND tenant_id = $3 AND immutable = TRUE`,
          [versionIds, websiteId, tenantId],
        );
        const versionByPage = new Map<string, BlockNode[]>();
        for (const v of vres.rows) {
          versionByPage.set(v.page_id as string, v.blocks as BlockNode[]);
        }
        // Every manifest entry must resolve to a version of its own page.
        if (versionByPage.size !== new Set(pageIds).size) throw this.notPublic();

        const pres = await client.query(
          `SELECT id, slug, title, is_home FROM website_page
            WHERE id = ANY($1::char(26)[]) AND website_id = $2 AND tenant_id = $3 AND deleted_at IS NULL`,
          [pageIds, websiteId, tenantId],
        );
        for (const p of pres.rows) {
          pageMeta.set(p.id as string, {
            slug: p.slug as string,
            title: (p.title as string | null) ?? null,
            is_home: Boolean(p.is_home),
          });
        }
        if (pageMeta.size !== new Set(pageIds).size) throw this.notPublic();

        for (const entry of releasePages) {
          const meta = pageMeta.get(entry.page_id)!;
          const clean = this.sanitizeBlocks(versionByPage.get(entry.page_id));
          for (const id of clean.productIds) productIds.add(id);
          for (const id of clean.fileIds) fileIds.add(id);
          pages.push({
            slug: meta.slug,
            title: meta.title,
            is_home: meta.is_home,
            blocks: clean.blocks,
          });
        }
      }

      // (4) REAL products only: correct tenant + store + active. Prices are the
      // authoritative product values; no editor price is ever stored/trusted.
      const products: PublicProductView[] = [];
      if (productIds.size) {
        const pres = await client.query(
          `SELECT id, name, amount_minor, pricing_currency, status, cover_file_id
             FROM product
            WHERE id = ANY($1::char(26)[]) AND tenant_id = $2 AND store_id = $3 AND status = 'active'`,
          [[...productIds], tenantId, storeId],
        );
        for (const p of pres.rows) {
          products.push({
            id: p.id as string,
            name: p.name as string,
            amount_minor: Number(p.amount_minor),
            pricing_currency: p.pricing_currency as string,
            ...moneyViewFields(Number(p.amount_minor), p.pricing_currency),
            status: 'active',
            cover_file_id: (p.cover_file_id as string | null) ?? null,
          });
        }
        // Product covers referenced in real data are also image candidates.
        for (const p of products) if (p.cover_file_id) fileIds.add(p.cover_file_id);
      }

      // (5) File qualification: tenant-owned + available + scan clean + verified
      // final object. pending/blocked/infected/non-final files are never exposed.
      const qualifiedFiles = new Map<string, QualifiedFile>();
      if (fileIds.size) {
        const fres = await client.query(
          `SELECT id, content_type, final_object_key, final_version_id
             FROM file_object
            WHERE id = ANY($1::char(26)[]) AND tenant_id = $2
              AND status = 'available' AND scan_status = 'clean'
              AND final_object_key IS NOT NULL AND final_version_id IS NOT NULL`,
          [[...fileIds], tenantId],
        );
        for (const f of fres.rows) {
          if (!isPublicImageContentType(f.content_type)) continue;
          qualifiedFiles.set(f.id as string, {
            objectKey: f.final_object_key as string,
            versionId: f.final_version_id as string,
            contentType: f.content_type as string,
          });
        }
      }

      return {
        tenantId,
        websiteId,
        storeId,
        storeSlug,
        name,
        theme,
        settings,
        pages,
        products,
        qualifiedFiles,
      };
    });
  }

  /** Public website data (JSON envelope applied by the controller). */
  async getPublicWebsite(slug: string): Promise<PublicWebsiteView> {
    const r = await this.resolvePublished(slug);
    // pageOrder contains site-local page ids: never expose internal ids publicly.
    const publicSettings = {
      seoTitle: r.settings.seoTitle,
      seoDescription: r.settings.seoDescription,
      ogImage: r.settings.ogImage,
      favicon: r.settings.favicon,
      socialLinks: r.settings.socialLinks,
      themePreset: r.settings.themePreset,
    };
    return {
      slug,
      store_slug: r.storeSlug,
      name: r.name,
      theme: r.theme,
      pages: r.pages,
      products: r.products,
      image_ids: [...r.qualifiedFiles.keys()],
      settings: publicSettings,
    };
  }

  /**
   * Authorize ONE image for the public proxy. Re-resolves the whole published
   * site on every call, then confirms the file is (a) referenced by the current
   * release or a real product cover, and (b) currently qualified. A valid URL
   * therefore cannot bypass a status change: unpublish / downgrade / rescan
   * takes effect on the very next request.
   */
  async resolvePublicImage(
    slug: string,
    fileId: string,
  ): Promise<{ stream: Readable; contentType: string }> {
    if (typeof fileId !== 'string' || !ULID_RE.test(fileId)) throw this.notPublic();
    const r = await this.resolvePublished(slug);
    const file = r.qualifiedFiles.get(fileId);
    if (!file) throw this.notPublic();

    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: file.objectKey,
      VersionId: file.versionId,
    });
    const object = await this.s3.send(command);
    if (!object.Body) throw this.notPublic();
    return { stream: object.Body as Readable, contentType: file.contentType };
  }
}
