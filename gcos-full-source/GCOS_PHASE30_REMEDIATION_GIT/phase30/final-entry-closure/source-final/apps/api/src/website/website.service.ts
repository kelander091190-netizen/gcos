import {
  Inject,
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { newUlid } from '@gcos/shared';
import { apiError } from '../common/api-error';
import {
  CreatePageDto,
  CreateWebsiteDto,
  PublishDto,
  PublishResultView,
  RenamePageDto,
  ReorderPagesDto,
  SiteSettingsView,
  SiteTemplateView,
  UpdateDraftDto,
  UpdateSettingsDto,
  UpdateWebsiteDto,
  WebsitePageView,
  WebsitePublishView,
  WebsiteReleaseView,
  WebsiteView,
} from './website.dto';
import {
  validateBlocks,
  validateThemeTokens,
  BlockValidationResult,
  ProductReference,
} from './block-registry';
import {
  EMPTY_SITE_SETTINGS,
  SITE_SETTINGS_THEME_NAME,
  SITE_THEME_NAME,
  SiteSettings,
  SiteTemplate,
  buildReleaseSnapshot,
  hasSiteSettings,
  orderPages,
  validateSiteSettings,
  validateTemplate,
} from './site-settings';

/**
 * GCOS Website Builder W1-A — WebsiteService.
 *
 * All access runs through withTenant(pool, {tenantId, userId}) so RLS FORCE is
 * bound via SET LOCAL; tenantId is ALWAYS the server-derived session value
 * passed by the controller (never a client field). Publish/unpublish/rollback
 * are single transactions: version snapshot -> release snapshot -> pointer
 * switch -> public index sync (the last via SECURITY DEFINER trigger). A failure
 * rolls the whole transaction back so the last valid release stays public.
 */

const RESERVED_SLUGS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'dashboard',
  'login',
  'register',
  'logout',
  'settings',
  'help',
  'support',
  'docs',
  'static',
  'assets',
  'checkout',
  'cart',
  'order',
  'orders',
  'product',
  'products',
  'store',
  'stores',
  'merchant',
  'platform',
  'gcos',
  'mail',
  'ftp',
  'cdn',
  'status',
  'w',
  'privacy',
  'terms',
  'legal',
  'about',
  'blog',
  'news',
]);

function assertSlugAllowed(slug: string): void {
  if (slug.length < 3 || slug.length > 40 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new BadRequestException(
      JSON.stringify(apiError('VALIDATION_ERROR', 'Slug must be lowercase ASCII 3-40', 'slug')),
    );
  }
  if (RESERVED_SLUGS.has(slug)) {
    throw new BadRequestException(
      JSON.stringify(apiError('VALIDATION_ERROR', 'Slug is reserved', 'slug')),
    );
  }
}

/** Page slugs are site-relative path segments (1-40 chars, no reserved list). */
function assertPageSlug(slug: string): void {
  if (slug.length < 1 || slug.length > 40 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new BadRequestException(
      JSON.stringify(
        apiError('VALIDATION_ERROR', 'Page slug must be lowercase ASCII 1-40', 'slug'),
      ),
    );
  }
}

function toWebsiteView(row: Record<string, unknown>): WebsiteView {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    store_id: row.store_id as string,
    name: row.name as string,
    slug: row.slug as string,
    status: row.status as string,
    created_at: new Date(row.created_at as Date).toISOString(),
    updated_at: new Date(row.updated_at as Date).toISOString(),
    // Only present when the caller selected it (see getMine). Absent means
    // "not resolved", which the frontend treats as fail-closed.
    ...('store_slug' in row ? { store_slug: (row.store_slug as string | null) ?? null } : {}),
  };
}

function toPageView(row: Record<string, unknown>): WebsitePageView {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    website_id: row.website_id as string,
    slug: row.slug as string,
    title: (row.title as string | null) ?? null,
    is_home: Boolean(row.is_home),
    draft_blocks: (row.draft_blocks as unknown[]) ?? [],
    created_at: new Date(row.created_at as Date).toISOString(),
    // P29-AD: JS Date.toISOString() truncates PG's microsecond timestamptz to
    // milliseconds, which made the CAS version baseline never match the stored
    // value. Concurrency-fed queries supply updated_at_iso (microsecond via
    // to_char) and it takes precedence here.
    updated_at:
      (row.updated_at_iso as string | undefined) ?? new Date(row.updated_at as Date).toISOString(),
  };
}

/**
 * P29-FR-002: microsecond-precision UTC ISO rendering of timestamptz for CAS
 * tokens. `AT TIME ZONE 'UTC'` removes the DB session-timezone dependency:
 * the old form to_char(timestamptz, ...'Z') rendered the SESSION-local wall time
 * but labelled it 'Z', so two sessions with different timezones produced
 * different tokens for the same row and CAS silently broke. The rendered value
 * round-trips to the exact same timestamptz (no microsecond truncation).
 */
const UPDATED_AT_ISO_SQL = `to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at_iso`;

function toPublishView(row: Record<string, unknown>): WebsitePublishView {
  return {
    website_id: row.website_id as string,
    tenant_id: row.tenant_id as string,
    current_release_id: (row.current_release_id as string | null) ?? null,
    previous_release_id: (row.previous_release_id as string | null) ?? null,
    status: row.status as string,
    last_error: (row.last_error as string | null) ?? null,
    published_at: row.published_at ? new Date(row.published_at as Date).toISOString() : null,
    updated_at: new Date(row.updated_at as Date).toISOString(),
  };
}

function toReleaseView(row: Record<string, unknown>): WebsiteReleaseView {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    website_id: row.website_id as string,
    release_no: String(row.release_no),
    pages: (row.pages as Array<{ page_id: string; version_id: string }>) ?? [],
    theme_snapshot: (row.theme_snapshot as Record<string, string>) ?? {},
    note: (row.note as string | null) ?? null,
    created_at: new Date(row.created_at as Date).toISOString(),
  };
}

@Injectable()
export class WebsiteService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  /* --------------------------- Website --------------------------- */

  /** Get the current tenant's primary website (null if not created). */
  async getMine(userId: string, tenantId: string): Promise<WebsiteView | null> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT w.*, psi.slug AS store_slug
           FROM website w
           LEFT JOIN public_store_index psi
             ON psi.store_id = w.store_id
            AND psi.tenant_id = w.tenant_id
            AND psi.is_public = TRUE
          WHERE w.tenant_id = $1 AND w.deleted_at IS NULL
          LIMIT 1`,
        [tenantId],
      );
      return (r.rowCount ?? 0) === 0 ? null : toWebsiteView(r.rows[0]);
    });
  }

  /** Create one primary website bound to the tenant's active store (D-01). */
  async createWebsite(
    userId: string,
    tenantId: string,
    dto: CreateWebsiteDto,
  ): Promise<WebsiteView> {
    assertSlugAllowed(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const store = await client.query(
        `SELECT id FROM store WHERE tenant_id = $1 AND deleted_at IS NULL LIMIT 1`,
        [tenantId],
      );
      if ((store.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('ORDER_STORE_NOT_FOUND', 'An active store is required', 'store')),
        );
      }
      const storeId = store.rows[0].id as string;
      const siteId = newUlid();
      try {
        await client.query(
          `INSERT INTO website (id, tenant_id, store_id, name, slug, status)
           VALUES ($1,$2,$3,$4,$5,'draft')`,
          [siteId, tenantId, storeId, dto.name, dto.slug],
        );
        // Create the publish row immediately (unpublished) and the first home page.
        await client.query(
          `INSERT INTO website_publish (website_id, tenant_id, status)
           VALUES ($1,$2,'unpublished')`,
          [siteId, tenantId],
        );
        await client.query(
          `INSERT INTO website_page (id, tenant_id, website_id, slug, title, is_home)
           VALUES ($1,$2,$3,$4,$5,TRUE)`,
          [newUlid(), tenantId, siteId, dto.pageSlug ?? 'home', dto.pageTitle ?? dto.name],
        );
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(
              apiError('WEBSITE_SLUG_CONFLICT', 'Slug or primary website already exists', 'create'),
            ),
          );
        }
        throw error;
      }
      const r = await client.query(`SELECT * FROM website WHERE id=$1 AND tenant_id=$2`, [
        siteId,
        tenantId,
      ]);
      return toWebsiteView(r.rows[0]);
    });
  }

  /** Update name / slug of a website owned by the session tenant (RLS enforced). */
  async updateWebsite(
    userId: string,
    tenantId: string,
    id: string,
    dto: UpdateWebsiteDto,
  ): Promise<WebsiteView> {
    if (dto.slug !== undefined) assertSlugAllowed(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const cur = await client.query(
        `SELECT * FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [id, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) throw this.notFound('update');
      try {
        const r = await client.query(
          `UPDATE website SET name=$3, slug=$4, updated_at=now()
            WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
          [
            id,
            tenantId,
            dto.name ?? (cur.rows[0].name as string),
            dto.slug ?? (cur.rows[0].slug as string),
          ],
        );
        return toWebsiteView(r.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(apiError('WEBSITE_SLUG_CONFLICT', 'Slug is already in use', 'update')),
          );
        }
        throw error;
      }
    });
  }

  /** Get publish state for a website (RLS enforced). */
  async getPublish(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<WebsitePublishView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT * FROM website_publish WHERE website_id=$1 AND tenant_id=$2`,
        [websiteId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) throw this.notFound('getPublish');
      return toPublishView(r.rows[0]);
    });
  }

  /* --------------------------- Pages / Draft --------------------------- */

  async createPage(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: CreatePageDto,
  ): Promise<WebsitePageView> {
    assertPageSlug(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const site = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((site.rowCount ?? 0) === 0) throw this.notFound('createPage');
      const id = newUlid();
      try {
        const r = await client.query(
          `INSERT INTO website_page (id, tenant_id, website_id, slug, title, is_home)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [id, tenantId, websiteId, dto.slug, dto.title ?? null, dto.isHome ?? false],
        );
        return toPageView(r.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(apiError('VALIDATION_ERROR', 'Page slug already exists', 'createPage')),
          );
        }
        throw error;
      }
    });
  }

  async getPage(userId: string, tenantId: string, pageId: string): Promise<WebsitePageView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT *, ${UPDATED_AT_ISO_SQL}
          FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) throw this.notFound('getPage');
      const tokens = await this.readThemeTokens(client, tenantId, r.rows[0].website_id as string);
      return { ...toPageView(r.rows[0]), theme_tokens: tokens };
    });
  }

  /** List pages of a website (RLS enforced), home first, stable sort order. */
  async listPages(userId: string, tenantId: string, websiteId: string): Promise<WebsitePageView[]> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      // Explicit ownership check -> 404 (fail-closed) instead of an empty list.
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('listPages');
      const r = await client.query(
        `SELECT * FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      const settings = await this.readSettings(client, tenantId, websiteId);
      const tokens = await this.readThemeTokens(client, tenantId, websiteId);
      const ordered = orderPages(r.rows, settings.pageOrder);
      return ordered.map((row) => ({ ...toPageView(row), theme_tokens: tokens }));
    });
  }

  /** Read the website's pure theme tokens (settings row is name-separated). */
  private async readThemeTokens(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
  ): Promise<Record<string, string>> {
    const r = await client.query(
      `SELECT tokens FROM website_theme
        WHERE tenant_id=$1 AND website_id=$2 AND name=$3 LIMIT 1`,
      [tenantId, websiteId, SITE_THEME_NAME],
    );
    if ((r.rowCount ?? 0) === 0) return {};
    try {
      return validateThemeTokens(r.rows[0].tokens);
    } catch {
      return {};
    }
  }

  /** Read site settings from the dedicated website_theme row (fail-safe). */
  private async readSettings(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
  ): Promise<SiteSettings> {
    const r = await client.query(
      `SELECT tokens FROM website_theme
        WHERE tenant_id=$1 AND website_id=$2 AND name=$3 LIMIT 1`,
      [tenantId, websiteId, SITE_SETTINGS_THEME_NAME],
    );
    if ((r.rowCount ?? 0) === 0) return EMPTY_SITE_SETTINGS;
    try {
      return validateSiteSettings(r.rows[0].tokens);
    } catch {
      return EMPTY_SITE_SETTINGS;
    }
  }

  /** Persist (or clear) the dedicated settings row within an existing txn. */
  private async writeSettings(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
    settings: SiteSettings,
  ): Promise<void> {
    const row = await client.query(
      `SELECT id FROM website_theme
        WHERE tenant_id=$1 AND website_id=$2 AND name=$3 LIMIT 1`,
      [tenantId, websiteId, SITE_SETTINGS_THEME_NAME],
    );
    if (!hasSiteSettings(settings)) {
      if ((row.rowCount ?? 0) > 0) {
        await client.query(`DELETE FROM website_theme WHERE id=$1 AND tenant_id=$2`, [
          row.rows[0].id,
          tenantId,
        ]);
      }
      return;
    }
    if ((row.rowCount ?? 0) > 0) {
      await client.query(
        `UPDATE website_theme SET tokens=$3::jsonb, updated_at=now()
          WHERE id=$1 AND tenant_id=$2`,
        [row.rows[0].id, tenantId, JSON.stringify(settings)],
      );
    } else {
      await client.query(
        `INSERT INTO website_theme (id, tenant_id, website_id, name, tokens)
         VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [newUlid(), tenantId, websiteId, SITE_SETTINGS_THEME_NAME, JSON.stringify(settings)],
      );
    }
  }

  /* --------------------------- W2 multi-page --------------------------- */

  /** Rename a page (title and/or slug). All ownership checks are RLS-scoped. */
  async renamePage(
    userId: string,
    tenantId: string,
    pageId: string,
    dto: RenamePageDto,
  ): Promise<WebsitePageView> {
    if (dto.slug !== undefined) assertPageSlug(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const cur = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) throw this.notFound('renamePage');
      try {
        const r = await client.query(
          `UPDATE website_page SET title=$3, slug=$4, updated_at=now()
            WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
          [
            pageId,
            tenantId,
            dto.title !== undefined ? dto.title : cur.rows[0].title,
            dto.slug !== undefined ? dto.slug : cur.rows[0].slug,
          ],
        );
        return toPageView(r.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(apiError('VALIDATION_ERROR', 'Page slug already exists', 'renamePage')),
          );
        }
        throw error;
      }
    });
  }

  /**
   * Soft-delete a page. Home page and the last remaining page are protected.
   * Soft delete keeps the row so immutable releases still resolve.
   */
  async deletePage(userId: string, tenantId: string, pageId: string): Promise<WebsitePageView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const cur = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) throw this.notFound('deletePage');
      if (cur.rows[0].is_home) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('VALIDATION_ERROR', 'The home page cannot be deleted', 'deletePage'),
          ),
        );
      }
      const others = await client.query(
        `SELECT COUNT(*)::int AS n FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [cur.rows[0].website_id, tenantId],
      );
      if (Number(others.rows[0].n) <= 1) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('VALIDATION_ERROR', 'The last page cannot be deleted', 'deletePage'),
          ),
        );
      }
      const r = await client.query(
        `UPDATE website_page SET deleted_at=now(), updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
        [pageId, tenantId],
      );
      return toPageView(r.rows[0]);
    });
  }

  /**
   * Reorder ALL active pages with an explicit id list. Ordering is stored in
   * the site settings JSON (`pageOrder`) — created_at remains an audit field
   * and is never rewritten. Backward compatible: sites without pageOrder keep
   * the W1 natural created_at ordering.
   */
  async reorderPages(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: ReorderPagesDto,
  ): Promise<WebsitePageView[]> {
    const ids = dto.pageIds;
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException(
        JSON.stringify(apiError('VALIDATION_ERROR', 'pageIds contains duplicates', 'pageIds')),
      );
    }
    // Validate via the same whitelist used for settings (ULID shape).
    validateSiteSettings({ pageOrder: ids });
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('reorderPages');
      const all = await client.query(
        `SELECT id FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      const dbIds = new Set(all.rows.map((r) => r.id as string));
      if (all.rowCount !== ids.length || ids.some((id) => !dbIds.has(id))) {
        throw new BadRequestException(
          JSON.stringify(
            apiError(
              'VALIDATION_ERROR',
              'pageIds must list every active page exactly once',
              'pageIds',
            ),
          ),
        );
      }
      const settings = await this.readSettings(client, tenantId, websiteId);
      await this.writeSettings(client, tenantId, websiteId, { ...settings, pageOrder: ids });

      const rows = await client.query(
        `SELECT * FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      const tokens = await this.readThemeTokens(client, tenantId, websiteId);
      return orderPages(rows.rows, ids).map((row) => ({
        ...toPageView(row),
        theme_tokens: tokens,
      }));
    });
  }

  /** Make one page the home page; the unique partial index is safe in-txn. */
  async setHomePage(userId: string, tenantId: string, pageId: string): Promise<WebsitePageView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const cur = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) throw this.notFound('setHomePage');
      if (!cur.rows[0].is_home) {
        // Unset first, then set: avoids the (website_id) WHERE is_home unique index.
        await client.query(
          `UPDATE website_page SET is_home=FALSE, updated_at=now()
            WHERE website_id=$1 AND tenant_id=$2 AND is_home=TRUE AND deleted_at IS NULL`,
          [cur.rows[0].website_id, tenantId],
        );
        await client.query(
          `UPDATE website_page SET is_home=TRUE, updated_at=now()
            WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
          [pageId, tenantId],
        );
      }
      const r = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      return toPageView(r.rows[0]);
    });
  }

  /* --------------------------- W2 settings ----------------------------- */

  async getSettings(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<SiteSettingsView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('getSettings');
      const settings = await this.readSettings(client, tenantId, websiteId);
      return { ...settings, themeTokens: await this.readThemeTokens(client, tenantId, websiteId) };
    });
  }

  /** Merge PATCH into current settings; server validates every field. */
  async updateSettings(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: UpdateSettingsDto,
  ): Promise<SiteSettingsView> {
    const patch: Record<string, unknown> = {};
    if (dto.seoTitle !== undefined) patch.seoTitle = dto.seoTitle;
    if (dto.seoDescription !== undefined) patch.seoDescription = dto.seoDescription;
    if (dto.ogImage !== undefined) patch.ogImage = dto.ogImage;
    if (dto.favicon !== undefined) patch.favicon = dto.favicon;
    if (dto.socialLinks !== undefined) {
      patch.socialLinks = dto.socialLinks.map((l) => ({
        platform: l.platform,
        url: l.url,
        ...(l.label !== undefined ? { label: l.label } : {}),
      }));
    }
    if (dto.themePreset !== undefined) patch.themePreset = dto.themePreset;
    // Reject unknown/smuggled patch keys before any DB work.
    validateSiteSettings(patch);

    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('updateSettings');
      // Merge with the stored settings so a partial PATCH never wipes fields.
      const stored = await this.readSettings(client, tenantId, websiteId);
      const merged = validateSiteSettings({ ...stored, ...patch });
      await this.writeSettings(client, tenantId, websiteId, merged);
      return { ...merged, themeTokens: await this.readThemeTokens(client, tenantId, websiteId) };
    });
  }

  /* --------------------------- W2 templates ---------------------------- */

  /** Assemble a template view from an EXISTING tenant-scoped client (no nested txn). */
  private async buildTemplateView(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
  ): Promise<SiteTemplateView> {
    const pages = await client.query(
      `SELECT slug, title, is_home, draft_blocks FROM website_page
        WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
      [websiteId, tenantId],
    );
    const settings = await this.readSettings(client, tenantId, websiteId);
    return {
      version: 1,
      name: 'GCOS 网站模板',
      theme: await this.readThemeTokens(client, tenantId, websiteId),
      // Templates omit themeTokens (they live in `theme`) and pageOrder
      // (site-local ids must never travel to another website).
      settings: { ...settings, pageOrder: null },
      pages: orderPages(pages.rows, settings.pageOrder).map((p) => ({
        slug: p.slug as string,
        title: (p.title as string | null) ?? null,
        isHome: Boolean(p.is_home),
        blocks: validateBlocks(p.draft_blocks).blocks,
      })),
    };
  }

  /** Export draft pages + theme + settings (editor feature, never public). */
  async exportTemplate(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<SiteTemplateView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('exportTemplate');
      return this.buildTemplateView(client, tenantId, websiteId);
    });
  }

  /**
   * Import a template into an owned website. Reuses draft_blocks / theme /
   * settings only — no new table and no new migration. All block references are
   * verified under tenant RLS before any write; a cross-tenant id is rejected.
   */
  async importTemplate(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: { template: Record<string, unknown> },
  ): Promise<SiteTemplateView> {
    const template: SiteTemplate = validateTemplate(dto.template);
    const validatedPages = template.pages.map((p) => ({
      meta: p,
      validated: validateBlocks(p.blocks),
    }));

    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('importTemplate');
      for (const vp of validatedPages) await this.verifyReferences(client, tenantId, vp.validated);

      await this.upsertTheme(client, tenantId, websiteId, template.theme);
      // pageOrder contains site-local page ids: never import it across sites.
      await this.writeSettings(client, tenantId, websiteId, {
        ...template.settings,
        pageOrder: null,
      });

      const existing = await client.query(
        `SELECT id, slug, is_home FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      const bySlug = new Map(existing.rows.map((r) => [r.slug as string, r]));
      const currentHome = existing.rows.find((r) => Boolean(r.is_home));
      for (const vp of validatedPages) {
        const found = bySlug.get(vp.meta.slug);
        const blocks = JSON.stringify(vp.validated.blocks);
        if (found) {
          await client.query(
            `UPDATE website_page SET title=$3, draft_blocks=$4::jsonb, updated_at=now()
              WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
            [found.id, tenantId, vp.meta.title, blocks],
          );
        } else if (vp.meta.isHome && currentHome) {
          // Never create a second home page (DB unique partial index).
          await client.query(
            `UPDATE website_page SET slug=$3, title=$4, draft_blocks=$5::jsonb, updated_at=now()
              WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
            [currentHome.id, tenantId, vp.meta.slug, vp.meta.title, blocks],
          );
        } else {
          await client.query(
            `INSERT INTO website_page (id, tenant_id, website_id, slug, title, is_home, draft_blocks)
             VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
            [
              newUlid(),
              tenantId,
              websiteId,
              vp.meta.slug,
              vp.meta.title,
              vp.meta.isHome && !currentHome,
              blocks,
            ],
          );
        }
      }
      return this.buildTemplateView(client, tenantId, websiteId);
    });
  }

  /**
   * Save a page draft. Validates blocks + theme and verifies that every
   * referenced product/file belongs to the session tenant's store (RLS). No
   * version/release is touched here — drafts are never public.
   */
  async saveDraft(
    userId: string,
    tenantId: string,
    pageId: string,
    dto: UpdateDraftDto,
  ): Promise<WebsitePageView> {
    const validated = validateBlocks(dto.blocks);
    const theme = validateThemeTokens(dto.themeTokens ?? {});
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const page = await client.query(
        `SELECT *, ${UPDATED_AT_ISO_SQL}
          FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((page.rowCount ?? 0) === 0) throw this.notFound('saveDraft');
      await this.verifyReferences(client, tenantId, validated);

      // P29-FR-001: UNCONDITIONAL fail-closed. Every formal draft write must
      // supply a server-derived baseline. The deprecated requireVersion flag is
      // intentionally ignored here: omitting it can never restore a versionless
      // overwrite path. (DTO validation also rejects a missing baseUpdatedAt.)
      if (!dto.baseUpdatedAt || dto.baseUpdatedAt.trim().length === 0) {
        throw new BadRequestException(
          JSON.stringify(
            apiError(
              'DRAFT_VERSION_REQUIRED',
              '缺少服务端版本基线，请重新加载页面后再保存',
              'baseUpdatedAt',
            ),
          ),
        );
      }

      // P28-A2 + P29-AD fix: compare against the MICROSECOND-precision token.
      // Previously new Date(...).toISOString() truncated to ms, so a valid
      // base token (also ms-truncated) never equalled the DB's microsecond
      // value in the CAS clause, making even the first normal save return 409.
      const currentUpdatedAt =
        (page.rows[0].updated_at_iso as string | undefined) ??
        new Date(page.rows[0].updated_at as Date).toISOString();
      if (dto.baseUpdatedAt && dto.baseUpdatedAt !== currentUpdatedAt) {
        throw new ConflictException(
          JSON.stringify(
            apiError(
              'DRAFT_VERSION_CONFLICT',
              '草稿已被其他会话修改，请重新加载后再保存',
              'baseUpdatedAt',
            ),
          ),
        );
      }
      // Guard the UPDATE itself so a racing write between the SELECT and UPDATE
      // cannot slip through (compare-and-swap on updated_at).
      const r = await client.query(
        `UPDATE website_page SET draft_blocks=$3::jsonb, updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL
            AND updated_at = $4::timestamptz
          RETURNING *, ${UPDATED_AT_ISO_SQL}`,
        [pageId, tenantId, JSON.stringify(validated.blocks), dto.baseUpdatedAt ?? null],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new ConflictException(
          JSON.stringify(
            apiError('DRAFT_VERSION_CONFLICT', '草稿版本冲突，请重新加载后再保存', 'baseUpdatedAt'),
          ),
        );
      }
      // Persist theme tokens into a tenant theme row keyed to the page's website,
      // reusing one theme per website (upsert by (tenant,website) via a lookup).
      await this.upsertTheme(client, tenantId, page.rows[0].website_id as string, theme);
      return toPageView(r.rows[0]);
    });
  }

  /** Persist theme tokens into the website's single theme row (or insert one). */
  private async upsertTheme(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
    tokens: Record<string, string>,
  ): Promise<void> {
    const existing = await client.query(
      `SELECT id FROM website_theme WHERE tenant_id=$1 AND website_id=$2 AND name=$3 LIMIT 1`,
      [tenantId, websiteId, SITE_THEME_NAME],
    );
    if ((existing.rowCount ?? 0) > 0) {
      await client.query(
        `UPDATE website_theme SET tokens=$3::jsonb, updated_at=now()
          WHERE id=$1 AND tenant_id=$2`,
        [existing.rows[0].id, tenantId, JSON.stringify(tokens)],
      );
    } else {
      await client.query(
        `INSERT INTO website_theme (id, tenant_id, website_id, name, tokens)
         VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [newUlid(), tenantId, websiteId, SITE_THEME_NAME, JSON.stringify(tokens)],
      );
    }
  }

  /**
   * Verify product/file references against the session tenant under RLS.
   * A cross-tenant or non-existent reference is a hard error for DRAFT saves;
   * during PUBLISH the caller uses collectInvalidProducts to warn+skip instead.
   */
  private async verifyReferences(
    client: PoolClient,
    tenantId: string,
    validated: BlockValidationResult,
  ): Promise<void> {
    for (const ref of validated.productRefs) {
      const r = await client.query(
        `SELECT id FROM product WHERE id=$1 AND tenant_id=$2 AND status='active'`,
        [ref.productId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(
            apiError(
              'WEBSITE_PRODUCT_INVALID',
              'Product reference is invalid for this tenant',
              ref.productId,
            ),
          ),
        );
      }
    }
    for (const ref of validated.fileRefs) {
      const r = await client.query(
        `SELECT id FROM file_object
          WHERE id=$1 AND tenant_id=$2 AND status='available' AND scan_status='clean'`,
        [ref.fileId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(
            apiError(
              'WEBSITE_BLOCK_INVALID',
              'Image file reference is invalid for this tenant',
              ref.fileId,
            ),
          ),
        );
      }
    }
  }

  /* --------------------------- Publish pipeline --------------------------- */

  /**
   * Collect invalid product references (cross-tenant, missing, or not active).
   * During publish these produce WARNINGS and are skipped at render time (D-05),
   * never blocking the whole release. The block data only ever stores IDs — no
   * fabricated price/title is persisted.
   */
  private collectInvalidProducts(productRefs: ProductReference[], validSet: Set<string>): string[] {
    const warnings: string[] = [];
    const seen = new Set<string>();
    for (const ref of productRefs) {
      if (!validSet.has(ref.productId) && !seen.has(ref.productId)) {
        seen.add(ref.productId);
        warnings.push(`Invalid product reference skipped: ${ref.productId}`);
      }
    }
    return warnings;
  }

  /**
   * Publish: lock the publish row FOR UPDATE (serializes concurrent publishes),
   * snapshot every page's draft into immutable versions, assemble an immutable
   * release, switch current/previous release pointers, and let the SECURITY
   * DEFINER trigger sync the public index — ALL in one transaction. Any failure
   * rolls back, leaving the last valid release public.
   */
  async publish(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: PublishDto,
  ): Promise<PublishResultView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      // Ownership + serialization. FOR UPDATE is skipped if RLS hides the row.
      const pubRow = await client.query(
        `SELECT * FROM website_publish WHERE website_id=$1 AND tenant_id=$2 FOR UPDATE`,
        [websiteId, tenantId],
      );
      if ((pubRow.rowCount ?? 0) === 0) throw this.notFound('publish');
      const siteRow = await client.query(
        `SELECT * FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((siteRow.rowCount ?? 0) === 0) throw this.notFound('publish');

      const pages = await client.query(
        `SELECT * FROM website_page WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((pages.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(apiError('WEBSITE_PUBLISH_FAILED', 'No page to publish', 'publish')),
        );
      }

      // Release manifest order MUST match the editor's explicit page order.
      const settings = await this.readSettings(client, tenantId, websiteId);
      const orderedPages = orderPages(pages.rows, settings.pageOrder);

      // Validate every page's draft BEFORE generating any snapshot.
      type Validated = { pageId: string; blocks: unknown[]; validated: BlockValidationResult };
      const validatedPages: Validated[] = [];
      const allProductRefs: ProductReference[] = [];
      const allFileRefs: Array<{ blockType: string; fileId: string }> = [];
      for (const page of orderedPages) {
        const validated = validateBlocks(page.draft_blocks as unknown);
        validatedPages.push({ pageId: page.id as string, blocks: validated.blocks, validated });
        allProductRefs.push(...validated.productRefs);
        allFileRefs.push(...validated.fileRefs);
      }

      // Theme snapshot = pure theme tokens + the OPTIONAL settings snapshot.
      // Settings are read from the dedicated website_theme row and frozen into
      // the immutable release, so public pages never read mutable draft state.
      const themeSnapshot = buildReleaseSnapshot(
        await this.readThemeTokens(client, tenantId, websiteId),
        settings,
      );

      // Real-product check: collect valid product IDs for this tenant/store in
      // one query; invalid references become warnings, not hard failures (D-05).
      const validProductIds = new Set<string>();
      if (allProductRefs.length > 0) {
        const ids = [...new Set(allProductRefs.map((r) => r.productId))];
        const prod = await client.query(
          `SELECT id FROM product
            WHERE tenant_id=$1 AND store_id=$2 AND status='active' AND id = ANY($3::char(26)[])`,
          [tenantId, siteRow.rows[0].store_id, ids],
        );
        for (const row of prod.rows) validProductIds.add(row.id as string);
      }
      const warnings = this.collectInvalidProducts(allProductRefs, validProductIds);

      // P3-4: re-validate EVERY file_object reference at publish time against
      // tenant ownership, file status and scan result. Draft save already
      // checked these, but a file may have been removed/quarantined since.
      // Invalid files become WARNINGS (D-05 skip semantics), never a private
      // object URL and never a hard block of the whole release. The render
      // layer (W1-C) skips invalid file references; only the real file id is
      // stored/validated — no MinIO path is ever resolved here.
      const validFileIds = new Set<string>();
      if (allFileRefs.length > 0) {
        const fileIds = [...new Set(allFileRefs.map((r) => r.fileId))];
        const files = await client.query(
          `SELECT id FROM file_object
            WHERE tenant_id=$1 AND status='available' AND scan_status='clean'
              AND id = ANY($2::char(26)[])`,
          [tenantId, fileIds],
        );
        for (const row of files.rows) validFileIds.add(row.id as string);
      }
      const seenBadFiles = new Set<string>();
      for (const ref of allFileRefs) {
        if (!validFileIds.has(ref.fileId) && !seenBadFiles.has(ref.fileId)) {
          seenBadFiles.add(ref.fileId);
          warnings.push(`Invalid file reference skipped: ${ref.fileId} (${ref.blockType})`);
        }
      }

      // Create immutable per-page versions (append-only; DB trigger forbids edits).
      const releasePages: Array<{ page_id: string; version_id: string }> = [];
      for (const vp of validatedPages) {
        const versionNo = await this.nextVersionNo(client, vp.pageId);
        const versionId = newUlid();
        await client.query(
          `INSERT INTO website_version
             (id, tenant_id, website_id, page_id, version_no, blocks, theme_tokens, immutable)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,TRUE)`,
          [
            versionId,
            tenantId,
            websiteId,
            vp.pageId,
            versionNo,
            JSON.stringify(vp.blocks),
            JSON.stringify(themeSnapshot),
          ],
        );
        releasePages.push({ page_id: vp.pageId, version_id: versionId });
      }

      // Create the immutable website-level release snapshot.
      const releaseNo = await this.nextReleaseNo(client, websiteId);
      const releaseId = newUlid();
      const rel = await client.query(
        `INSERT INTO website_release
           (id, tenant_id, website_id, release_no, pages, theme_snapshot, note, immutable)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,TRUE) RETURNING *`,
        [
          releaseId,
          tenantId,
          websiteId,
          releaseNo,
          JSON.stringify(releasePages),
          JSON.stringify(themeSnapshot),
          dto.note ?? null,
        ],
      );

      // Atomic pointer switch. previous = old current (may be NULL on first publish).
      const oldCurrent = (pubRow.rows[0].current_release_id as string | null) ?? null;
      const pub = await client.query(
        `UPDATE website_publish
            SET previous_release_id=$3, current_release_id=$4, status='published',
                published_at=now(), last_error=NULL, updated_at=now()
          WHERE website_id=$1 AND tenant_id=$2 RETURNING *`,
        [websiteId, tenantId, oldCurrent, releaseId],
      );
      await client.query(
        `UPDATE website SET status='published', updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      // public_website_index is synced by trg_website_publish_public_index in
      // THIS transaction. If any step above throws, withTenant rolls back all.

      return {
        publish: toPublishView(pub.rows[0]),
        release: toReleaseView(rel.rows[0]),
        warnings,
      };
    });
  }

  /** Unpublish: disable public index via publish status; keep all history. */
  async unpublish(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<WebsitePublishView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const pub = await client.query(
        `UPDATE website_publish
            SET status='unpublished', updated_at=now()
          WHERE website_id=$1 AND tenant_id=$2 RETURNING *`,
        [websiteId, tenantId],
      );
      if ((pub.rowCount ?? 0) === 0) throw this.notFound('unpublish');
      await client.query(
        `UPDATE website SET status='unpublished', updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      // Trigger deletes/disables the public index row (status != published).
      return toPublishView(pub.rows[0]);
    });
  }

  /**
   * Rollback: switch current_release_id back to previous_release_id (and move
   * the old current into previous). No release/version is modified. The public
   * index trigger re-syncs within the same transaction.
   */
  async rollback(
    userId: string,
    tenantId: string,
    websiteId: string,
    releaseId?: string,
  ): Promise<WebsitePublishView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const pubRow = await client.query(
        `SELECT * FROM website_publish WHERE website_id=$1 AND tenant_id=$2 FOR UPDATE`,
        [websiteId, tenantId],
      );
      if ((pubRow.rowCount ?? 0) === 0) throw this.notFound('rollback');
      const current = (pubRow.rows[0].current_release_id as string | null) ?? null;
      const previous = (pubRow.rows[0].previous_release_id as string | null) ?? null;
      // P29-D3: an explicit target release wins; otherwise use previous_release_id.
      const target = releaseId ?? previous;
      if (!target) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('WEBSITE_NO_PUBLISH', 'No previous release to roll back to', 'rollback'),
          ),
        );
      }
      // Verify the target release exists, is immutable and belongs to this website (RLS).
      const rel = await client.query(
        `SELECT id FROM website_release
          WHERE id=$1 AND tenant_id=$2 AND website_id=$3 AND immutable=TRUE`,
        [target, tenantId, websiteId],
      );
      if ((rel.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('WEBSITE_RELEASE_NOT_FOUND', 'Target release not found', 'rollback'),
          ),
        );
      }
      const pub = await client.query(
        `UPDATE website_publish
            SET current_release_id=$3, previous_release_id=$4, status='published',
                published_at=now(), last_error=NULL, updated_at=now()
          WHERE website_id=$1 AND tenant_id=$2 RETURNING *`,
        [websiteId, tenantId, target, current],
      );
      await client.query(
        `UPDATE website SET status='published', updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      return toPublishView(pub.rows[0]);
    });
  }

  /** List immutable release history (newest first), RLS enforced. */
  async listReleases(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<WebsiteReleaseView[]> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      // Explicit ownership check -> 404 (fail-closed) instead of an empty list.
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('listReleases');
      const r = await client.query(
        `SELECT * FROM website_release
          WHERE website_id=$1 AND tenant_id=$2 ORDER BY release_no DESC`,
        [websiteId, tenantId],
      );
      return r.rows.map(toReleaseView);
    });
  }

  /**
   * P29-D2: read-only preview of an immutable historical release. Resolves the
   * release's version snapshots directly from website_version — never from the
   * mutable draft. RLS enforces tenant isolation; a foreign/unknown id is 404.
   */
  async getReleasePreview(
    userId: string,
    tenantId: string,
    releaseId: string,
  ): Promise<import('./website.dto').ReleasePreviewView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const rel = await client.query(
        `SELECT * FROM website_release WHERE id=$1 AND tenant_id=$2 AND immutable=TRUE`,
        [releaseId, tenantId],
      );
      if ((rel.rowCount ?? 0) === 0) throw this.notFound('getReleasePreview');
      const release = rel.rows[0];
      const pairs = (release.pages as Array<{ page_id: string; version_id: string }>) ?? [];
      const pages: Array<{
        page_id: string;
        version_id: string;
        blocks: unknown[];
        slug?: string;
        title?: string;
      }> = [];
      for (const pair of pairs) {
        const v = await client.query(
          `SELECT v.blocks, p.slug, p.title
             FROM website_version v
             LEFT JOIN website_page p ON p.id = v.page_id AND p.tenant_id = v.tenant_id
            WHERE v.id=$1 AND v.tenant_id=$2 AND v.page_id=$3 AND v.website_id=$4`,
          [pair.version_id, tenantId, pair.page_id, release.website_id],
        );
        if ((v.rowCount ?? 0) === 0) {
          // A missing immutable version is a hard integrity failure — fail closed.
          throw this.notFound('getReleasePreview.version');
        }
        pages.push({
          page_id: pair.page_id,
          version_id: pair.version_id,
          blocks: (v.rows[0].blocks as unknown[]) ?? [],
          ...(v.rows[0].slug ? { slug: v.rows[0].slug as string } : {}),
          ...(v.rows[0].title ? { title: v.rows[0].title as string } : {}),
        });
      }
      return {
        ...toReleaseView(release),
        pages,
        theme_snapshot: (release.theme_snapshot as Record<string, string>) ?? {},
        immutable: Boolean(release.immutable),
        note: (release.note as string | null) ?? null,
      };
    });
  }

  private async nextVersionNo(client: PoolClient, pageId: string): Promise<number> {
    const r = await client.query(
      `SELECT COALESCE(MAX(version_no),0)+1 AS next FROM website_version WHERE page_id=$1`,
      [pageId],
    );
    return Number(r.rows[0].next);
  }

  private async nextReleaseNo(client: PoolClient, websiteId: string): Promise<number> {
    const r = await client.query(
      `SELECT COALESCE(MAX(release_no),0)+1 AS next FROM website_release WHERE website_id=$1`,
      [websiteId],
    );
    return Number(r.rows[0].next);
  }

  private notFound(field: string): NotFoundException {
    return new NotFoundException(
      JSON.stringify(apiError('WEBSITE_NOT_FOUND', 'Website resource not found', field)),
    );
  }
}
