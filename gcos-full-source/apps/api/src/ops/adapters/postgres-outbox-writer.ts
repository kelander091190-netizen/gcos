import { Inject, Injectable } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { PLATFORM_DATABASE_POOL } from '../../db/platform-database.module';
import { opsOutboxId } from '../ops.ids';
import type { OutboxEntry } from '../ops.types';
import type { NotificationEnqueueInput } from '../ops.types';

const INSERT_SQL = `
  INSERT INTO public.ops_outbox_entry
    (id, dedupe_key, scope, principal_id, type, title, body, source_id,
     status, attempts, last_error, created_at, updated_at)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PENDING',0,NULL,now(),now())
  ON CONFLICT (dedupe_key) DO NOTHING
  RETURNING id, dedupe_key, scope, principal_id, type, title, body, source_id,
            status, attempts, last_error, created_at, updated_at
`;

const SELECT_SQL = `
  SELECT id, dedupe_key, scope, principal_id, type, title, body, source_id,
         status, attempts, last_error, created_at, updated_at
    FROM public.ops_outbox_entry WHERE dedupe_key = $1
`;

type Queryable = Pick<Pool, 'query'> | PoolClient;

function toEntry(row: Record<string, unknown>): OutboxEntry {
  return {
    id: String(row.id),
    dedupeKey: String(row.dedupe_key),
    scope: String(row.scope) as OutboxEntry['scope'],
    principalId: String(row.principal_id),
    type: String(row.type),
    title: String(row.title),
    body: String(row.body),
    sourceId: row.source_id === null || row.source_id === undefined ? null : String(row.source_id),
    status: String(row.status) as OutboxEntry['status'],
    attempts: Number(row.attempts),
    lastError:
      row.last_error === null || row.last_error === undefined ? null : String(row.last_error),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString(),
  };
}

/**
 * API-side PostgreSQL outbox writer. It only INSERTs; all lifecycle updates
 * remain in the 0031 SECURITY DEFINER functions owned by the Worker path.
 */
@Injectable()
export class PostgresOutboxWriter {
  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {}

  private params(input: NotificationEnqueueInput): unknown[] {
    return [
      opsOutboxId(),
      input.dedupeKey,
      input.scope,
      input.principalId,
      input.type,
      input.title,
      input.body,
      input.sourceId ?? null,
    ];
  }

  /** Insert using the caller's transaction client. Never commits or rolls back. */
  async enqueueInTransaction(
    client: Queryable,
    input: NotificationEnqueueInput,
  ): Promise<OutboxEntry> {
    const inserted = await client.query(INSERT_SQL, this.params(input));
    if ((inserted.rowCount ?? 0) > 0 && inserted.rows?.[0]) {
      return toEntry(inserted.rows[0] as Record<string, unknown>);
    }
    const existing = await client.query(SELECT_SQL, [input.dedupeKey]);
    if ((existing.rowCount ?? 0) === 0 || !existing.rows?.[0]) {
      throw new Error('OPS_OUTBOX_DEDUPE_RESOLVE_FAILED');
    }
    return toEntry(existing.rows[0] as Record<string, unknown>);
  }

  /** Standalone enqueue for API paths without an outer business transaction. */
  async enqueue(input: NotificationEnqueueInput): Promise<OutboxEntry> {
    return this.enqueueInTransaction(this.pool, input);
  }
}
