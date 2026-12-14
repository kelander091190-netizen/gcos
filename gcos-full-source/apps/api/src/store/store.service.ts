import {
  Inject,
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { newUlid } from '@gcos/shared';
import { apiError } from '../common/api-error';
import { CreateStoreDto, StoreView, UpdateStoreDto } from './store.dto';

/** Reserved slugs that must not be claimable by a merchant (STORE-001). */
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
  'www',
  'mail',
  'ftp',
  'cdn',
  'status',
  'privacy',
  'terms',
  'legal',
  'about',
  'blog',
  'news',
]);

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Server-side slug validation (defense in depth; DTO validates too). */
function assertSlugAllowed(slug: string): void {
  if (slug.length < 3 || slug.length > 40 || !SLUG_RE.test(slug)) {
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

function toView(row: Record<string, unknown>): StoreView {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    name: row.name as string,
    slug: row.slug as string,
    logo_ref: (row.logo_url as string | null) ?? null,
    description: (row.description as string | null) ?? null,
    is_public: Boolean(row.is_public),
    created_at: new Date(row.created_at as Date).toISOString(),
    updated_at: new Date(row.updated_at as Date).toISOString(),
  };
}

@Injectable()
export class StoreService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  /** Read the current tenant's active store. tenant_id comes from req.auth only. */
  async getMyStore(userId: string, tenantId: string): Promise<StoreView | null> {
    return withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      const r = await client.query(
        `SELECT * FROM store WHERE tenant_id = $1 AND deleted_at IS NULL LIMIT 1`,
        [tenantId],
      );
      return (r.rowCount ?? 0) === 0 ? null : toView(r.rows[0]);
    });
  }

  /** Create the tenant's single active store. */
  async create(userId: string, tenantId: string, dto: CreateStoreDto): Promise<StoreView> {
    assertSlugAllowed(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      const exists = await client.query(
        `SELECT id FROM store WHERE tenant_id = $1 AND deleted_at IS NULL LIMIT 1`,
        [tenantId],
      );
      if ((exists.rowCount ?? 0) > 0) {
        throw new ConflictException(
          JSON.stringify(
            apiError('STORE_LIMIT_REACHED', 'Store already exists for this tenant', 'create'),
          ),
        );
      }
      const id = newUlid();
      try {
        const r = await client.query(
          `INSERT INTO store (id, tenant_id, name, slug, logo_url, description, is_public)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [
            id,
            tenantId,
            dto.name,
            dto.slug,
            dto.logoRef ?? null,
            dto.description ?? null,
            dto.isPublic ?? false,
          ],
        );
        return toView(r.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(apiError('STORE_SLUG_CONFLICT', 'Slug is already in use', 'create')),
          );
        }
        throw error;
      }
    });
  }

  /** Update fields of a store owned by the authenticated tenant (RLS enforced). */
  async update(
    userId: string,
    tenantId: string,
    id: string,
    dto: UpdateStoreDto,
  ): Promise<StoreView> {
    if (dto.slug !== undefined) assertSlugAllowed(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      // Fetch under RLS; a store from another tenant is invisible here.
      const cur = await client.query(
        `SELECT * FROM store WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL`,
        [id, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'Store not found', 'update')),
        );
      }
      const old = cur.rows[0];
      const name = dto.name ?? (old.name as string);
      const slug = dto.slug ?? (old.slug as string);
      const logoUrl = dto.logoRef !== undefined ? dto.logoRef : (old.logo_url as string | null);
      const description =
        dto.description !== undefined ? dto.description : (old.description as string | null);
      const isPublic = dto.isPublic !== undefined ? dto.isPublic : Boolean(old.is_public);
      try {
        const r = await client.query(
          `UPDATE store
              SET name=$3, slug=$4, logo_url=$5, description=$6, is_public=$7, updated_at=now()
            WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
          [id, tenantId, name, slug, logoUrl, description, isPublic],
        );
        return toView(r.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(apiError('STORE_SLUG_CONFLICT', 'Slug is already in use', 'update')),
          );
        }
        throw error;
      }
    });
  }

  /**
   * Publishability is enforced from authoritative data, not from a UI flag:
   * the tenant must have a completed merchant profile, the store must have a
   * name/slug, and at least one scanned-clean digital product must be active.
   */
  private async assertPublishable(
    client: PoolClient,
    tenantId: string,
    id: string,
  ): Promise<Record<string, unknown>> {
    const store = await client.query(
      `SELECT * FROM store WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
      [id, tenantId],
    );
    if ((store.rowCount ?? 0) === 0) {
      throw new NotFoundException(
        JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'Store not found', 'publish')),
      );
    }
    const row = store.rows[0] as Record<string, unknown>;
    const profile = await client.query(
      `SELECT display_name FROM merchant_profile WHERE tenant_id=$1`,
      [tenantId],
    );
    if ((profile.rowCount ?? 0) === 0 || !String(profile.rows[0]?.display_name ?? '').trim()) {
      throw new BadRequestException(
        JSON.stringify(
          apiError('MERCHANT_PROFILE_INCOMPLETE', 'Merchant profile is incomplete', 'publish'),
        ),
      );
    }
    const product = await client.query(
      `SELECT p.id, p.digital_file_id, f.status, f.scan_status
         FROM product p
         LEFT JOIN file_object f ON f.id = p.digital_file_id AND f.tenant_id = p.tenant_id
        WHERE p.tenant_id=$1 AND p.store_id=$2 AND p.status='active'
          AND p.digital_file_id IS NOT NULL
        LIMIT 1`,
      [tenantId, id],
    );
    const productRow = product.rows[0] as Record<string, unknown> | undefined;
    if (!productRow || productRow.status !== 'available' || productRow.scan_status !== 'clean') {
      throw new BadRequestException(
        JSON.stringify(
          apiError(
            'STORE_NO_PUBLISHABLE_PRODUCT',
            'No active digital product with a scanned-clean file',
            'publish',
          ),
        ),
      );
    }
    return row;
  }

  /** Append an immutable lifecycle audit record using the validated ledger audit function. */
  private async writeLifecycleAudit(
    client: PoolClient,
    tenantId: string,
    userId: string,
    storeId: string,
    action: 'STORE_PUBLISHED' | 'STORE_PAUSED' | 'STORE_RESUMED',
  ): Promise<void> {
    const digest = createHash('sha256')
      .update(`${tenantId}:${storeId}:${action}:${Date.now()}`)
      .digest('hex');
    await client.query(`SELECT public.gcos_financial_write_audit($1::jsonb)`, [
      JSON.stringify({
        tenantId,
        ownerScope: 'TENANT',
        actorId: userId,
        action,
        targetTable: 'store',
        targetId: storeId,
        afterDigest: digest,
        reasonCode: action,
        policyVersion: 1,
      }),
    ]);
  }

  /** Publish the tenant's own store after server-side publishability checks. */
  async publish(userId: string, tenantId: string, id: string): Promise<StoreView> {
    return withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      await this.assertPublishable(client, tenantId, id);
      const r = await client.query(
        `UPDATE store SET is_public=TRUE, updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
        [id, tenantId],
      );
      await this.writeLifecycleAudit(client, tenantId, userId, id, 'STORE_PUBLISHED');
      return toView(r.rows[0]);
    });
  }

  /** Pause public availability. Local merchant management remains available. */
  async pause(userId: string, tenantId: string, id: string): Promise<StoreView> {
    return withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      const cur = await client.query(
        `SELECT id FROM store WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [id, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'Store not found', 'pause')),
        );
      }
      const r = await client.query(
        `UPDATE store SET is_public=FALSE, updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
        [id, tenantId],
      );
      await this.writeLifecycleAudit(client, tenantId, userId, id, 'STORE_PAUSED');
      return toView(r.rows[0]);
    });
  }

  /** Resume a paused store; publishability is re-validated. */
  async resume(userId: string, tenantId: string, id: string): Promise<StoreView> {
    return this.publish(userId, tenantId, id).then(async (view) => {
      // publish() already writes STORE_PUBLISHED; resume is recorded as a
      // distinct audit action for the operator timeline.
      return withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
        await this.writeLifecycleAudit(client, tenantId, userId, id, 'STORE_RESUMED');
        return view;
      });
    });
  }
}
