import { Inject, Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { isSupportedCurrency, newUlid } from '@gcos/shared';
import { apiError } from '../common/api-error';
import { moneyViewFields } from '../common/money-view';
import { FileService } from '../files/file.service';
import { CategoryPolicyService } from './category-policy.service';
import { CreateProductDto, ProductView, UpdateProductDto } from './product.dto';

const MAX_MINOR = 9007199254740991;

/** Allowed state transitions. Archived is soft; restore goes to draft. */
const TRANSITIONS: Record<string, string[]> = {
  draft: ['active', 'archived'],
  active: ['draft', 'archived'],
  archived: ['draft'],
};

function toView(row: Record<string, unknown>): ProductView {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    store_id: row.store_id as string,
    name: row.name as string,
    description: (row.description as string | null) ?? null,
    cover_file_id: (row.cover_file_id as string | null) ?? null,
    digital_file_id: (row.digital_file_id as string | null) ?? null,
    category: (row.category as string | null) ?? null,
    amount_minor: Number(row.amount_minor),
    pricing_currency: row.pricing_currency as string,
    ...moneyViewFields(Number(row.amount_minor), row.pricing_currency),
    type: row.type as string,
    status: row.status as string,
    created_at: new Date(row.created_at as Date).toISOString(),
    updated_at: new Date(row.updated_at as Date).toISOString(),
    archived_at: row.archived_at ? new Date(row.archived_at as Date).toISOString() : null,
  };
}

function assertMoney(amountMinor: number, currency: string): void {
  // integer minor units only; never IEEE-754 float (invariant 12)
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0 || amountMinor > MAX_MINOR) {
    throw new BadRequestException(
      JSON.stringify(
        apiError('PRODUCT_INVALID_MONEY', 'amountMinor must be a safe integer >= 0', 'money'),
      ),
    );
  }
  if (!isSupportedCurrency(currency)) {
    throw new BadRequestException(
      JSON.stringify(
        apiError(
          'PRODUCT_INVALID_MONEY',
          'pricingCurrency must be a supported ISO-4217 currency code',
          'money',
        ),
      ),
    );
  }
}

@Injectable()
export class ProductService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly files: FileService,
    private readonly categoryPolicy: CategoryPolicyService,
  ) {}

  /** Verify storeId belongs to the authenticated tenant (server-side, RLS). */
  private async assertStoreOwned(
    client: PoolClient,
    storeId: string,
    tenantId: string,
  ): Promise<void> {
    const r = await client.query(
      `SELECT id FROM store WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
      [storeId, tenantId],
    );
    if ((r.rowCount ?? 0) === 0) {
      throw new NotFoundException(
        JSON.stringify(apiError('VALIDATION_ERROR', 'Store not found for this tenant', 'storeId')),
      );
    }
  }

  async list(
    userId: string,
    tenantId: string,
    opts?: { storeId?: string; includeArchived?: boolean },
  ): Promise<ProductView[]> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const params: unknown[] = [tenantId];
      let sql = `SELECT * FROM product WHERE tenant_id=$1`;
      if (opts?.storeId) {
        params.push(opts.storeId);
        sql += ` AND store_id=$2`;
      }
      if (!opts?.includeArchived) sql += ` AND status <> 'archived'`;
      sql += ` ORDER BY created_at DESC`;
      const r = await client.query(sql, params);
      return r.rows.map(toView);
    });
  }

  async get(userId: string, tenantId: string, id: string): Promise<ProductView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(`SELECT * FROM product WHERE id=$1 AND tenant_id=$2`, [
        id,
        tenantId,
      ]);
      if ((r.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('PRODUCT_NOT_FOUND', 'Product not found', 'get')),
        );
      }
      return toView(r.rows[0]);
    });
  }

  async create(userId: string, tenantId: string, dto: CreateProductDto): Promise<ProductView> {
    assertMoney(dto.amountMinor, dto.pricingCurrency);
    if (dto.coverFileId)
      await this.files.assertAttachable(tenantId, dto.coverFileId, 'product_cover');
    if (dto.digitalFileId)
      await this.files.assertAttachable(tenantId, dto.digitalFileId, 'digital_delivery');

    return withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      await this.assertStoreOwned(client, dto.storeId, tenantId);
      const id = newUlid();
      const status = dto.status ?? 'draft';
      // P25-FIX-01: creating a product directly in `active` must not bypass the
      // publish gate (category admission, scanned digital file, store/money
      // checks). The same authoritative checks as POST /products/:id/status
      // run before INSERT, so a client cannot enter the public catalog by
      // choosing the initial status instead of calling publish.
      if (status === 'active') {
        await this.assertPublishable(client, tenantId, {
          store_id: dto.storeId,
          name: dto.name,
          type: dto.type,
          digital_file_id: dto.digitalFileId ?? null,
          category: dto.category ?? null,
        });
      }
      const r = await client.query(
        `INSERT INTO product
           (id, tenant_id, store_id, name, description, cover_file_id, digital_file_id,
            category, amount_minor, pricing_currency, type, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING *`,
        [
          id,
          tenantId,
          dto.storeId,
          dto.name,
          dto.description ?? null,
          dto.coverFileId ?? null,
          dto.digitalFileId ?? null,
          dto.category ?? null,
          dto.amountMinor,
          dto.pricingCurrency,
          dto.type,
          status,
        ],
      );
      return toView(r.rows[0]);
    });
  }

  async update(
    userId: string,
    tenantId: string,
    id: string,
    dto: UpdateProductDto,
  ): Promise<ProductView> {
    if (dto.coverFileId)
      await this.files.assertAttachable(tenantId, dto.coverFileId, 'product_cover');
    if (dto.digitalFileId)
      await this.files.assertAttachable(tenantId, dto.digitalFileId, 'digital_delivery');

    return withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      const cur = await client.query(
        `SELECT * FROM product WHERE id=$1 AND tenant_id=$2 AND status <> 'archived'`,
        [id, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('PRODUCT_NOT_FOUND', 'Product not found or archived', 'update')),
        );
      }
      const old = cur.rows[0];
      const amountMinor = dto.amountMinor ?? Number(old.amount_minor);
      const currency = dto.pricingCurrency ?? (old.pricing_currency as string);
      assertMoney(amountMinor, currency);

      const r = await client.query(
        `UPDATE product SET
           name=$3, description=$4, cover_file_id=$5, digital_file_id=$6,
           category=$7, amount_minor=$8, pricing_currency=$9, updated_at=now()
         WHERE id=$1 AND tenant_id=$2 AND status <> 'archived' RETURNING *`,
        [
          id,
          tenantId,
          dto.name ?? (old.name as string),
          dto.description !== undefined ? dto.description : (old.description as string | null),
          dto.coverFileId !== undefined ? dto.coverFileId : (old.cover_file_id as string | null),
          dto.digitalFileId !== undefined
            ? dto.digitalFileId
            : (old.digital_file_id as string | null),
          dto.category !== undefined ? dto.category : (old.category as string | null),
          amountMinor,
          currency,
        ],
      );
      return toView(r.rows[0]);
    });
  }

  /**
   * Single authoritative publish gate. Called from BOTH the explicit status
   * transition and from create() when the client asks for an initially active
   * product (P25-FIX-01). No branch may skip category admission or file safety.
   */
  private async assertPublishable(
    client: PoolClient,
    tenantId: string,
    row: Record<string, unknown>,
  ): Promise<void> {
    await this.assertStoreOwned(client, String(row.store_id), tenantId);
    if (row.amount_minor !== undefined) {
      assertMoney(Number(row.amount_minor), String(row.pricing_currency));
    }
    if (!String(row.name ?? '').trim() || String(row.type) !== 'digital') {
      throw new BadRequestException(
        JSON.stringify(
          apiError(
            'PRODUCT_NOT_PUBLISHABLE',
            'Product name and digital type are required',
            'status',
          ),
        ),
      );
    }
    if (!row.digital_file_id) {
      throw new BadRequestException(
        JSON.stringify(
          apiError('PRODUCT_NOT_PUBLISHABLE', 'A digital delivery file is required', 'status'),
        ),
      );
    }
    await this.files.assertAttachable(tenantId, String(row.digital_file_id), 'digital_delivery');
    // ONB-004: fail-closed category admission. Missing/unknown/prohibited
    // categories cannot enter the public catalog even via a direct API call.
    await this.categoryPolicy.check(
      row.category as string | null | undefined,
      'publish',
      'product.publish',
    );
  }

  /** Server-validated status transition (list/unlist/archive/restore). */
  async changeStatus(
    userId: string,
    tenantId: string,
    id: string,
    target: string,
  ): Promise<ProductView> {
    return withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      const cur = await client.query(`SELECT * FROM product WHERE id=$1 AND tenant_id=$2`, [
        id,
        tenantId,
      ]);
      if ((cur.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('PRODUCT_NOT_FOUND', 'Product not found', 'status')),
        );
      }
      const row = cur.rows[0] as Record<string, unknown>;
      const from = row.status as string;
      if (!TRANSITIONS[from]?.includes(target)) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('PRODUCT_INVALID_STATE', `Cannot change ${from} -> ${target}`, 'status'),
          ),
        );
      }
      // Publishing requires an owned store, complete selling data and a
      // scanned-clean digital delivery file. This prevents "empty shell"
      // listings from entering the public purchase flow.
      if (target === 'active') {
        await this.assertPublishable(client, tenantId, row);
      }
      const archivedAt = target === 'archived' ? 'now()' : 'NULL';
      const r = await client.query(
        `UPDATE product SET status=$3, archived_at=${archivedAt}, updated_at=now()
          WHERE id=$1 AND tenant_id=$2 RETURNING *`,
        [id, tenantId, target],
      );
      return toView(r.rows[0]);
    });
  }
}
