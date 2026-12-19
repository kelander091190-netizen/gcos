import {
  Inject,
  Injectable,
  Optional,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import {
  S3Client,
  HeadObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { presignDownload } from './presign';
import {
  authorizeDownload,
  clampDownloadTtl,
  isLinkExpired,
  writeFileSecurityEvent,
  type DownloadCandidate,
} from './file-authorization';
import { classifyUpload, looksLikeText, sniffMagic } from './magic';
import { createHash } from 'node:crypto';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { newUlid, type FileScanJobData } from '@gcos/shared';
import { apiError } from '../common/api-error';
import { S3_CLIENT, S3_BUCKET } from './minio.module';
import { ScanQueueService } from './scan-queue';
import { FileQuotaError, FileQuotaService } from './file-quota.service';
import { BusinessMeteringBridge } from '../unified/business-metering.bridge';
import { UnifiedDomainError } from '../unified/unified.errors';
import {
  ALLOWED_COVER_TYPES,
  ALLOWED_DELIVERY_TYPES,
  ConfirmUploadDto,
  CreateUploadDto,
  FileView,
  UploadIntent,
} from './file.dto';

const PRESIGN_TTL = 15 * 60; // seconds

function toView(row: Record<string, unknown>): FileView {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    object_key: row.object_key as string,
    purpose: row.purpose as string,
    filename: row.filename as string,
    content_type: row.content_type as string,
    size_bytes: Number(row.size_bytes),
    sha256: (row.sha256 as string | null) ?? null,
    status: row.status as string,
    scan_status: row.scan_status as string,
    upload_attempt: Number(row.upload_attempt ?? 1),
    incoming_version_id: (row.incoming_version_id as string | null) ?? null,
    final_object_key: (row.final_object_key as string | null) ?? null,
    final_version_id: (row.final_version_id as string | null) ?? null,
    final_sha256: (row.final_sha256 as string | null) ?? null,
    final_size_bytes: row.final_size_bytes == null ? null : Number(row.final_size_bytes),
    scan_engine_version: (row.scan_engine_version as string | null) ?? null,
    scan_signature_version: (row.scan_signature_version as string | null) ?? null,
    scan_result_detail: (row.scan_result_detail as string | null) ?? null,
    scanned_at: row.scanned_at ? new Date(row.scanned_at as Date).toISOString() : null,
    created_at: new Date(row.created_at as Date).toISOString(),
    updated_at: new Date(row.updated_at as Date).toISOString(),
  };
}

function safeExt(contentType: string): string {
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'application/pdf': 'pdf',
    'application/zip': 'zip',
    'application/x-zip-compressed': 'zip',
    'text/plain': 'txt',
    'text/csv': 'csv',
    'application/json': 'json',
  };
  return map[contentType] ?? 'bin';
}

@Injectable()
export class FileService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    @Inject(S3_BUCKET) private readonly bucket: string,
    // R1.2: explicit DI tokens. Type-only injection relies on emitted
    // `design:paramtypes` metadata, which is stripped by esbuild-based runners
    // (vitest). Without tokens the metering bridge silently resolves to
    // undefined — a fail-open for business metering. Tokens make the wiring
    // deterministic under tsc AND esbuild.
    @Inject(ScanQueueService) private readonly scanQueue: ScanQueueService,
    @Optional() @Inject(FileQuotaService) private readonly quota?: FileQuotaService,
    @Optional() @Inject(BusinessMeteringBridge) private readonly metering?: BusinessMeteringBridge,
  ) {}

  /**
   * R1.2: file ids whose FILE_STORED reservation has already been released by
   * this process. The DB release itself is idempotent (RELEASED/EXPIRED/missing
   * -> no-op), but the in-process quota ledger has no such state machine, so a
   * repeated failing confirm must not decrement it a second time.
   */
  private readonly releasedReservations = new Set<string>();

  /**
   * R1.2 — release the reservation for a DEFINITE upload failure.
   *
   * Runs on an INDEPENDENT transaction (never inside the business write tx),
   * through the metering bridge, so a metering failure can never roll back the
   * business decision. Idempotent by contract:
   *   RESERVED                 -> RELEASED (real release)
   *   RELEASED / EXPIRED / none -> 'NONE'  (already safe)
   *   CONFIRMED                -> bridge throws USAGE_FORBIDDEN; swallowed here
   *                               so a replay against an already-metered
   *                               success can neither undo it nor mask the
   *                               original business result.
   * The in-memory quota is released only for failures we can confirm, and only
   * once per file id. `memoryReserved=false` is used by createUploadIntent
   * where the in-memory reserve has deliberately not happened yet.
   */
  private async releaseReservationOnFailure(
    tenantId: string,
    userId: string,
    fileId: string,
    sizeBytes: number,
    memoryReserved = true,
  ): Promise<void> {
    if (this.metering?.isEnabled()) {
      try {
        await withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) =>
          this.metering!.onBusinessFailureInTx(client, {
            tenantId,
            userId,
            action: 'FILE_STORED',
            businessRef: fileId,
          }),
        );
      } catch (error) {
        if (
          error instanceof UnifiedDomainError &&
          error.code === 'USAGE_FORBIDDEN' &&
          /CONFIRMED|ALREADY/i.test(error.message)
        ) {
          // Already metered: never release a confirmed reservation, never
          // touch the in-memory ledger for a business success.
          return;
        }
        throw error;
      }
    }
    if (!this.releasedReservations.has(fileId)) {
      this.releasedReservations.add(fileId);
      if (memoryReserved) this.quota?.release(tenantId, sizeBytes);
    }
  }

  /**
   * Create upload intent. Object key is an IMMUTABLE incoming key derived from a fresh
   * fileId + attempt number. The final (downloadable) key is never exposed to the browser.
   */
  async createUploadIntent(
    userId: string,
    tenantId: string,
    dto: CreateUploadDto,
  ): Promise<UploadIntent> {
    const allowed = dto.purpose === 'product_cover' ? ALLOWED_COVER_TYPES : ALLOWED_DELIVERY_TYPES;
    if (!allowed.has(dto.contentType)) {
      throw new BadRequestException(
        JSON.stringify(
          apiError('FILE_INVALID_TYPE', `contentType not allowed for ${dto.purpose}`, 'upload'),
        ),
      );
    }
    // FILE-006: capacity + abuse gate before any object key or DB row exists.
    if (this.quota) {
      try {
        this.quota.assertUploadAllowed({ tenantId, userId, sizeBytes: dto.sizeBytes });
      } catch (error) {
        if (error instanceof FileQuotaError) {
          throw new BadRequestException(
            JSON.stringify(apiError(error.code, error.message, 'upload')),
          );
        }
        throw error;
      }
    }
    const safeName = Array.from(dto.filename)
      .map((ch) => (ch === '/' || ch === '\\' || ch.charCodeAt(0) < 32 ? '_' : ch))
      .join('')
      .slice(0, 80);
    const id = newUlid();
    const uploadAttempt = 1;
    const objectKey = `tenants/${tenantId}/incoming/${id}/attempt-${uploadAttempt}.${safeExt(dto.contentType)}`;

    const file = await withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      // R1.1: reserve DB-level quota BEFORE the upload intent is issued, using
      // the server-observed declared size. Fails closed when over quota.
      await this.metering?.reserveInTx(client, {
        tenantId,
        userId,
        action: 'FILE_STORED',
        businessRef: id,
        sizeBytes: dto.sizeBytes,
      });
      const r = await client.query(
        `INSERT INTO file_object
           (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type, size_bytes,
            status, scan_status, upload_attempt)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending','pending',$9)
         RETURNING *`,
        [
          id,
          tenantId,
          userId,
          objectKey,
          dto.purpose,
          safeName,
          dto.contentType,
          dto.sizeBytes,
          uploadAttempt,
        ],
      );
      return toView(r.rows[0]);
    });

    let uploadUrl: string;
    try {
      const command = new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        ContentType: dto.contentType,
      });
      uploadUrl = await getSignedUrl(this.s3, command, { expiresIn: PRESIGN_TTL });
    } catch (error) {
      // R1.2: the DB reservation was created in the transaction above. If the
      // signed URL cannot be issued, this request is a definite failure:
      // release that reservation in an INDEPENDENT transaction. The in-memory
      // quota is reserved only AFTER a successful presign, so nothing leaks.
      await this.releaseReservationOnFailure(tenantId, userId, id, dto.sizeBytes, false).catch(
        () => undefined,
      );
      throw error;
    }
    this.quota?.reserve(tenantId, dto.sizeBytes);
    return {
      file,
      upload_url: uploadUrl,
      upload_headers: { 'Content-Type': dto.contentType },
      expires_in: PRESIGN_TTL,
    };
  }

  /**
   * Confirm upload: HEAD + read exact VersionId + compute SHA-256 from stored bytes.
   * Transitions to QUARANTINED (never available) and enqueues a scan job.
   * SHA-256 here is INTEGRITY ONLY — it is NOT an antivirus verdict.
   */
  async confirmUpload(
    userId: string,
    tenantId: string,
    fileId: string,
    dto: ConfirmUploadDto,
  ): Promise<FileView> {
    const file = await this.getOwned(userId, tenantId, fileId);
    if (file.status !== 'pending') {
      // R1.2: definite failure (e.g. a replay after confirm). The release helper
      // is a no-op for RELEASED/EXPIRED/missing and refuses to touch CONFIRMED.
      await this.releaseReservationOnFailure(tenantId, userId, fileId, file.size_bytes);
      throw new BadRequestException(
        JSON.stringify(apiError('FILE_NOT_READY', 'File is not in pending state', 'confirm')),
      );
    }
    let head;
    try {
      head = await this.s3.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: file.object_key }),
      );
    } catch {
      await this.releaseReservationOnFailure(tenantId, userId, fileId, file.size_bytes);
      throw new NotFoundException(
        JSON.stringify(
          apiError('FILE_NOT_FOUND', 'Uploaded object not found in storage', 'confirm'),
        ),
      );
    }
    const versionId = head.VersionId;
    if (!versionId) {
      // Versioning is mandatory for the immutable-scan design; fail closed.
      await this.releaseReservationOnFailure(tenantId, userId, fileId, file.size_bytes);
      throw new BadRequestException(
        JSON.stringify(apiError('FILE_NO_VERSION', 'Object versioning not available', 'confirm')),
      );
    }
    const actualSize = Number(head.ContentLength ?? -1);
    if (actualSize !== dto.sizeBytes || actualSize !== file.size_bytes) {
      await this.releaseReservationOnFailure(tenantId, userId, fileId, file.size_bytes);
      throw new BadRequestException(
        JSON.stringify(apiError('VALIDATION_ERROR', 'Object size mismatch', 'confirm')),
      );
    }
    if ((head.ContentType ?? '') !== file.content_type || dto.contentType !== file.content_type) {
      await this.releaseReservationOnFailure(tenantId, userId, fileId, file.size_bytes);
      throw new BadRequestException(
        JSON.stringify(apiError('VALIDATION_ERROR', 'Object content type mismatch', 'confirm')),
      );
    }

    let obj;
    try {
      obj = await this.s3.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: file.object_key,
          VersionId: versionId,
        }),
      );
    } catch (error) {
      // R1.2: an unreadable object is a definite failure; release and rethrow
      // the original storage error (no usage may be metered for it).
      await this.releaseReservationOnFailure(tenantId, userId, fileId, file.size_bytes);
      throw error;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of obj.Body as AsyncIterable<Uint8Array>)
      chunks.push(Buffer.from(chunk));
    const bytes = Buffer.concat(chunks);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (dto.sha256 && dto.sha256 !== sha256) {
      await this.releaseReservationOnFailure(tenantId, userId, fileId, file.size_bytes);
      throw new BadRequestException(
        JSON.stringify(apiError('VALIDATION_ERROR', 'sha256 mismatch', 'confirm')),
      );
    }

    // Server-side file security: declared MIME vs magic bytes vs extension vs
    // per-purpose size limit. Failure is persisted as a quarantined, blocked
    // file with an append-only security event; it is never enqueued for scan
    // and never becomes downloadable.
    const allowedTypes =
      file.purpose === 'product_cover' ? ALLOWED_COVER_TYPES : ALLOWED_DELIVERY_TYPES;
    const verdict = classifyUpload({
      purpose: file.purpose,
      filename: file.filename,
      contentType: file.content_type,
      sizeBytes: actualSize,
      bytes,
      allowedTypes,
    });
    if (!verdict.ok) {
      const detected =
        sniffMagic(bytes) ?? (looksLikeText(bytes) ? 'text/plain' : 'application/octet-stream');
      const ext = file.filename.includes('.') ? file.filename.split('.').pop()!.toLowerCase() : '';
      const blocked = await withTenant(
        this.pool,
        { tenantId, userId },
        async (client: PoolClient) => {
          const reason = `BLOCKED:${verdict.code}: ${verdict.message}`;
          const r = await client.query(
            `UPDATE file_object SET
             status='quarantined', scan_status='error', sha256=$3, incoming_version_id=$4,
             detected_mime=$5, extension=$6, quarantine_reason=$7, scan_result_detail=$7,
             updated_at=now()
           WHERE id=$1 AND tenant_id=$2 AND status='pending' RETURNING *`,
            [fileId, tenantId, sha256, versionId, detected, ext, reason.slice(0, 500)],
          );
          if ((r.rowCount ?? 0) === 0) {
            throw new NotFoundException(
              JSON.stringify(apiError('FILE_NOT_FOUND', 'File not found', 'confirm')),
            );
          }
          await writeFileSecurityEvent(client, {
            tenantId,
            fileId,
            eventType: verdict.code,
            detail: {
              message: verdict.message,
              declared: file.content_type,
              detected,
              filename: file.filename,
            },
            actorId: userId,
            actorRole: null,
            resourceType: 'file_object',
            resourceId: fileId,
            requestId: null,
          });
          return toView(r.rows[0]);
        },
      );
      // R1.2: the verdict is now durably persisted. Release the reservation on
      // an INDEPENDENT transaction so a metering error cannot roll back the
      // security decision (no usage is appended for a blocked upload).
      await this.releaseReservationOnFailure(tenantId, userId, fileId, actualSize);
      return blocked;
    }

    // Quarantine with exact version binding; do NOT mark available.
    const quarantined = await withTenant(
      this.pool,
      { tenantId, userId },
      async (client: PoolClient) => {
        const r = await client.query(
          `UPDATE file_object SET
           status='quarantined', scan_status='pending', sha256=$3, incoming_version_id=$4,
           detected_mime=$5, extension=$6, quarantine_reason=NULL, updated_at=now()
         WHERE id=$1 AND tenant_id=$2 AND status='pending' RETURNING *`,
          [fileId, tenantId, sha256, versionId, verdict.detectedMime, verdict.extension],
        );
        if ((r.rowCount ?? 0) === 0) {
          throw new NotFoundException(
            JSON.stringify(apiError('FILE_NOT_FOUND', 'File not found', 'confirm')),
          );
        }
        // R1.1: the object is now durably persisted (HEAD + SHA verified).
        // Confirm the DB-level quota reservation and append trusted usage in
        // THIS SAME transaction, so success + metering can never diverge.
        await this.metering?.onBusinessSuccessInTx(client, {
          tenantId,
          userId,
          action: 'FILE_STORED',
          businessRef: fileId,
          sizeBytes: actualSize,
        });
        return toView(r.rows[0]);
      },
    );

    const job: FileScanJobData = {
      fileId,
      tenantId,
      uploadAttempt: file.upload_attempt,
      objectKey: file.object_key,
      versionId,
      expectedSha256: sha256,
      expectedSizeBytes: actualSize,
      contentType: file.content_type,
      jobId: `scan-${fileId}-a${file.upload_attempt}-v${versionId}`,
    };
    this.quota?.commit(tenantId, actualSize);
    await this.scanQueue.enqueue(job);
    return quarantined;
  }

  /**
   * Re-scan an isolated file (quarantined/blocked/failed). Creates a NEW upload attempt
   * with a fresh incoming object: server copies the last known source bytes to a new
   * immutable incoming key, resets state to quarantined/pending, and enqueues a fresh scan.
   * Used for legacy files (isolated by migration 0005) and locally re-uploaded test files.
   * Never deletes business data.
   */
  async rescan(userId: string, tenantId: string, fileId: string): Promise<FileView> {
    const file = await this.getOwned(userId, tenantId, fileId);
    if (!['quarantined', 'blocked', 'failed'].includes(file.status)) {
      throw new BadRequestException(
        JSON.stringify(
          apiError('FILE_NOT_READY', 'File cannot be rescanned from this state', 'rescan'),
        ),
      );
    }
    const newAttempt = file.upload_attempt + 1;
    const ext = safeExt(file.content_type);
    const newKey = `tenants/${tenantId}/incoming/${fileId}/attempt-${newAttempt}.${ext}`;

    // Recover scan source bytes from the exact immutable version of the last verified
    // source. Reading a key without VersionId could pick up a newer overwrite.
    const finalSource =
      file.final_object_key && file.final_version_id
        ? { Key: file.final_object_key, VersionId: file.final_version_id }
        : { Key: file.object_key, VersionId: file.incoming_version_id ?? undefined };
    let bytes: Buffer;
    try {
      const obj = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, ...finalSource }));
      const chunks: Buffer[] = [];
      for await (const chunk of obj.Body as AsyncIterable<Uint8Array>)
        chunks.push(Buffer.from(chunk));
      bytes = Buffer.concat(chunks);
    } catch {
      throw new NotFoundException(
        JSON.stringify(apiError('FILE_NOT_FOUND', 'Scan source object not found', 'rescan')),
      );
    }
    const copy = await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: newKey,
        Body: bytes,
        ContentType: file.content_type,
      }),
    );
    const versionId = copy.VersionId;
    if (!versionId) {
      throw new BadRequestException(
        JSON.stringify(apiError('FILE_NO_VERSION', 'Object versioning not available', 'rescan')),
      );
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');

    const updated = await withTenant(
      this.pool,
      { tenantId, userId },
      async (client: PoolClient) => {
        const r = await client.query(
          `UPDATE file_object SET
           object_key=$3, upload_attempt=$4, incoming_version_id=$5, sha256=$6, size_bytes=$7,
           status='quarantined', scan_status='pending',
           final_object_key=NULL, final_version_id=NULL, final_sha256=NULL, final_size_bytes=NULL,
           scan_result_detail=NULL, scan_job_id=NULL, scanned_at=NULL, updated_at=now()
         WHERE id=$1 AND tenant_id=$2 RETURNING *`,
          [fileId, tenantId, newKey, newAttempt, versionId, sha256, bytes.length],
        );
        return toView(r.rows[0]);
      },
    );

    const job: FileScanJobData = {
      fileId,
      tenantId,
      uploadAttempt: newAttempt,
      objectKey: newKey,
      versionId,
      expectedSha256: sha256,
      expectedSizeBytes: bytes.length,
      contentType: file.content_type,
      jobId: `scan-${fileId}-a${newAttempt}-v${versionId}`,
    };
    await this.scanQueue.enqueue(job);
    return updated;
  }

  /**
   * Generate a presigned GET only after ALL authorization checks pass.
   *
   * fileId is NOT an authorization. Every call re-evaluates identity, tenant,
   * merchant binding, business resource authorization, file security state
   * (ONLY `available` + `clean`), access purpose and link lifetime. Any denial
   * is a 403 plus an append-only file_security_event(DOWNLOAD_DENIED) row with
   * a reason_code from DOWNLOAD_DENY_REASONS.
   */
  async getDownloadUrl(
    userId: string,
    tenantId: string,
    fileId: string,
    meta?: { role?: string; requestId?: string },
  ): Promise<{ file: FileView; download_url: string; expires_in: number; expires_at: string }> {
    const role = meta?.role ?? 'member';
    const requestId = meta?.requestId ?? null;
    const ttl = clampDownloadTtl(PRESIGN_TTL);
    const nowMs = Date.now();

    const evaluated = await withTenant(
      this.pool,
      { tenantId, userId },
      async (client: PoolClient) => {
        const r = await client.query(
          `SELECT f.*,
                EXISTS (
                  SELECT 1 FROM product p
                   WHERE p.tenant_id = f.tenant_id AND p.status <> 'archived'
                     AND (p.cover_file_id = f.id OR p.digital_file_id = f.id)
                ) AS resource_bound
           FROM file_object f
          WHERE f.id = $1 AND f.tenant_id = $2`,
          [fileId, tenantId],
        );
        const row = r.rows[0] as Record<string, unknown> | undefined;
        const candidate = row ? (row as unknown as DownloadCandidate) : null;
        const decision = authorizeDownload(candidate, {
          tenantId,
          userId,
          role,
          resourceBound: Boolean(row?.resource_bound),
          canDownload: role !== 'buyer',
        });
        if (!decision.allowed) {
          await writeFileSecurityEvent(client, {
            tenantId,
            fileId,
            eventType: 'DOWNLOAD_DENIED',
            reasonCode: decision.reason,
            detail: {
              message: 'download denied',
              file_present: Boolean(row),
              file_status: row?.status ?? null,
              scan_status: row?.scan_status ?? null,
              purpose: row?.purpose ?? null,
              resource_bound: Boolean(row?.resource_bound),
            },
            actorId: userId,
            actorRole: role,
            resourceType: 'file_object',
            resourceId: fileId,
            requestId,
          });
          return { allowed: false as const, reason: decision.reason };
        }
        return { allowed: true as const, file: toView(row as Record<string, unknown>) };
      },
    );

    if (!evaluated.allowed) {
      // Uniform 403: the caller learns nothing about which check failed; the
      // precise reason lives only in the append-only security event.
      throw new ForbiddenException(
        JSON.stringify(
          apiError(
            'FILE_ACCESS_DENIED',
            'File is not authorized for download',
            requestId ?? 'download',
          ),
        ),
      );
    }

    const expiresAtMs = nowMs + ttl * 1000;
    if (isLinkExpired(expiresAtMs, Date.now())) {
      await this.recordLinkExpired(tenantId, userId, role, fileId, requestId);
      throw new ForbiddenException(
        JSON.stringify(
          apiError(
            'FILE_ACCESS_DENIED',
            'File is not authorized for download',
            requestId ?? 'download',
          ),
        ),
      );
    }

    const result = evaluated.file;
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: result.final_object_key!,
      VersionId: result.final_version_id!,
    });
    let downloadUrl: string;
    try {
      downloadUrl = await presignDownload(this.s3, command, ttl);
    } catch {
      // A link that cannot be issued within its lifetime is treated as expired.
      await this.recordLinkExpired(tenantId, userId, role, fileId, requestId);
      throw new ForbiddenException(
        JSON.stringify(
          apiError(
            'FILE_ACCESS_DENIED',
            'File is not authorized for download',
            requestId ?? 'download',
          ),
        ),
      );
    }
    return {
      file: result,
      download_url: downloadUrl,
      expires_in: ttl,
      expires_at: new Date(expiresAtMs).toISOString(),
    };
  }

  private async recordLinkExpired(
    tenantId: string,
    userId: string,
    role: string,
    fileId: string,
    requestId: string | null,
  ): Promise<void> {
    await withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      await writeFileSecurityEvent(client, {
        tenantId,
        fileId,
        eventType: 'DOWNLOAD_DENIED',
        reasonCode: 'LINK_EXPIRED',
        detail: { message: 'download link lifetime exceeded' },
        actorId: userId,
        actorRole: role,
        resourceType: 'file_object',
        resourceId: fileId,
        requestId,
      });
    }).catch(() => undefined);
  }

  async list(userId: string, tenantId: string): Promise<FileView[]> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT * FROM file_object WHERE tenant_id=$1 ORDER BY created_at DESC`,
        [tenantId],
      );
      return r.rows.map(toView);
    });
  }

  /** Read a file owned by the authenticated tenant (RLS enforced). */
  async getOwned(userId: string, tenantId: string, fileId: string): Promise<FileView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(`SELECT * FROM file_object WHERE id=$1 AND tenant_id=$2`, [
        fileId,
        tenantId,
      ]);
      if ((r.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('FILE_NOT_FOUND', 'File not found', 'read')),
        );
      }
      return toView(r.rows[0]);
    });
  }

  /**
   * Attachment guard: file must be same tenant + available + clean + correct purpose.
   * Rejects unscanned / scanning / infected / skipped / error / blocked files.
   */
  async assertAttachable(tenantId: string, fileId: string, purpose: string): Promise<void> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const r = await client.query(
        `SELECT status, scan_status, purpose FROM file_object WHERE id=$1 AND tenant_id=$2`,
        [fileId, tenantId],
      );
      const row = r.rows[0];
      if (
        (r.rowCount ?? 0) === 0 ||
        row.status !== 'available' ||
        row.scan_status !== 'clean' ||
        row.purpose !== purpose
      ) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('FILE_NOT_READY', 'File not attachable (must be scanned clean)', 'attach'),
          ),
        );
      }
    });
  }
}
