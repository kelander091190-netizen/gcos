/**
 * Phase36 webhook audit persistence rollout mode.
 *
 * - memory   : InMemoryWebhookAuditStore is the sole audit authority (default).
 * - postgres : Migration 0054 provider_webhook_audit is the sole audit
 *              authority; writes commit in the SAME transaction as the verified
 *              event write where possible, and fail closed on invalid config.
 *
 * Unknown values fail closed. There is intentionally NO shadow/dual-write mode
 * for audit: a split audit authority is never acceptable. This switch is
 * INDEPENDENT of PROVIDER_ACCOUNT_PERSISTENCE_MODE — enabling one does NOT
 * enable the other, and neither is enabled by default (no production cutover).
 */
export const WEBHOOK_AUDIT_PERSISTENCE_MODES = ['memory', 'postgres'] as const;
export type WebhookAuditPersistenceMode = (typeof WEBHOOK_AUDIT_PERSISTENCE_MODES)[number];
export const WEBHOOK_AUDIT_PERSISTENCE_MODE_ENV = 'WEBHOOK_AUDIT_PERSISTENCE_MODE';

export function readWebhookAuditPersistenceMode(
  env: NodeJS.ProcessEnv = process.env,
): WebhookAuditPersistenceMode {
  const raw = (env[WEBHOOK_AUDIT_PERSISTENCE_MODE_ENV] ?? 'memory').trim().toLowerCase();
  if ((WEBHOOK_AUDIT_PERSISTENCE_MODES as readonly string[]).includes(raw)) {
    return raw as WebhookAuditPersistenceMode;
  }
  throw new Error('WEBHOOK_AUDIT_PERSISTENCE_MODE_INVALID');
}
