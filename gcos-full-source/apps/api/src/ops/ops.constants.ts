/**
 * GCOS internal-ops bounded context constants.
 *
 * INTERNAL_SIMULATION / LOCAL_ONLY: all state is in memory, no SQL, no
 * external provider. Permission bits are REUSED from migration 0026; no new
 * permission bit, migration, or frozen guard is introduced here.
 */

export const OPS_TAG = 'Internal Ops (INTERNAL_SIMULATION / LOCAL_ONLY)';
export const OPS_SUMMARY_PREFIX = '[INTERNAL_SIMULATION / LOCAL_ONLY]';

/** Permission bits from migration 0026 — reuse only, never extend. */
export const OPS_PERMISSIONS = Object.freeze({
  DISPUTE_READ: 'platform:order:read',
  TICKET_READ: 'platform:order:read',
  NOTIFICATION_READ: 'platform:dashboard:read',
  /** Outbox diagnostics/writes reuse frozen 0026 bits; no new bit is introduced. */
  OUTBOX_READ: 'platform:dashboard:read',
  OUTBOX_MUTATE: 'platform:refund:decide',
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

/** Read-only mirror of the 0026 permission matrix; no bit is invented here. */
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
    ],
    PLATFORM_VIEWER: [
      'platform:dashboard:read',
      'platform:merchant:read',
      'platform:store:read',
      'platform:product:read',
      'platform:order:read',
      'platform:refund:read',
      'platform:risk:read',
    ],
  });

/** Configuration keys that must never be writable through the UI/API. */
export const FORBIDDEN_SETTING_KEY = /password|secret|token|credential|api[_-]?key/i;

export function internalOpsMutationsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[INTERNAL_OPS_MUTATIONS_ENV_KEY]?.trim().toLowerCase() === 'true';
}
