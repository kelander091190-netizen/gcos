import { newUlid } from '@gcos/shared';
import type { PoolClient } from 'pg';

/**
 * File download authorization model (work package §6 / migration 0064).
 *
 * fileId is NOT an authorization. Every download re-evaluates, in order:
 *   1. identity + tenant (session-derived, RLS-enforced)
 *   2. file existence inside the caller's tenant
 *   3. ownership / merchant binding
 *   4. business resource authorization (the file is attached to a live product)
 *   5. file security state (ONLY `available` + `clean` is downloadable)
 *   6. access purpose (purpose-specific allowlist)
 *   7. link lifetime (presigned URL expiry, short TTL)
 * Any failure is a 403 and is recorded as an append-only
 * `file_security_event(DOWNLOAD_DENIED, reason_code=...)` row.
 */

export const DOWNLOAD_DENY_REASONS = [
  'TENANT_MISMATCH',
  'MERCHANT_BINDING_MISMATCH',
  'RESOURCE_NOT_FOUND',
  'NO_DOWNLOAD_PERMISSION',
  'NOT_SCANNED',
  'INFECTED',
  'SCAN_FAILED',
  'QUARANTINED',
  'LINK_EXPIRED',
] as const;
export type DownloadDenyReason = (typeof DOWNLOAD_DENY_REASONS)[number];

/** Purposes that may ever be downloaded by a merchant session. */
export const DOWNLOADABLE_PURPOSES: readonly string[] = Object.freeze([
  'product_cover',
  'digital_delivery',
]);

export interface DownloadCandidate {
  readonly id: string;
  readonly tenant_id: string;
  readonly owner_user_id?: string | null;
  readonly purpose: string;
  readonly status: string;
  readonly scan_status: string;
  readonly final_object_key: string | null;
  readonly final_version_id: string | null;
  readonly final_sha256?: string | null;
  readonly content_type?: string;
  readonly size_bytes?: number | string;
  readonly filename?: string;
  readonly upload_attempt?: number | string;
  readonly incoming_version_id?: string | null;
  readonly final_size_bytes?: number | string | null;
  readonly scan_engine_version?: string | null;
  readonly scan_signature_version?: string | null;
  readonly scan_result_detail?: string | null;
  readonly scanned_at?: string | Date | null;
  readonly created_at?: string | Date;
  readonly updated_at?: string | Date;
}

export interface DownloadAuthzContext {
  readonly tenantId: string;
  readonly userId: string;
  readonly role: string;
  /** True when the file is referenced by a non-archived product of the tenant. */
  readonly resourceBound: boolean;
  /** True when the actor may read this tenant's files (owner/admin/staff). */
  readonly canDownload: boolean;
}

export type DownloadAuthzDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: DownloadDenyReason };

/**
 * Pure authorization decision. Order matters: the most specific denial wins so
 * the audit reason is actionable, while the HTTP response stays uniform (403).
 */
export function authorizeDownload(
  file: DownloadCandidate | null,
  ctx: DownloadAuthzContext,
): DownloadAuthzDecision {
  if (!file) return { allowed: false, reason: 'RESOURCE_NOT_FOUND' };
  if (file.tenant_id !== ctx.tenantId) return { allowed: false, reason: 'TENANT_MISMATCH' };
  if (!ctx.canDownload) return { allowed: false, reason: 'NO_DOWNLOAD_PERMISSION' };
  if (!DOWNLOADABLE_PURPOSES.includes(file.purpose)) {
    return { allowed: false, reason: 'MERCHANT_BINDING_MISMATCH' };
  }
  if (ctx.role === 'buyer') return { allowed: false, reason: 'MERCHANT_BINDING_MISMATCH' };
  // Security state BEFORE resource binding: an infected file must be reported
  // as INFECTED even if it was never attached to a product.
  if (file.status === 'quarantined' && file.scan_status === 'infected') {
    return { allowed: false, reason: 'INFECTED' };
  }
  if (file.status === 'quarantined' && file.scan_status === 'error') {
    return { allowed: false, reason: 'SCAN_FAILED' };
  }
  if (file.status === 'quarantined' && file.scan_status === 'scanning') {
    return { allowed: false, reason: 'QUARANTINED' };
  }
  if (file.status === 'quarantined' && file.scan_status === 'pending') {
    return { allowed: false, reason: 'NOT_SCANNED' };
  }
  if (file.status !== 'available' || file.scan_status !== 'clean') {
    return { allowed: false, reason: 'NOT_SCANNED' };
  }
  if (!file.final_object_key || !file.final_version_id) {
    return { allowed: false, reason: 'QUARANTINED' };
  }
  if (!ctx.resourceBound) return { allowed: false, reason: 'NO_DOWNLOAD_PERMISSION' };
  return { allowed: true };
}

/** Presigned link TTL clamp: never longer than 15 minutes. */
export const MAX_DOWNLOAD_TTL_SECONDS = 900;

export function clampDownloadTtl(seconds: number): number {
  if (!Number.isFinite(seconds)) return MAX_DOWNLOAD_TTL_SECONDS;
  return Math.max(1, Math.min(MAX_DOWNLOAD_TTL_SECONDS, Math.floor(seconds)));
}

export function isLinkExpired(expiresAtMs: number, nowMs: number): boolean {
  return nowMs >= expiresAtMs;
}

export interface FileSecurityEventInput {
  readonly tenantId: string;
  readonly fileId: string;
  readonly eventType:
    | 'DOWNLOAD_DENIED'
    | 'MAGIC_MISMATCH'
    | 'EXTENSION_MISMATCH'
    | 'SIZE_LIMIT_EXCEEDED'
    | 'TYPE_NOT_ALLOWED'
    | 'SCAN_STARTED'
    | 'SCAN_CLEAN'
    | 'SCAN_INFECTED'
    | 'SCAN_FAILED'
    | 'SCAN_RETRY';
  readonly detail: Record<string, unknown>;
  readonly actorId: string | null;
  readonly actorRole: string | null;
  readonly resourceType: string | null;
  readonly resourceId: string | null;
  readonly requestId: string | null;
  readonly reasonCode?: DownloadDenyReason | null;
}

/** Column presence cache for the additive 0064 columns on file_security_event. */
const extendedColumns = new WeakMap<object, boolean>();

export async function hasExtendedSecurityEventColumns(client: PoolClient): Promise<boolean> {
  const key = client as unknown as object;
  const cached = extendedColumns.get(key);
  if (cached !== undefined) return cached;
  const r = await client.query(
    `SELECT count(*)::int AS n
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'file_security_event'
        AND column_name IN ('reason_code','actor_role','resource_type','resource_id','request_id')`,
  );
  const present = Number(r.rows[0]?.n ?? 0) === 5;
  extendedColumns.set(key, present);
  return present;
}

/**
 * Append one file security event inside the caller's transaction.
 *
 * The core columns (id, tenant_id, file_id, event_type, detail, actor_id) are
 * the frozen 0059 contract. Migration 0064 adds reason_code / actor_role /
 * resource_type / resource_id / request_id; when those columns exist they are
 * written as first-class columns, otherwise the same values are still persisted
 * inside `detail` so no security evidence is ever lost.
 */
export async function writeFileSecurityEvent(
  client: PoolClient,
  event: FileSecurityEventInput,
): Promise<void> {
  const detail = {
    ...event.detail,
    ...(event.reasonCode ? { reason_code: event.reasonCode } : {}),
    actor_role: event.actorRole,
    resource_type: event.resourceType,
    resource_id: event.resourceId,
    request_id: event.requestId,
  };
  if (await hasExtendedSecurityEventColumns(client)) {
    await client.query(
      `INSERT INTO public.file_security_event
         (id, tenant_id, file_id, event_type, detail, actor_id,
          reason_code, actor_role, resource_type, resource_id, request_id)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11)`,
      [
        newUlid(),
        event.tenantId,
        event.fileId,
        event.eventType,
        JSON.stringify(detail),
        event.actorId,
        event.reasonCode ?? null,
        event.actorRole,
        event.resourceType,
        event.resourceId,
        event.requestId,
      ],
    );
    return;
  }
  await client.query(
    `INSERT INTO public.file_security_event (id, tenant_id, file_id, event_type, detail, actor_id)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6)`,
    [newUlid(), event.tenantId, event.fileId, event.eventType, JSON.stringify(detail), event.actorId],
  );
}
