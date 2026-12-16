import { Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import type { PoolClient } from 'pg';
import { ACTIVE_DISTRIBUTION_STATUSES, type ScanStatus } from './media.constants';
import { mediaError } from './media.errors';
import { escapeLikePattern, normalizePagination, toSafeNumber } from './media.logic';
import {
  MediaRepository,
  paginationMeta,
  type MediaActor,
  type MediaWriteContext,
} from './media.repository';
import type {
  CreateAssetVersionDto,
  ImportAssetDto,
  ListAssetsQueryDto,
  ReviewAssetDto,
  UpdateAssetDto,
} from './media.dto';

/**
 * Content asset registry. Media stores metadata ONLY; bytes stay in the files
 * module (MinIO) and version rows keep a logical reference to file_object.id.
 *
 * Lifecycle:
 *   import/version with a CLEAN scan -> asset ACTIVE (DRAFT otherwise)
 *   archive  : ARCHIVED (blocked while active distributions exist; idempotent)
 *   delete   : soft delete (status DELETED + deleted_at), blocked while active
 *              distributions exist; row is never physically removed (no DELETE grant)
 * Publishing (worker) always re-checks that the CURRENT version's scan_status is CLEAN.
 */

const ASSET_SELECT = `
  SELECT a.id, a.title, a.description, a.category, a.tags, a.cover_file_id, a.status, a.review_status,
         a.current_version, a.source_type, a.created_by, a.created_at, a.updated_at, a.archived_at,
         v.scan_status  AS current_scan_status,
         v.file_name    AS current_file_name,
         v.content_type AS current_content_type,
         v.size_bytes   AS current_size_bytes,
         v.sha256       AS current_sha256
    FROM media_asset a
    LEFT JOIN media_asset_version v
      ON v.asset_id = a.id AND v.version_no = a.current_version`;

const VERSION_COLUMNS =
  'id, asset_id, version_no, file_id, file_name, content_type, size_bytes, sha256, scan_status, created_at';

export function mapAsset(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? null,
    category: row.category ?? null,
    tags: Array.isArray(row.tags) ? row.tags : [],
    cover_file_id: row.cover_file_id ?? null,
    status: row.status,
    review_status: row.review_status,
    current_version: toSafeNumber(row.current_version, 1),
    source_type: row.source_type,
    created_by: row.created_by ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    archived_at: row.archived_at ?? null,
    current_scan_status: row.current_scan_status ?? null,
    current_file_name: row.current_file_name ?? null,
    current_content_type: row.current_content_type ?? null,
    current_size_bytes:
      row.current_size_bytes === null || row.current_size_bytes === undefined
        ? null
        : toSafeNumber(row.current_size_bytes),
    current_sha256: row.current_sha256 ?? null,
  };
}

export function mapAssetVersion(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    asset_id: row.asset_id,
    version_no: toSafeNumber(row.version_no),
    file_id: row.file_id,
    file_name: row.file_name,
    content_type: row.content_type,
    size_bytes: toSafeNumber(row.size_bytes),
    sha256: row.sha256 ?? null,
    scan_status: row.scan_status,
    created_at: row.created_at,
  };
}

/**
 * Map file_object.scan_status -> media scan_status.
 *   clean   -> CLEAN
 *   pending -> PENDING_SCAN
 *   skipped -> SCAN_FAILED (fail-closed: a skipped scan is NOT proof of clean)
 */
export function mapFileScanStatus(fileScanStatus: string): ScanStatus {
  if (fileScanStatus === 'clean') return 'CLEAN';
  if (fileScanStatus === 'pending') return 'PENDING_SCAN';
  if (fileScanStatus === 'skipped') return 'SCAN_FAILED';
  return 'PENDING_SCAN';
}

interface FileRow {
  id: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  sha256: string | null;
  scan_status: string;
}

interface FileMeta {
  file_name: string;
  content_type: string;
  size_bytes: number;
  sha256: string | null;
  scan_status: ScanStatus;
}

@Injectable()
export class MediaAssetsService {
  constructor(private readonly repo: MediaRepository) {}

  private async loadFile(client: PoolClient, tenantId: string, fileId: string): Promise<FileRow | null> {
    const result = await client.query(
      `SELECT id, filename, content_type, size_bytes, sha256, status, scan_status
         FROM file_object
        WHERE id = $1 AND tenant_id = $2`,
      [fileId, tenantId],
    );
    if (result.rowCount === 0) return null;
    const row = result.rows[0];
    if (String(row.status) === 'failed') {
      throw mediaError.fileNotReady('File object is in failed state and cannot be attached');
    }
    return {
      id: String(row.id),
      file_name: String(row.filename),
      content_type: String(row.content_type),
      size_bytes: toSafeNumber(row.size_bytes),
      sha256: (row.sha256 as string | null) ?? null,
      scan_status: String(row.scan_status),
    };
  }

  /** Authoritative metadata comes from file_object when it exists; otherwise the DTO values are used. */
  private resolveFileMeta(file: FileRow | null, dto: CreateAssetVersionDto | ImportAssetDto): FileMeta {
    if (file) {
      return {
        file_name: file.file_name,
        content_type: file.content_type,
        size_bytes: file.size_bytes,
        sha256: file.sha256,
        scan_status: mapFileScanStatus(file.scan_status),
      };
    }
    return {
      file_name: dto.file_name,
      content_type: dto.content_type,
      size_bytes: toSafeNumber(dto.size_bytes),
      sha256: dto.sha256 ?? null,
      scan_status: 'PENDING_SCAN',
    };
  }

  private async loadDetail(
    client: PoolClient,
    tenantId: string,
    assetId: string,
  ): Promise<Record<string, unknown>> {
    const asset = await client.query(
      `${ASSET_SELECT} WHERE a.tenant_id = $1 AND a.id = $2 AND a.status <> 'DELETED'`,
      [tenantId, assetId],
    );
    if (asset.rowCount === 0) throw mediaError.notFound('Asset');
    const versions = await client.query(
      `SELECT ${VERSION_COLUMNS} FROM media_asset_version
        WHERE tenant_id = $1 AND asset_id = $2
        ORDER BY version_no DESC`,
      [tenantId, assetId],
    );
    return { ...mapAsset(asset.rows[0]), versions: versions.rows.map(mapAssetVersion) };
  }

  async listAssets(actor: MediaActor, query: ListAssetsQueryDto): Promise<Record<string, unknown>> {
    const { page, pageSize, offset } = normalizePagination(query.page, query.page_size, {
      maxPageSize: 100,
      defaultPageSize: 20,
    });
    return this.repo.readTenant(actor, async (client) => {
      const params: unknown[] = [actor.tenantId];
      const where: string[] = ['a.tenant_id = $1'];
      if (query.status) {
        params.push(query.status);
        where.push(`a.status = $${params.length}`);
      } else {
        where.push(`a.status <> 'DELETED'`);
      }
      if (query.q) {
        params.push(`%${escapeLikePattern(query.q)}%`);
        where.push(`a.title ILIKE $${params.length} ESCAPE '\\'`);
      }
      if (query.tag) {
        params.push(query.tag);
        where.push(`$${params.length} = ANY(a.tags)`);
      }
      const whereSql = where.join(' AND ');
      const totalResult = await client.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM media_asset a WHERE ${whereSql}`,
        params,
      );
      const total = toSafeNumber(totalResult.rows[0]?.total);
      const rows = await client.query(
        `${ASSET_SELECT} WHERE ${whereSql}
          ORDER BY a.created_at DESC, a.id DESC
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      );
      return {
        items: rows.rows.map(mapAsset),
        pagination: paginationMeta(page, pageSize, total),
      };
    });
  }

  async getAsset(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.repo.readTenant(actor, (client) => this.loadDetail(client, actor.tenantId, id));
  }

  private async insertAssetWithVersion(
    client: PoolClient,
    ctx: MediaWriteContext,
    asset: {
      title: string;
      description: string | null;
      category: string | null;
      tags: string[];
      sourceType: string;
    },
    meta: FileMeta,
    fileId: string,
  ): Promise<string> {
    const assetId = newUlid();
    const versionId = newUlid();
    const status = meta.scan_status === 'CLEAN' ? 'ACTIVE' : 'DRAFT';
    await client.query(
      `INSERT INTO media_asset
         (id, tenant_id, merchant_id, title, description, category, tags, cover_file_id, status,
          review_status, current_version, source_type, created_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NULL,$8,'NOT_REQUIRED',1,$9,$10,now(),now())`,
      [
        assetId,
        ctx.tenantId,
        ctx.merchantId,
        asset.title,
        asset.description,
        asset.category,
        asset.tags,
        status,
        asset.sourceType,
        ctx.userId,
      ],
    );
    await client.query(
      `INSERT INTO media_asset_version
         (id, asset_id, tenant_id, merchant_id, version_no, file_id, file_name, content_type, size_bytes, sha256, scan_status, created_at)
       VALUES ($1,$2,$3,$4,1,$5,$6,$7,$8,$9,$10,now())`,
      [
        versionId,
        assetId,
        ctx.tenantId,
        ctx.merchantId,
        fileId,
        meta.file_name,
        meta.content_type,
        meta.size_bytes,
        meta.sha256,
        meta.scan_status,
      ],
    );
    return assetId;
  }

  async importAsset(actor: MediaActor, dto: ImportAssetDto): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const file = await this.loadFile(client, ctx.tenantId, dto.file_id);
      const meta = this.resolveFileMeta(file, dto);
      const assetId = await this.insertAssetWithVersion(
        client,
        ctx,
        {
          title: dto.title,
          description: dto.description ?? null,
          category: dto.category ?? null,
          tags: dto.tags ?? [],
          sourceType: dto.source_type ?? 'IMPORT',
        },
        meta,
        dto.file_id,
      );
      return this.loadDetail(client, ctx.tenantId, assetId);
    });
  }

  private async lockAsset(
    client: PoolClient,
    tenantId: string,
    assetId: string,
  ): Promise<{ status: string; current_version: number }> {
    const result = await client.query(
      `SELECT status, current_version FROM media_asset
        WHERE tenant_id = $1 AND id = $2 AND status <> 'DELETED'
        FOR UPDATE`,
      [tenantId, assetId],
    );
    if (result.rowCount === 0) throw mediaError.notFound('Asset');
    return {
      status: String(result.rows[0].status),
      current_version: toSafeNumber(result.rows[0].current_version, 1),
    };
  }

  private async hasActiveDistributions(client: PoolClient, tenantId: string, assetId: string): Promise<boolean> {
    const result = await client.query(
      `SELECT 1 FROM media_distribution
        WHERE tenant_id = $1 AND asset_id = $2 AND status = ANY($3::text[])
        LIMIT 1`,
      [tenantId, assetId, [...ACTIVE_DISTRIBUTION_STATUSES]],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async updateAsset(actor: MediaActor, id: string, dto: UpdateAssetDto): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const locked = await this.lockAsset(client, ctx.tenantId, id);
      if (locked.status === 'ARCHIVED') {
        throw mediaError.stateConflict('Archived assets cannot be edited');
      }
      const sets: string[] = [];
      const params: unknown[] = [ctx.tenantId, id];
      const push = (column: string, value: unknown): void => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (dto.title !== undefined) push('title', dto.title);
      if (dto.description !== undefined) push('description', dto.description);
      if (dto.category !== undefined) push('category', dto.category);
      if (dto.tags !== undefined) push('tags', dto.tags);
      if (dto.cover_file_id !== undefined) {
        if (dto.cover_file_id !== null) {
          const file = await client.query(
            `SELECT 1 FROM file_object WHERE id = $1 AND tenant_id = $2`,
            [dto.cover_file_id, ctx.tenantId],
          );
          if (file.rowCount === 0) throw mediaError.notFound('Cover file');
        }
        push('cover_file_id', dto.cover_file_id);
      }
      if (sets.length > 0) {
        await client.query(
          `UPDATE media_asset SET ${sets.join(', ')}, updated_at = now()
            WHERE tenant_id = $1 AND id = $2`,
          params,
        );
      }
      return this.loadDetail(client, ctx.tenantId, id);
    });
  }

  async archiveAsset(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const locked = await this.lockAsset(client, ctx.tenantId, id);
      if (locked.status === 'ARCHIVED') return this.loadDetail(client, ctx.tenantId, id);
      if (await this.hasActiveDistributions(client, ctx.tenantId, id)) {
        throw mediaError.stateConflict('Asset has active distributions; cancel them before archiving');
      }
      await client.query(
        `UPDATE media_asset SET status = 'ARCHIVED', archived_at = now(), updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [ctx.tenantId, id],
      );
      return this.loadDetail(client, ctx.tenantId, id);
    });
  }

  async deleteAsset(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      await this.lockAsset(client, ctx.tenantId, id);
      if (await this.hasActiveDistributions(client, ctx.tenantId, id)) {
        throw mediaError.stateConflict('Asset has active distributions; cancel them before deleting');
      }
      await client.query(
        `UPDATE media_asset SET status = 'DELETED', deleted_at = now(), updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [ctx.tenantId, id],
      );
      return { id, deleted: true, deleted_at: new Date().toISOString() };
    });
  }

  async createVersion(actor: MediaActor, id: string, dto: CreateAssetVersionDto): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const locked = await this.lockAsset(client, ctx.tenantId, id);
      if (locked.status === 'ARCHIVED') {
        throw mediaError.stateConflict('Archived assets cannot receive new versions');
      }
      const file = await this.loadFile(client, ctx.tenantId, dto.file_id);
      const meta = this.resolveFileMeta(file, dto);
      const versionNo = locked.current_version + 1;
      await client.query(
        `INSERT INTO media_asset_version
           (id, asset_id, tenant_id, merchant_id, version_no, file_id, file_name, content_type, size_bytes, sha256, scan_status, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now())`,
        [
          newUlid(),
          id,
          ctx.tenantId,
          ctx.merchantId,
          versionNo,
          dto.file_id,
          meta.file_name,
          meta.content_type,
          meta.size_bytes,
          meta.sha256,
          meta.scan_status,
        ],
      );
      await client.query(
        `UPDATE media_asset
            SET current_version = $3,
                status = CASE WHEN status = 'DRAFT' AND $4::text = 'CLEAN' THEN 'ACTIVE' ELSE status END,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [ctx.tenantId, id, versionNo, meta.scan_status],
      );
      return this.loadDetail(client, ctx.tenantId, id);
    });
  }

  async reviewAsset(actor: MediaActor, id: string, dto: ReviewAssetDto): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const locked = await this.lockAsset(client, ctx.tenantId, id);
      if (locked.status === 'ARCHIVED') {
        throw mediaError.stateConflict('Archived assets cannot be reviewed');
      }
      await client.query(
        `UPDATE media_asset SET review_status = $3, updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [ctx.tenantId, id, dto.decision],
      );
      return this.loadDetail(client, ctx.tenantId, id);
    });
  }
}
