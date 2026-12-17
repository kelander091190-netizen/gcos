import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { PLATFORM_DATABASE_POOL } from '../../db/platform-database.module';
import type { FeatureFlagRepositoryPort } from './feature-flag.port';
import type {
  FeatureFlag,
  FeatureFlagEvent,
  FeatureFlagScope,
  FlagAtomicChange,
  FlagCommitResult,
} from './feature-flag.types';

type Row = Record<string, unknown>;

const FLAG_COLS = `id, key, description, module, kind, default_enabled, state, version,
  effective_from, expires_at, created_at, updated_at, created_by, updated_by,
  submitted_by, approved_by, approved_role, approved_at`;
const SCOPE_COLS = `id, flag_id, flag_version, environment, country_code, tenant_id,
  provider_code, module, enabled, rollout_percent, created_at`;
const EVENT_COLS = `id, flag_id, flag_version, event, from_state, to_state, actor_id,
  actor_role, approver_id, approver_role, reason, evidence_ref, request_id,
  occurred_at, created_at`;

function stamp(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}
function nullable(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function toScope(r: Row): FeatureFlagScope {
  const scope: Record<string, unknown> = { enabled: Boolean(r.enabled), rolloutPercent: r.rollout_percent === null || r.rollout_percent === undefined ? null : Number(r.rollout_percent) };
  if (r.environment !== null && r.environment !== undefined) scope.environment = String(r.environment);
  if (r.country_code !== null && r.country_code !== undefined) scope.countryCode = String(r.country_code);
  if (r.tenant_id !== null && r.tenant_id !== undefined) scope.tenantId = String(r.tenant_id);
  if (r.provider_code !== null && r.provider_code !== undefined) scope.providerCode = String(r.provider_code);
  if (r.module !== null && r.module !== undefined) scope.module = String(r.module) as FeatureFlagScope['module'];
  return scope as unknown as FeatureFlagScope;
}

function toFlag(r: Row, scopes: readonly FeatureFlagScope[]): FeatureFlag {
  return {
    id: String(r.id),
    key: String(r.key),
    description: String(r.description),
    module: String(r.module) as FeatureFlag['module'],
    kind: String(r.kind) as FeatureFlag['kind'],
    defaultEnabled: Boolean(r.default_enabled),
    state: String(r.state) as FeatureFlag['state'],
    version: Number(r.version),
    effectiveFrom: nullable(r.effective_from),
    expiresAt: nullable(r.expires_at),
    createdAt: stamp(r.created_at),
    updatedAt: stamp(r.updated_at),
    createdBy: String(r.created_by),
    updatedBy: String(r.updated_by),
    submittedBy: nullable(r.submitted_by),
    approvedBy: nullable(r.approved_by),
    approvedRole: nullable(r.approved_role),
    approvedAt: r.approved_at === null || r.approved_at === undefined ? null : stamp(r.approved_at),
    scopes: [...scopes],
  };
}

function toEvent(r: Row): FeatureFlagEvent {
  return {
    id: String(r.id),
    flagId: String(r.flag_id),
    flagVersion: Number(r.flag_version),
    event: String(r.event) as FeatureFlagEvent['event'],
    fromState: String(r.from_state) as FeatureFlagEvent['fromState'],
    toState: String(r.to_state) as FeatureFlagEvent['toState'],
    actorId: String(r.actor_id),
    actorRole: String(r.actor_role),
    approverId: nullable(r.approver_id),
    approverRole: nullable(r.approver_role),
    reason: String(r.reason),
    evidenceRef: nullable(r.evidence_ref),
    requestId: String(r.request_id),
    occurredAt: stamp(r.occurred_at),
  };
}

/**
 * ADM-006 durable repository over the three 0050 tables (flag HEAD/history,
 * five-dimension scope, append-only event). `commit()` is ONE transaction:
 * optimistic-lock flag row + scope rows + immutable event + ops audit either all
 * commit or all roll back. Platform visibility requires the transaction-local
 * `app.platform_ops_scope='1'` and `app.platform_actor_id` GUCs (fail-closed RLS).
 */
@Injectable()
export class PostgresFeatureFlagRepository implements FeatureFlagRepositoryPort {
  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {}

  isDurable(): boolean {
    return true;
  }

  private async platformTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.platform_ops_scope', '1', true)`);
      const value = await fn(client);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async hydrateFlags(client: PoolClient, rows: readonly Row[]): Promise<FeatureFlag[]> {
    if (rows.length === 0) return [];
    const versions = rows.map((r) => `${String(r.id)}:${Number(r.version)}`);
    const flagIds = [...new Set(rows.map((r) => String(r.id)))];
    const idParams = flagIds.map((_, i) => `$${i + 1}`).join(',');
    const scopeResult = await client.query(
      `SELECT ${SCOPE_COLS} FROM public.platform_feature_flag_scope
        WHERE flag_id IN (${idParams}) ORDER BY created_at ASC`, flagIds,
    );
    const scopesByKey = new Map<string, FeatureFlagScope[]>();
    for (const row of scopeResult.rows as Row[]) {
      const key = `${String(row.flag_id)}:${Number(row.flag_version)}`;
      const list = scopesByKey.get(key) ?? [];
      list.push(toScope(row));
      scopesByKey.set(key, list);
    }
    void versions;
    return rows.map((r) => toFlag(r, scopesByKey.get(`${String(r.id)}:${Number(r.version)}`) ?? []));
  }

  async findByKey(key: string): Promise<FeatureFlag | null> {
    return this.platformTx(async (client) => {
      const result = await client.query(
        `SELECT ${FLAG_COLS} FROM public.platform_feature_flag
          WHERE key = $1 ORDER BY version DESC LIMIT 1`,
        [key],
      );
      const flags = await this.hydrateFlags(client, result.rows as Row[]);
      return flags[0] ?? null;
    });
  }

  async findVersion(key: string, version: number): Promise<FeatureFlag | null> {
    return this.platformTx(async (client) => {
      const result = await client.query(
        `SELECT ${FLAG_COLS} FROM public.platform_feature_flag
          WHERE key = $1 AND version = $2`, [key, version],
      );
      const flags = await this.hydrateFlags(client, result.rows as Row[]);
      return flags[0] ?? null;
    });
  }

  async list(): Promise<readonly FeatureFlag[]> {
    return this.platformTx(async (client) => {
      const result = await client.query(
        `SELECT DISTINCT ON (key) ${FLAG_COLS} FROM public.platform_feature_flag
          ORDER BY key, version DESC`,
      );
      return this.hydrateFlags(client, result.rows as Row[]);
    });
  }

  async listEvents(key?: string): Promise<readonly FeatureFlagEvent[]> {
    return this.platformTx(async (client) => {
      const sql = key
        ? `SELECT ${EVENT_COLS} FROM public.platform_feature_flag_event e
             JOIN public.platform_feature_flag f ON f.id = e.flag_id
            WHERE f.key = $1 AND f.version = (SELECT max(version) FROM public.platform_feature_flag WHERE key = f.key)
            ORDER BY e.occurred_at ASC`
        : `SELECT ${EVENT_COLS} FROM public.platform_feature_flag_event ORDER BY occurred_at ASC`;
      const result = await client.query(sql, key ? [key] : []);
      return (result.rows as Row[]).map(toEvent);
    });
  }

  async commit(change: FlagAtomicChange): Promise<FlagCommitResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.platform_ops_scope', '1', true)`);
      await client.query(`SELECT set_config('app.platform_actor_id', $1, true)`, [change.audit.actorId]);

      if (change.created) {
        const inserted = await client.query(
          `INSERT INTO public.platform_feature_flag
             (${FLAG_COLS.replace(/\s+/g, '').split(',').join(',')})
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
           ON CONFLICT (key, version) DO NOTHING RETURNING id`,
          this.flagParams(change.flag),
        );
        if ((inserted.rowCount ?? 0) === 0) {
          await client.query('ROLLBACK');
          return { committed: false, conflict: true, flag: null };
        }
      } else {
        // Optimistic lock: an in-place row must match expectedVersion. New
        // version rows are INSERTed so history is preserved (see 0050).
        const locked = await client.query(
          `SELECT version FROM public.platform_feature_flag
            WHERE key = $1 AND version = $2 FOR UPDATE`,
          [change.flag.key, change.expectedVersion],
        );
        if ((locked.rowCount ?? 0) === 0) {
          await client.query('ROLLBACK');
          return { committed: false, conflict: true, flag: null };
        }
        const inserted = await client.query(
          `INSERT INTO public.platform_feature_flag
             (${FLAG_COLS.replace(/\s+/g, '').split(',').join(',')})
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
           ON CONFLICT (key, version) DO NOTHING RETURNING id`,
          this.flagParams(change.flag),
        );
        if ((inserted.rowCount ?? 0) === 0) {
          await client.query('ROLLBACK');
          return { committed: false, conflict: true, flag: null };
        }
      }

      await this.insertScopes(client, change.flag);
      await this.insertEvent(client, change.event);
      await this.insertAudit(client, change);

      await client.query('COMMIT');
      return { committed: true, conflict: false, flag: change.flag };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private flagParams(flag: FeatureFlag): unknown[] {
    return [
      flag.id, flag.key, flag.description, flag.module, flag.kind,
      flag.defaultEnabled, flag.state, flag.version,
      flag.effectiveFrom, flag.expiresAt, flag.createdAt, flag.updatedAt,
      flag.createdBy, flag.updatedBy, flag.submittedBy, flag.approvedBy,
      flag.approvedRole, flag.approvedAt,
    ];
  }

  private async insertScopes(client: PoolClient, flag: FeatureFlag): Promise<void> {
    for (const scope of flag.scopes) {
      await client.query(
        `INSERT INTO public.platform_feature_flag_scope
           (id, flag_id, flag_version, environment, country_code, tenant_id,
            provider_code, module, enabled, rollout_percent, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (id) DO NOTHING`,
        [newUlid(), flag.id, flag.version,
          scope.environment ?? null, scope.countryCode ?? null, scope.tenantId ?? null,
          scope.providerCode ?? null, scope.module ?? null, scope.enabled,
          scope.rolloutPercent ?? null, flag.updatedAt],
      );
    }
  }

  private async insertEvent(client: PoolClient, event: FeatureFlagEvent): Promise<void> {
    await client.query(
      `INSERT INTO public.platform_feature_flag_event
         (id, flag_id, flag_version, event, from_state, to_state, actor_id,
          actor_role, approver_id, approver_role, reason, evidence_ref, request_id,
          occurred_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (id) DO NOTHING`,
      [event.id, event.flagId, event.flagVersion, event.event, event.fromState, event.toState,
        event.actorId, event.actorRole, event.approverId, event.approverRole, event.reason,
        event.evidenceRef, event.requestId, event.occurredAt, event.occurredAt],
    );
  }

  private async insertAudit(client: PoolClient, change: FlagAtomicChange): Promise<void> {
    const entry = change.audit;
    await client.query(
      `INSERT INTO public.ops_audit_entry
         (id, actor_scope, actor_id, actor_role, action, target, reason,
          result, request_id, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO NOTHING`,
      [entry.id || newUlid(), entry.actorScope, entry.actorId, entry.actorRole, entry.action,
        entry.target, entry.reason, entry.result, entry.requestId, entry.createdAt],
    );
  }
}
