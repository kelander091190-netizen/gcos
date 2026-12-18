import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { apiError } from '../common/api-error';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { buildReleaseSnapshot, SiteTemplate, validateTemplate } from './site-settings';
import {
  DuplicateTemplateDto,
  ImportRegisteredTemplateDto,
  SaveTemplateDto,
  SiteTemplateView,
} from './website.dto';
import { evaluateGalleryCandidate } from './template-gallery';
import { WebsiteService } from './website.service';

/**
 * GCOS Phase 13 W3 — tenant template registry service.
 *
 * This is a CATALOGUE, not a second builder: saving reuses WebsiteService's
 * draft export + validateTemplate, and importing reuses the existing draft
 * apply chain. Publish/Release/Public never touch this table. The client never
 * supplies tenant_id, id, hash or created_at.
 */
export const TEMPLATE_SCHEMA_VERSION = 1;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface WebsiteTemplateView {
  id: string;
  tenant_id: string;
  name: string;
  slug: string;
  version: number;
  schema_version: number;
  immutable_hash: string;
  created_at: string;
  template?: SiteTemplate;
}

interface StoredTemplate {
  template: SiteTemplate;
  /** Preview-only release snapshot; never used by publish or public reads. */
  release_snapshot?: Record<string, unknown>;
}

/** Deterministic JSON: object keys sorted recursively so hashes are stable. */
export function canonicalTemplateJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalTemplateJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalTemplateJson(obj[k])}`)
    .join(',')}}`;
}

/** SHA-256 of the canonical validated template (server-side integrity anchor). */
export function computeTemplateHash(value: unknown): string {
  return createHash('sha256').update(canonicalTemplateJson(value), 'utf8').digest('hex');
}

function assertSlug(slug: string): void {
  if (slug.length < 3 || slug.length > 40 || !SLUG_RE.test(slug)) {
    throw new BadRequestException(
      JSON.stringify(
        apiError('VALIDATION_ERROR', 'Template slug must be lowercase ASCII 3-40', 'slug'),
      ),
    );
  }
}

function toTemplateView(row: Record<string, unknown>, withBody = false): WebsiteTemplateView {
  const view: WebsiteTemplateView = {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    name: row.name as string,
    slug: row.slug as string,
    version: Number(row.version),
    schema_version: Number(row.schema_version),
    immutable_hash: row.immutable_hash as string,
    created_at: new Date(row.created_at as Date).toISOString(),
  };
  if (withBody) {
    const raw = row.site_template as StoredTemplate | null;
    if (raw && typeof raw === 'object' && raw.template) {
      view.template = validateTemplate(raw.template);
    }
  }
  return view;
}

@Injectable()
export class TemplateService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly websites: WebsiteService,
  ) {}

  /** List the session tenant's append-only templates, newest first. */
  async list(userId: string, tenantId: string): Promise<WebsiteTemplateView[]> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT id, tenant_id, name, slug, version, schema_version, immutable_hash, created_at
           FROM website_template WHERE tenant_id = $1 ORDER BY created_at DESC`,
        [tenantId],
      );
      return r.rows.map((row) => toTemplateView(row));
    });
  }

  /**
   * Phase 23 — curated, public-safe projection of the tenant's template
   * registry. Eligibility is decided by the existing pure policy; no tenant_id
   * or raw template body is returned, and an invalid row is skipped rather
   * than widening the projection.
   */
  async listGallery(userId: string, tenantId: string): Promise<Array<Record<string, unknown>>> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT id, tenant_id, name, slug, schema_version, immutable_hash, site_template
           FROM website_template WHERE tenant_id = $1 ORDER BY created_at DESC`,
        [tenantId],
      );
      const out: Array<Record<string, unknown>> = [];
      for (const row of r.rows) {
        const stored = row.site_template as StoredTemplate | null;
        const hasBody = Boolean(stored && typeof stored === 'object' && stored.template);
        const verdict = evaluateGalleryCandidate({
          id: String(row.id),
          tenant_id: String(row.tenant_id),
          name: String(row.name),
          slug: String(row.slug),
          schema_version: Number(row.schema_version),
          immutable_hash: String(row.immutable_hash),
          has_template_body: hasBody,
          hash_matches:
            hasBody && computeTemplateHash(stored!.template) === String(row.immutable_hash),
        });
        if (verdict.eligible && verdict.publicPreview) out.push(verdict.publicPreview);
      }
      return out;
    });
  }

  /** Phase 24 D1: tenant-scoped template detail with validated body projection. */
  async get(userId: string, tenantId: string, templateId: string): Promise<WebsiteTemplateView> {
    if (!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(templateId)) {
      throw new BadRequestException(
        JSON.stringify(apiError('VALIDATION_ERROR', 'Invalid template id', 'templateId')),
      );
    }
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT id, tenant_id, name, slug, version, schema_version, immutable_hash, created_at, site_template
           FROM website_template WHERE tenant_id = $1 AND id = $2`,
        [tenantId, templateId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('WEBSITE_NOT_FOUND', 'Template not found', 'templateId')),
        );
      }
      const row = r.rows[0] as Record<string, unknown>;
      const stored = row.site_template as StoredTemplate | null;
      if (!stored || typeof stored !== 'object' || !stored.template) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('VALIDATION_ERROR', 'Stored template payload is invalid', 'site_template'),
          ),
        );
      }
      if (computeTemplateHash(stored.template) !== String(row.immutable_hash)) {
        throw new BadRequestException(
          JSON.stringify(apiError('VALIDATION_ERROR', 'Template hash mismatch', 'immutable_hash')),
        );
      }
      return toTemplateView(row, true);
    });
  }

  /**
   * Snapshot the site's CURRENT draft into an immutable registry row. The
   * snapshot passes the exact same validateTemplate() used by JSON import;
   * buildReleaseSnapshot() supplies a preview-only frozen theme/settings view.
   */
  async saveCurrentAsTemplate(
    userId: string,
    tenantId: string,
    dto: SaveTemplateDto,
  ): Promise<WebsiteTemplateView> {
    assertSlug(dto.slug);
    if (dto.version !== undefined && (!Number.isInteger(dto.version) || dto.version < 1)) {
      throw new BadRequestException(
        JSON.stringify(
          apiError('VALIDATION_ERROR', 'Template version must be positive', 'version'),
        ),
      );
    }
    const exported = await this.websites.exportTemplate(userId, tenantId, dto.websiteId);
    const template: SiteTemplate = validateTemplate(exported);
    const stored: StoredTemplate = {
      template,
      release_snapshot: buildReleaseSnapshot(template.theme, template.settings),
    };
    const hash = computeTemplateHash(template);
    const version = dto.version ?? 1;

    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const id = newUlid();
      try {
        const r = await client.query(
          `INSERT INTO website_template
             (id, tenant_id, name, slug, version, schema_version, site_template, immutable_hash)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8) RETURNING *`,
          [
            id,
            tenantId,
            dto.name,
            dto.slug,
            version,
            TEMPLATE_SCHEMA_VERSION,
            JSON.stringify(stored),
            hash,
          ],
        );
        return toTemplateView(r.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(
              apiError('VALIDATION_ERROR', 'Template slug/version already exists', 'slug'),
            ),
          );
        }
        throw error;
      }
    });
  }

  /**
   * One-click duplicate of an immutable template into a NEW append-only row.
   * The source row is read under tenant RLS and hash-verified; its validated
   * body is copied verbatim into a fresh id/slug/name row. No client-supplied
   * tenant/id/hash is honored; slug collisions fail closed (409). The copy is
   * a registry row only — it never touches drafts, publish or public reads.
   * An append-only MERCHANT audit entry records the operation.
   */
  async duplicateTemplate(
    userId: string,
    tenantId: string,
    templateId: string,
    dto: DuplicateTemplateDto,
    requestId = 'unknown',
  ): Promise<WebsiteTemplateView> {
    if (!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(templateId)) {
      throw new BadRequestException(
        JSON.stringify(apiError('VALIDATION_ERROR', 'Invalid template id', 'templateId')),
      );
    }
    assertSlug(dto.slug);
    if (dto.version !== undefined && (!Number.isInteger(dto.version) || dto.version < 1)) {
      throw new BadRequestException(
        JSON.stringify(
          apiError('VALIDATION_ERROR', 'Template version must be positive', 'version'),
        ),
      );
    }

    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT id, tenant_id, name, slug, version, schema_version, immutable_hash, created_at, site_template
           FROM website_template WHERE tenant_id = $1 AND id = $2`,
        [tenantId, templateId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('WEBSITE_NOT_FOUND', 'Template not found', 'templateId')),
        );
      }
      const source = r.rows[0] as Record<string, unknown>;
      const stored = source.site_template as StoredTemplate | null;
      if (!stored || typeof stored !== 'object' || !stored.template) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('VALIDATION_ERROR', 'Stored template payload is invalid', 'site_template'),
          ),
        );
      }
      if (computeTemplateHash(stored.template) !== String(source.immutable_hash)) {
        throw new BadRequestException(
          JSON.stringify(apiError('VALIDATION_ERROR', 'Template hash mismatch', 'immutable_hash')),
        );
      }
      const template: SiteTemplate = validateTemplate(stored.template);
      const copy: StoredTemplate = {
        template,
        release_snapshot: buildReleaseSnapshot(template.theme, template.settings),
      };
      const hash = computeTemplateHash(template);
      const newId = newUlid();
      const version = dto.version ?? 1;
      try {
        const inserted = await client.query(
          `INSERT INTO website_template
             (id, tenant_id, name, slug, version, schema_version, site_template, immutable_hash)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8) RETURNING *`,
          [
            newId,
            tenantId,
            dto.name,
            dto.slug,
            version,
            Number(source.schema_version),
            JSON.stringify(copy),
            hash,
          ],
        );
        await client.query(
          `INSERT INTO public.ops_audit_entry
             (id, actor_scope, actor_id, action, target, reason, result, request_id)
           VALUES ($1,'MERCHANT',$2,'TEMPLATE_DUPLICATE',$3,$4,'success',$5)`,
          [newUlid(), userId, newId, `Duplicated template ${templateId}`, requestId.slice(0, 120)],
        );
        return toTemplateView(inserted.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(
              apiError('VALIDATION_ERROR', 'Template slug/version already exists', 'slug'),
            ),
          );
        }
        throw error;
      }
    });
  }

  /**
   * Apply a registered template to a site owned by the session tenant. Reads
   * the row under RLS, verifies the immutable hash, then delegates to the
   * EXISTING draft import chain. Import writes drafts only: no publish.
   */
  async importTemplate(
    userId: string,
    tenantId: string,
    dto: ImportRegisteredTemplateDto,
  ): Promise<{ template: WebsiteTemplateView; applied: SiteTemplateView }> {
    if (!dto.templateId || !dto.websiteId) {
      throw new BadRequestException(
        JSON.stringify(
          apiError('VALIDATION_ERROR', 'templateId and websiteId are required', 'templateId'),
        ),
      );
    }
    const row = await withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT * FROM website_template WHERE id = $1 AND tenant_id = $2`,
        [dto.templateId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('WEBSITE_NOT_FOUND', 'Template not found', 'templateId')),
        );
      }
      return r.rows[0] as Record<string, unknown>;
    });

    const raw = row.site_template as StoredTemplate | null;
    if (!raw || typeof raw !== 'object' || !raw.template) {
      throw new BadRequestException(
        JSON.stringify(
          apiError('VALIDATION_ERROR', 'Stored template payload is invalid', 'site_template'),
        ),
      );
    }
    if (computeTemplateHash(raw.template) !== row.immutable_hash) {
      throw new BadRequestException(
        JSON.stringify(apiError('VALIDATION_ERROR', 'Template hash mismatch', 'immutable_hash')),
      );
    }
    const template = validateTemplate(raw.template);
    const applied = await this.websites.importTemplate(userId, tenantId, dto.websiteId, {
      template: template as unknown as Record<string, unknown>,
    });
    return { template: toTemplateView(row), applied };
  }
}
