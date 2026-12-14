/** API-side outbox rollout mode. Keep the NOOP sink in every mode. */
export const OPS_OUTBOX_MODES = ['memory', 'shadow', 'postgres'] as const;
export type OpsOutboxMode = (typeof OPS_OUTBOX_MODES)[number];

export const OPS_OUTBOX_MODE_ENV = 'OPS_OUTBOX_MODE';

/**
 * Shadow is the safe rollout default only when an explicit value is absent:
 * memory preserves legacy local simulation, shadow writes to PG without API
 * delivery, postgres uses PG as the sole enqueue path.
 */
export function readOpsOutboxMode(env: NodeJS.ProcessEnv = process.env): OpsOutboxMode {
  const raw = (env[OPS_OUTBOX_MODE_ENV] ?? 'memory').trim().toLowerCase();
  if ((OPS_OUTBOX_MODES as readonly string[]).includes(raw)) return raw as OpsOutboxMode;
  throw new Error('OPS_OUTBOX_MODE_INVALID');
}

export function isPersistentOpsOutboxMode(mode: OpsOutboxMode): boolean {
  return mode === 'shadow' || mode === 'postgres';
}
