/**
 * GCOS internal-ops bounded context constants.
 *
 * INTERNAL_SIMULATION / LOCAL_ONLY: all state is in memory, no SQL, no
 * external provider. Dispute/ticket/admin bits are REUSED from migration 0026.
 * Platform automation (Outbox / SLA) uses its own bits introduced by migration
 * 0062; see OPS_PERMISSIONS below.
 */

export const OPS_TAG = 'Internal Ops (INTERNAL_SIMULATION / LOCAL_ONLY)';
export const OPS_SUMMARY_PREFIX = '[INTERNAL_SIMULATION / LOCAL_ONLY]';

/** Permission bits from migration 0026 — reuse only, never extend. */
export const OPS_PERMISSIONS = Object.freeze({
  DISPUTE_READ: 'platform:order:read',
  TICKET_READ: 'platform:order:read',
  NOTIFICATION_READ: 'platform:dashboard:read',
  /**
   * Dedicated platform-automation bits (migration 0062). Outbox and SLA are
   * infrastructure operations and MUST NOT be gated by refund-decision rights.
   */
  OUTBOX_READ: 'platform:ops:outbox:read',
  OUTBOX_MUTATE: 'platform:ops:outbox:manage',
  SLA_READ: 'platform:ops:sla:read',
  SLA_MUTATE: 'platform:ops:sla:manage',
  /** Frozen 0026 bit; read-only internal risk queue (no enforcement). */
  RISK_READ: 'platform:risk:read',
  /**
   * Media read bit (migration 0062). The constant lives here so every platform
   * automation bit has one source of truth; the media routes themselves are
   * owned by media-backend.
   */
  MEDIA_READ: 'platform:ops:media:read',
  /**
   * @deprecated Historical reuse of frozen 0026 bits. Kept only so archived
   * reports/tests can still resolve the old names. No route may require them:
   * `platform:refund:decide` is a refund-decision right, not an ops right.
   */
  LEGACY_OUTBOX_READ: 'platform:dashboard:read',
  /** @deprecated See LEGACY_OUTBOX_READ. */
  LEGACY_OUTBOX_MUTATE: 'platform:refund:decide',
  PLATFORM_REVIEW: 'platform:refund:decide',
  PLATFORM_DECIDE: 'platform:refund:resolve',
  ADMIN_READ: 'platform:order:read',
  ADMIN_MUTATE: 'platform:role:manage',
  SETTINGS_READ: 'platform:dashboard:read',
  AUDIT_READ: 'platform:audit:read',
  /** ADM-006 reuses existing 0026 bits; no new DB permission is invented here. */
  FEATURE_FLAG_READ: 'platform:dashboard:read',
  FEATURE_FLAG_MUTATE: 'platform:role:manage',
});

export const INTERNAL_OPS_MUTATIONS_ENV_KEY = 'INTERNAL_OPS_MUTATIONS_ENABLED';

export const DISPUTE_STATUSES = [
  'OPEN',
  'EVIDENCE_REQUESTED',
  'RESPONDED',
  'UNDER_REVIEW',
  'RESOLVED_BUYER',
  'RESOLVED_MERCHANT',
  'CANCELLED',
  'CLOSED',
] as const;

export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

/** Explicit transition whitelist. Terminal states have no outgoing edges. */
export const DISPUTE_TRANSITIONS: Readonly<Record<DisputeStatus, readonly DisputeStatus[]>> =
  Object.freeze({
    OPEN: ['EVIDENCE_REQUESTED', 'UNDER_REVIEW', 'CANCELLED', 'CLOSED'],
    EVIDENCE_REQUESTED: ['RESPONDED', 'CANCELLED', 'CLOSED'],
    RESPONDED: ['UNDER_REVIEW', 'CLOSED'],
    UNDER_REVIEW: ['EVIDENCE_REQUESTED', 'RESOLVED_BUYER', 'RESOLVED_MERCHANT', 'CLOSED'],
    RESOLVED_BUYER: [],
    RESOLVED_MERCHANT: [],
    CANCELLED: [],
    CLOSED: [],
  });

export const DISPUTE_TERMINAL_STATUSES: readonly DisputeStatus[] = Object.freeze([
  'RESOLVED_BUYER',
  'RESOLVED_MERCHANT',
  'CANCELLED',
  'CLOSED',
]);

export const TICKET_STATUSES = [
  'OPEN',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_CUSTOMER',
  'RESOLVED',
  'CLOSED',
  'REOPEN',
] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_TRANSITIONS: Readonly<Record<TicketStatus, readonly TicketStatus[]>> =
  Object.freeze({
    OPEN: ['ASSIGNED', 'CLOSED'],
    ASSIGNED: ['IN_PROGRESS', 'CLOSED'],
    IN_PROGRESS: ['WAITING_CUSTOMER', 'RESOLVED', 'CLOSED'],
    WAITING_CUSTOMER: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
    RESOLVED: ['CLOSED', 'REOPEN'],
    CLOSED: ['REOPEN'],
    REOPEN: ['ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  });

export const OUTBOX_STATUSES = ['PENDING', 'SENT', 'DEAD_LETTER'] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export const MAX_OUTBOX_ATTEMPTS = 3;

/** Server-side batch ceiling for outbox relay; client limits are never trusted. */
export const OUTBOX_RELAY_MAX_BATCH = 100;

/** Frozen 0026 role names — roles are read-only in this bounded context. */
export const PLATFORM_ROLES = [
  { name: 'PLATFORM_OWNER', label: '平台所有者', canManage: true },
  { name: 'PLATFORM_ADMIN', label: '平台管理员', canManage: false },
  { name: 'PLATFORM_SUPPORT', label: '平台客服', canManage: false },
  { name: 'PLATFORM_VIEWER', label: '平台只读', canManage: false },
] as const;

export type PlatformRole = (typeof PLATFORM_ROLES)[number]['name'];

/**
 * Read-only projection of the DB-authoritative permission matrix
 * (gcos_platform_role_permissions(), end state 0062 + 0065: OWNER 21 /
 * ADMIN 20 / SUPPORT 13 / VIEWER 8 / SRE 7). Display only: authorization
 * always resolves through PlatformGuard -> gcos_platform_resolve_session().
 * A test parses 0065 migration SQL and fails if this list drifts from the DB.
 */
export const PLATFORM_ROLE_PERMISSIONS: Readonly<Record<PlatformRole, readonly string[]>> =
  Object.freeze({
    PLATFORM_OWNER: [
      'platform:dashboard:read',
      'platform:merchant:read',
      'platform:store:read',
      'platform:product:read',
      'platform:order:read',
      'platform:merchant:suspend',
      'platform:audit:read',
      'platform:role:manage',
      'platform:refund:read',
      'platform:refund:decide',
      'platform:refund:submit',
      'platform:refund:resolve',
      'platform:ledger:read',
      'platform:risk:read',
      'platform:account:legal-hold',
      'platform:account:recovery-approve',
      'platform:ops:outbox:read',
      'platform:ops:outbox:manage',
      'platform:ops:sla:read',
      'platform:ops:sla:manage',
      'platform:ops:media:read',
    ],
    PLATFORM_ADMIN: [
      'platform:dashboard:read',
      'platform:merchant:read',
      'platform:store:read',
      'platform:product:read',
      'platform:order:read',
      'platform:merchant:suspend',
      'platform:audit:read',
      'platform:refund:read',
      'platform:refund:decide',
      'platform:refund:submit',
      'platform:refund:resolve',
      'platform:ledger:read',
      'platform:risk:read',
      'platform:account:legal-hold',
      'platform:account:recovery-approve',
      'platform:ops:outbox:read',
      'platform:ops:outbox:manage',
      'platform:ops:sla:read',
      'platform:ops:sla:manage',
      'platform:ops:media:read',
    ],
    PLATFORM_SUPPORT: [
      'platform:dashboard:read',
      'platform:merchant:read',
      'platform:store:read',
      'platform:product:read',
      'platform:order:read',
      'platform:merchant:suspend',
      'platform:refund:read',
      'platform:refund:decide',
      'platform:refund:submit',
      'platform:risk:read',
      'platform:ops:outbox:read',
      'platform:ops:sla:read',
      'platform:ops:media:read',
    ],
    PLATFORM_VIEWER: [
      'platform:dashboard:read',
      'platform:merchant:read',
      'platform:store:read',
      'platform:product:read',
      'platform:order:read',
      'platform:refund:read',
      'platform:risk:read',
      'platform:ops:media:read',
    ],
  });

/** SRE is not part of PLATFORM_ROLES (no admin UI entry) but exists in the DB matrix. */
export const PLATFORM_SRE_PERMISSIONS: readonly string[] = Object.freeze([
  'platform:dashboard:read',
  'platform:role:manage',
  'platform:ops:outbox:read',
  'platform:ops:outbox:manage',
  'platform:ops:sla:read',
  'platform:ops:sla:manage',
  'platform:ops:media:read',
]);
/** Configuration keys that must never be writable through the UI/API. */
export const FORBIDDEN_SETTING_KEY = /password|secret|token|credential|api[_-]?key/i;

export function internalOpsMutationsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[INTERNAL_OPS_MUTATIONS_ENV_KEY]?.trim().toLowerCase() === 'true';
}
