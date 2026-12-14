import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { isUlid, newUlid } from '@gcos/shared';
import type { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withAuthenticatedTenant } from '../db/database.module';
import { IdentityDomainError } from './identity.errors';
import {
  IDENTITY_STORAGE,
  type IdentityStoragePort,
  type RegisterIdentityObjectInput,
} from './identity.repository';
import {
  type IdentityAccessAction,
  type IdentityAccessAudit,
  type IdentityAccessResult,
  type IdentityDocumentPurpose,
  type IdentityObjectMetadata,
  isSha256,
} from './identity.types';

/**
 * AES-256-GCM encrypted identity document store.
 *
 * - Key material is read ONLY from IDENTITY_DOCUMENT_ENCRYPTION_KEY; crypto
 *   operations fail closed when it is absent or malformed.
 * - No public/signed download URL is ever produced. Object refs are opaque
 *   `identity-db://` pointers. Batch export is always denied.
 * - Delete is a metadata status transition only: no hard delete path exists.
 * - Metadata-only registration (used by the internal simulation service) does
 *   not require key material because it stores no bytes.
 */
export const IDENTITY_DOCUMENT_ENCRYPTION_KEY_ENV = 'IDENTITY_DOCUMENT_ENCRYPTION_KEY';
export const IDENTITY_OBJECT_REF_PREFIX = 'identity-db://';
export const IDENTITY_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ALLOWED_IDENTITY_CONTENT_TYPES = new Set([
  'application/json',
  'application/pdf',
  'image/png',
  'image/jpeg',
]);

const OBJECT_COLUMNS =
  'object_id, tenant_id, case_id, purpose, object_ref, sha256, size_bytes, content_type, ' +
  'version, policy_version, status, created_at, updated_at';
const AUDIT_COLUMNS =
  'id, tenant_id, actor_ref, action, object_id, case_id, purpose, result, policy_version, created_at';

type DbRow = Record<string, unknown>;

function row(value: unknown): DbRow {
  if (!value || typeof value !== 'object') {
    throw new IdentityDomainError(
      'IDENTITY_EVIDENCE_INVALID',
      'identity store: invalid database row',
      500,
    );
  }
  return value as DbRow;
}

function str(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new IdentityDomainError(
      'IDENTITY_EVIDENCE_INVALID',
      `identity store: ${field} must be a non-empty string`,
      500,
    );
  }
  return value;
}

function integer(value: unknown, field: string): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new IdentityDomainError(
      'IDENTITY_EVIDENCE_INVALID',
      `identity store: ${field} must be an integer`,
      500,
    );
  }
  return parsed;
}

function iso(value: unknown, field: string): string {
  const date = value instanceof Date ? value : new Date(str(value, field));
  if (Number.isNaN(date.getTime())) {
    throw new IdentityDomainError(
      'IDENTITY_EVIDENCE_INVALID',
      `identity store: ${field} is not a timestamp`,
      500,
    );
  }
  return date.toISOString();
}

function nullableStr(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

export function mapObjectRow(value: unknown): IdentityObjectMetadata {
  const r = row(value);
  return {
    objectId: str(r.object_id, 'object_id'),
    tenantId: str(r.tenant_id, 'tenant_id'),
    caseId: str(r.case_id, 'case_id'),
    purpose: str(r.purpose, 'purpose') as IdentityDocumentPurpose,
    objectRef: str(r.object_ref, 'object_ref'),
    sha256: str(r.sha256, 'sha256'),
    sizeBytes: integer(r.size_bytes, 'size_bytes'),
    contentType: str(r.content_type, 'content_type'),
    version: integer(r.version, 'version'),
    policyVersion: integer(r.policy_version, 'policy_version'),
    status: str(r.status, 'status') as IdentityObjectMetadata['status'],
    createdAt: iso(r.created_at, 'created_at'),
    updatedAt: iso(r.updated_at, 'updated_at'),
  };
}

export function mapAuditRow(value: unknown): IdentityAccessAudit {
  const r = row(value);
  return {
    id: str(r.id, 'id'),
    tenantId: str(r.tenant_id, 'tenant_id'),
    actorRef: str(r.actor_ref, 'actor_ref'),
    action: str(r.action, 'action') as IdentityAccessAction,
    objectId: nullableStr(r.object_id),
    caseId: nullableStr(r.case_id),
    purpose: nullableStr(r.purpose) as IdentityDocumentPurpose | null,
    result: str(r.result, 'result') as IdentityAccessResult,
    policyVersion: integer(r.policy_version, 'policy_version'),
    createdAt: iso(r.created_at, 'created_at'),
  };
}

/** Base64 (32 bytes) or 64-hex-char key only. Never falls back to a default. */
export function loadIdentityDocumentEncryptionKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const raw = env[IDENTITY_DOCUMENT_ENCRYPTION_KEY_ENV];
  if (!raw || typeof raw !== 'string') {
    throw new IdentityDomainError(
      'IDENTITY_STORAGE_UNAVAILABLE',
      'IDENTITY_DOCUMENT_ENCRYPTION_KEY is required for encrypted document operations',
      503,
    );
  }
  let key: Buffer;
  try {
    key = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  } catch {
    key = Buffer.alloc(0);
  }
  if (key.length !== 32) {
    throw new IdentityDomainError(
      'IDENTITY_STORAGE_UNAVAILABLE',
      'IDENTITY_DOCUMENT_ENCRYPTION_KEY must encode exactly 32 bytes',
      503,
    );
  }
  return key;
}

export interface EncryptedIdentityDocument {
  readonly iv: Buffer;
  readonly authTag: Buffer;
  readonly ciphertext: Buffer;
  readonly sha256: string;
  readonly sizeBytes: number;
}

export function sha256Bytes(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function encryptIdentityDocument(key: Buffer, plaintext: Buffer): EncryptedIdentityDocument {
  if (key.length !== 32) {
    throw new IdentityDomainError(
      'IDENTITY_STORAGE_UNAVAILABLE',
      'Encryption key must be 32 bytes',
      503,
    );
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    iv,
    authTag: cipher.getAuthTag(),
    ciphertext,
    sha256: sha256Bytes(plaintext),
    sizeBytes: plaintext.length,
  };
}

/** GCM authentication plus SHA-256 both must pass; no partial plaintext leaks. */
export function decryptIdentityDocument(
  key: Buffer,
  record: {
    readonly iv: Buffer;
    readonly authTag: Buffer;
    readonly ciphertext: Buffer;
    readonly sha256: string;
  },
): Buffer {
  try {
    if (
      key.length !== 32 ||
      record.iv.length !== 12 ||
      record.authTag.length !== 16 ||
      !isSha256(record.sha256)
    ) {
      throw new Error('IDENTITY_DOCUMENT_ENVELOPE_INVALID');
    }
    const decipher = createDecipheriv('aes-256-gcm', key, record.iv);
    decipher.setAuthTag(record.authTag);
    const plaintext = Buffer.concat([decipher.update(record.ciphertext), decipher.final()]);
    const actual = Buffer.from(sha256Bytes(plaintext), 'hex');
    if (!timingSafeEqual(actual, Buffer.from(record.sha256, 'hex'))) {
      throw new Error('IDENTITY_DOCUMENT_CHECKSUM_MISMATCH');
    }
    return plaintext;
  } catch {
    throw new IdentityDomainError(
      'IDENTITY_EVIDENCE_INVALID',
      'Identity document authentication or checksum failed',
      422,
    );
  }
}

function assertContentType(contentType: string): void {
  if (!ALLOWED_IDENTITY_CONTENT_TYPES.has(contentType)) {
    throw new IdentityDomainError(
      'IDENTITY_EVIDENCE_INVALID',
      'Evidence content type is not permitted',
      422,
    );
  }
}

function principal(tenantId: string, actorRef?: string): { tenantId: string; userId?: string } {
  return { tenantId, userId: actorRef && isUlid(actorRef) ? actorRef : undefined };
}

@Injectable()
export class EncryptedIdentityDocumentStore implements IdentityStoragePort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  private key(): Buffer {
    return loadIdentityDocumentEncryptionKey(process.env);
  }

  private run<T>(
    tenantId: string,
    actorRef: string | undefined,
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    return withAuthenticatedTenant(this.pool, principal(tenantId, actorRef), fn);
  }

  /** Metadata-only registration. No bytes, no key, no download URL. */
  async registerObject(input: RegisterIdentityObjectInput): Promise<IdentityObjectMetadata> {
    if (!isSha256(input.sha256)) {
      throw new IdentityDomainError('IDENTITY_EVIDENCE_INVALID', 'Invalid evidence SHA-256', 422);
    }
    if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes <= 0) {
      throw new IdentityDomainError('IDENTITY_EVIDENCE_INVALID', 'Invalid evidence size', 422);
    }
    assertContentType(input.contentType);
    const now = new Date().toISOString();
    const objectId = newUlid();
    return this.run(input.tenantId, undefined, async (client) => {
      const result = await client.query(
        `INSERT INTO public.identity_encrypted_object
          (object_id, tenant_id, case_id, purpose, object_ref, sha256, size_bytes,
           content_type, version, policy_version, status, iv, auth_tag, ciphertext,
           created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NULL,NULL,NULL,$12,$12)
         RETURNING ${OBJECT_COLUMNS}`,
        [
          objectId,
          input.tenantId,
          input.caseId,
          input.purpose,
          `${IDENTITY_OBJECT_REF_PREFIX}${objectId}`,
          input.sha256.toLowerCase(),
          input.sizeBytes,
          input.contentType,
          1,
          1,
          'METADATA_RECORDED',
          now,
        ],
      );
      return mapObjectRow(result.rows[0]);
    });
  }

  /** Internal encrypted byte storage. Caller must already hold document bytes. */
  async putObject(input: {
    tenantId: string;
    actorRef: string;
    caseId: string;
    purpose: IdentityDocumentPurpose;
    contentType: string;
    bytes: Buffer;
  }): Promise<IdentityObjectMetadata> {
    assertContentType(input.contentType);
    if (
      !Buffer.isBuffer(input.bytes) ||
      input.bytes.length === 0 ||
      input.bytes.length > IDENTITY_DOCUMENT_MAX_BYTES
    ) {
      throw new IdentityDomainError('IDENTITY_EVIDENCE_INVALID', 'Invalid document size', 422);
    }
    const envelope = encryptIdentityDocument(this.key(), input.bytes);
    const now = new Date().toISOString();
    const objectId = newUlid();
    return this.run(input.tenantId, input.actorRef, async (client) => {
      const result = await client.query(
        `INSERT INTO public.identity_encrypted_object
          (object_id, tenant_id, case_id, purpose, object_ref, sha256, size_bytes,
           content_type, version, policy_version, status, iv, auth_tag, ciphertext,
           created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15)
         RETURNING ${OBJECT_COLUMNS}`,
        [
          objectId,
          input.tenantId,
          input.caseId,
          input.purpose,
          `${IDENTITY_OBJECT_REF_PREFIX}${objectId}`,
          envelope.sha256,
          envelope.sizeBytes,
          input.contentType,
          1,
          1,
          'STORED_ENCRYPTED',
          envelope.iv,
          envelope.authTag,
          envelope.ciphertext,
          now,
        ],
      );
      return mapObjectRow(result.rows[0]);
    });
  }

  async readMetadata(
    tenantId: string,
    actorRef: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<IdentityObjectMetadata> {
    return this.run(tenantId, actorRef, async (client) => {
      const result = await client.query(
        `SELECT ${OBJECT_COLUMNS} FROM public.identity_encrypted_object
          WHERE object_id = $1 AND tenant_id = $2`,
        [objectId, tenantId],
      );
      const object = result.rows[0] ? mapObjectRow(result.rows[0]) : null;
      const authorized = Boolean(object && object.caseId === caseId && object.purpose === purpose);
      if (!object || !authorized) {
        await this.writeAudit(client, {
          tenantId,
          actorRef,
          action: 'VERIFY',
          objectId,
          caseId,
          purpose,
          result: 'DENIED_BY_POLICY',
        });
        throw new IdentityDomainError(
          'IDENTITY_ACCESS_DENIED',
          'Identity object access denied',
          403,
        );
      }
      await this.writeAudit(client, {
        tenantId,
        actorRef,
        action: 'VERIFY',
        objectId,
        caseId,
        purpose,
        result: 'ALLOWED_METADATA',
      });
      return object;
    });
  }

  /** Decrypt-and-verify without ever exposing bytes or a URL to the caller. */
  async verifyObjectIntegrity(
    tenantId: string,
    actorRef: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<{ object_id: string; sha256: string; integrity: 'VERIFIED' }> {
    return this.run(tenantId, actorRef, async (client) => {
      const result = await client.query(
        `SELECT object_id, tenant_id, case_id, purpose, sha256, iv, auth_tag, ciphertext
           FROM public.identity_encrypted_object WHERE object_id = $1 AND tenant_id = $2`,
        [objectId, tenantId],
      );
      const stored = result.rows[0] ? row(result.rows[0]) : null;
      const authorized = Boolean(
        stored &&
        str(stored.case_id, 'case_id') === caseId &&
        str(stored.purpose, 'purpose') === purpose &&
        Buffer.isBuffer(stored.iv) &&
        Buffer.isBuffer(stored.auth_tag) &&
        Buffer.isBuffer(stored.ciphertext),
      );
      if (!stored || !authorized) {
        await this.writeAudit(client, {
          tenantId,
          actorRef,
          action: 'VERIFY',
          objectId,
          caseId,
          purpose,
          result: 'DENIED_BY_POLICY',
        });
        throw new IdentityDomainError(
          'IDENTITY_ACCESS_DENIED',
          'Identity object access denied',
          403,
        );
      }
      try {
        decryptIdentityDocument(this.key(), {
          iv: stored.iv as Buffer,
          authTag: stored.auth_tag as Buffer,
          ciphertext: stored.ciphertext as Buffer,
          sha256: str(stored.sha256, 'sha256'),
        });
      } catch (error) {
        await this.writeAudit(client, {
          tenantId,
          actorRef,
          action: 'VERIFY',
          objectId,
          caseId,
          purpose,
          result: 'DENIED_BY_POLICY',
        });
        throw error;
      }
      await this.writeAudit(client, {
        tenantId,
        actorRef,
        action: 'VERIFY',
        objectId,
        caseId,
        purpose,
        result: 'ALLOWED_METADATA',
      });
      return { object_id: objectId, sha256: str(stored.sha256, 'sha256'), integrity: 'VERIFIED' };
    });
  }

  /** Never returns bytes or a URL. Audited as an unsupported request. */
  async requestDownload(
    tenantId: string,
    actorRef: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<{ object_id: string; delivery_mode: 'NOT_SUPPORTED_IN_SOURCE_IMPL'; reason: string }> {
    return this.run(tenantId, actorRef, async (client) => {
      const result = await client.query(
        `SELECT object_id, case_id, purpose FROM public.identity_encrypted_object
          WHERE object_id = $1 AND tenant_id = $2`,
        [objectId, tenantId],
      );
      const stored = result.rows[0] ? row(result.rows[0]) : null;
      const authorized = Boolean(
        stored &&
        str(stored.case_id, 'case_id') === caseId &&
        str(stored.purpose, 'purpose') === purpose,
      );
      await this.writeAudit(client, {
        tenantId,
        actorRef,
        action: 'DOWNLOAD',
        objectId,
        caseId,
        purpose,
        result: authorized ? 'NOT_SUPPORTED_IN_SOURCE_IMPL' : 'DENIED_BY_POLICY',
      });
      if (!authorized) {
        throw new IdentityDomainError(
          'IDENTITY_ACCESS_DENIED',
          'Identity object access denied',
          403,
        );
      }
      return {
        object_id: objectId,
        delivery_mode: 'NOT_SUPPORTED_IN_SOURCE_IMPL' as const,
        reason: 'ENCRYPTED_DOCUMENT_DELIVERY_NOT_SUPPORTED',
      };
    });
  }

  async requestExport(
    tenantId: string,
    actorRef: string,
    purpose: IdentityDocumentPurpose,
  ): Promise<{ allowed: false; reason: string }> {
    return this.run(tenantId, actorRef, async (client) => {
      await this.writeAudit(client, {
        tenantId,
        actorRef,
        action: 'EXPORT',
        objectId: null,
        caseId: null,
        purpose,
        result: 'DENIED_BY_POLICY',
      });
      return { allowed: false as const, reason: 'BATCH_EXPORT_DISABLED' };
    });
  }

  /** Status transition only. No ciphertext is deleted by this method. */
  async requestDelete(
    tenantId: string,
    actorRef: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<IdentityObjectMetadata> {
    return this.run(tenantId, actorRef, async (client) => {
      const result = await client.query(
        `UPDATE public.identity_encrypted_object SET status = 'DELETE_REQUESTED', updated_at = now()
          WHERE object_id = $1 AND tenant_id = $2 AND case_id = $3 AND purpose = $4
          RETURNING ${OBJECT_COLUMNS}`,
        [objectId, tenantId, caseId, purpose],
      );
      if (!result.rows[0]) {
        await this.writeAudit(client, {
          tenantId,
          actorRef,
          action: 'DELETE_REQUEST',
          objectId,
          caseId,
          purpose,
          result: 'DENIED_BY_POLICY',
        });
        throw new IdentityDomainError(
          'IDENTITY_ACCESS_DENIED',
          'Identity object access denied',
          403,
        );
      }
      await this.writeAudit(client, {
        tenantId,
        actorRef,
        action: 'DELETE_REQUEST',
        objectId,
        caseId,
        purpose,
        result: 'REQUESTED',
      });
      return mapObjectRow(result.rows[0]);
    });
  }

  async listAudit(tenantId: string, actorRef?: string): Promise<IdentityAccessAudit[]> {
    return this.run(tenantId, actorRef, async (client) => {
      const result = await client.query(
        `SELECT ${AUDIT_COLUMNS} FROM public.identity_access_audit
          WHERE tenant_id = $1 ${actorRef ? 'AND actor_ref = $2' : ''}
          ORDER BY created_at ASC, id ASC`,
        actorRef ? [tenantId, actorRef] : [tenantId],
      );
      return result.rows.map(mapAuditRow);
    });
  }

  private async writeAudit(
    client: PoolClient,
    input: {
      tenantId: string;
      actorRef: string;
      action: IdentityAccessAction;
      objectId: string | null;
      caseId: string | null;
      purpose: IdentityDocumentPurpose | null;
      result: IdentityAccessResult;
    },
  ): Promise<void> {
    await client.query(
      `INSERT INTO public.identity_access_audit
        (id, tenant_id, actor_ref, action, object_id, case_id, purpose, result,
         policy_version, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())`,
      [
        newUlid(),
        input.tenantId,
        input.actorRef,
        input.action,
        input.objectId,
        input.caseId,
        input.purpose,
        input.result,
        1,
      ],
    );
  }
}

export { IDENTITY_STORAGE };
