import { randomBytes } from 'node:crypto';
import { newUlid } from '@gcos/shared';

/**
 * LOCAL_ONLY deterministic-shape identifiers. Not persisted in the DB and not
 * derived from any external identity provider.
 */
export function opsId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${randomBytes(8).toString('hex')}`;
}

/** 26-char ULID for the 0031 ops_outbox_entry.id CHAR(26) column. */
export function opsOutboxId(): string {
  return newUlid();
}

export function opsNow(): string {
  return new Date().toISOString();
}
