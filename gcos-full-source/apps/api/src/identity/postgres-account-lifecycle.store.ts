import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { apiError } from '../common/api-error';
import { MfaPolicyService } from '../auth/mfa-policy';
import {
  assertLifecycleTransition,
  assertMerchantLifecycleRole,
  lifecycleFail,
  toLifecycleView,
  type AccountLifecycleAuditEntry,
  type AccountLifecycleRecord,
  type AccountLifecycleState,
  type AccountLifecycleView,
} from './account-lifecycle';

const EXPORT_TTL_MS = 10 * 60 * 1000;

type Row = Record<string, unknown>;

/**
 * Phase 7 Workstream B: account lifecycle persisted to the 0032 tables.
 *
 * Authority semantics:
 *  - (tenant_id, user_id) is the key; FORCE RLS isolates tenants.
 *  - Every state move is a bounded UPDATE + append-only audit INSERT in ONE
 *    transaction, using the same trusted client (SET LOCAL tenant context).
 *  - export_token_hash is stored but never projected into any returned view.
 *  - legal_hold / retention_basis gate deletion eligibility; permanent delete
 *    is NEVER executed and `permanentDeleteAllowed` is always false.
 */
@Injectable()
export class PostgresAccountLifecycleStore {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly mfaPolicy: MfaPolicyService,
  ) {}

  /**
   * Phase36 dual-GUC tenant context. Every lifecycle transaction binds BOTH
   * tenant and user GUCs via SET LOCAL (transaction-scoped, auto-reverted), so
   * the 0032/0055 FORCE RLS tenant branch and any user-scoped policy see a
   * complete, fail-closed context. Values originate from server-resolved
   * principals only; no request header/query/body is read here.
   */
  private async tx<T>(
    tenantId: string,
    userId: string,
    fn: (client: import('pg').PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', userId]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private toState(row: Row): AccountLifecycleState {
    return String(row.state) as AccountLifecycleState;
  }

  private toRecord(row: Row, auditRows: Row[]): AccountLifecycleRecord {
    return {
      tenantId: String(row.tenant_id),
      userId: String(row.user_id),
      state: this.toState(row),
      exportId:
        row.export_id === null || row.export_id === undefined ? null : String(row.export_id),
      exportExpiresAt:
        row.export_expires_at === null || row.export_expires_at === undefined
          ? null
          : new Date(row.export_expires_at as string | Date).toISOString(),
      exportTokenHash:
        row.export_token_hash === null || row.export_token_hash === undefined
          ? null
          : String(row.export_token_hash),
      legalHold: Boolean(row.legal_hold),
      retentionBasis:
        row.retention_basis === null || row.retention_basis === undefined
          ? null
          : String(row.retention_basis),
      closureRequestedAt:
        row.closure_requested_at === null || row.closure_requested_at === undefined
          ? null
          : new Date(row.closure_requested_at as string | Date).toISOString(),
      createdAt: new Date(row.created_at as string | Date).toISOString(),
      updatedAt: new Date(row.updated_at as string | Date).toISOString(),
      audit: auditRows.map((a) => ({
        at: new Date(a.at as string | Date).toISOString(),
        actorId: String(a.actor_id),
        actorScope: String(a.actor_scope) as AccountLifecycleAuditEntry['actorScope'],
        action: String(a.action),
        fromState: String(a.from_state) as AccountLifecycleState,
        toState: String(a.to_state) as AccountLifecycleState,
        reason: a.reason === null || a.reason === undefined ? null : String(a.reason),
      })),
    };
  }

  private async load(
    client: import('pg').PoolClient,
    tenantId: string,
    userId: string,
  ): Promise<AccountLifecycleRecord | null> {
    const head = await client.query(
      `SELECT tenant_id, user_id, state, export_id, export_expires_at, export_token_hash,
              legal_hold, retention_basis, closure_requested_at, created_at, updated_at
         FROM public.account_lifecycle WHERE tenant_id=$1 AND user_id=$2`,
      [tenantId, userId],
    );
    if ((head.rowCount ?? 0) === 0 || !head.rows[0]) return null;
    const audit = await client.query(
      `SELECT at, actor_id, actor_scope, action, from_state, to_state, reason
         FROM public.account_lifecycle_audit
        WHERE tenant_id=$1 AND user_id=$2 ORDER BY at ASC`,
      [tenantId, userId],
    );
    return this.toRecord(head.rows[0] as Row, audit.rows as Row[]);
  }

  private async materialize(
    client: import('pg').PoolClient,
    tenantId: string,
    userId: string,
  ): Promise<AccountLifecycleRecord> {
    const existing = await this.load(client, tenantId, userId);
    if (existing) return existing;
    const now = new Date().toISOString();
    await client.query(
      `INSERT INTO public.account_lifecycle
         (tenant_id, user_id, state, created_at, updated_at)
       VALUES ($1,$2,'ACTIVE',$3,$3) ON CONFLICT (tenant_id,user_id) DO NOTHING`,
      [tenantId, userId, now],
    );
    return {
      tenantId,
      userId,
      state: 'ACTIVE',
      exportId: null,
      exportExpiresAt: null,
      exportTokenHash: null,
      legalHold: false,
      retentionBasis: null,
      closureRequestedAt: null,
      createdAt: now,
      updatedAt: now,
      audit: [],
    };
  }

  private async applyTransition(
    tenantId: string,
    userId: string,
    mutate: (r: AccountLifecycleRecord) => AccountLifecycleRecord,
    next: AccountLifecycleState,
    actorId: string,
    actorScope: AccountLifecycleAuditEntry['actorScope'],
    action: string,
    reason: string | null,
    requestId: string,
    // AUDIT-5.2: optional same-transaction guard that runs BEFORE the state
    // write. Used by closeUnretained to re-check closure obligations in the
    // exact transaction that commits CLOSED, closing the verify→close race.
    preCommit?: (client: import('pg').PoolClient) => Promise<void>,
  ): Promise<AccountLifecycleView> {
    return this.tx(tenantId, userId, async (client) => {
      const current = await this.materialize(client, tenantId, userId);
      assertLifecycleTransition(current.state, next, requestId);
      if (preCommit) await preCommit(client);
      const staged = mutate(current);
      const now = new Date().toISOString();
      await client.query(
        `UPDATE public.account_lifecycle
            SET state=$3, export_id=$4, export_expires_at=$5, export_token_hash=$6,
                legal_hold=$7, retention_basis=$8, closure_requested_at=$9, updated_at=$10
          WHERE tenant_id=$1 AND user_id=$2`,
        [
          tenantId,
          userId,
          next,
          staged.exportId,
          staged.exportExpiresAt,
          staged.exportTokenHash,
          staged.legalHold,
          staged.retentionBasis,
          staged.closureRequestedAt,
          now,
        ],
      );
      await client.query(
        `INSERT INTO public.account_lifecycle_audit
           (id, tenant_id, user_id, at, actor_id, actor_scope, action, from_state, to_state, reason)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          `lcaudit_${randomBytes(12).toString('hex')}`,
          tenantId,
          userId,
          now,
          actorId,
          actorScope,
          action,
          current.state,
          next,
          reason,
        ],
      );
      return toLifecycleView({ ...staged, state: next, updatedAt: now });
    });
  }

  async getCurrent(
    tenantId: string,
    userId: string,
    role: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    assertMerchantLifecycleRole(role, requestId);
    return this.tx(tenantId, userId, async (client) => {
      const record = await this.materialize(client, tenantId, userId);
      return toLifecycleView(record);
    });
  }

  async requestExport(
    tenantId: string,
    userId: string,
    role: string,
    reason: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    assertMerchantLifecycleRole(role, requestId);
    const token = randomBytes(24).toString('base64url');
    const exportId = `accexp_${randomBytes(12).toString('hex')}`;
    return this.applyTransition(
      tenantId,
      userId,
      (r) => ({
        ...r,
        exportId,
        exportExpiresAt: new Date(Date.now() + EXPORT_TTL_MS).toISOString(),
        exportTokenHash: createHash('sha256').update(token).digest('hex'),
      }),
      'EXPORT_REQUESTED',
      userId,
      'MERCHANT',
      'EXPORT_REQUESTED',
      reason,
      requestId,
    );
  }

  async requestClosure(
    tenantId: string,
    userId: string,
    role: string,
    mfaCode: string | undefined,
    reason: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    assertMerchantLifecycleRole(role, requestId);
    await this.mfaPolicy.assertStepUp(userId, mfaCode, 'account_closure', requestId);
    return this.applyTransition(
      tenantId,
      userId,
      (r) => ({ ...r, closureRequestedAt: new Date().toISOString() }),
      'CLOSURE_REQUESTED',
      userId,
      'MERCHANT',
      'CLOSURE_REQUESTED',
      reason,
      requestId,
    );
  }

  /**
   * Closure prerequisites are REAL, tenant-scoped read-only checks. A merchant
   * cannot verify closure while it still carries obligations either as buyer
   * (orders/disputes/refunds matched to its own identity) or as seller (open
   * orders, refunds, disputes, fulfilments and settlements anywhere in its
   * tenant/store), or while a legal hold / retention basis applies to the
   * account itself.
   *
   * GUCs (app.tenant_id + app.user_id) are set by tx() in the SAME transaction
   * as the reads; every predicate is bound to $1/$2 (server-resolved session
   * principal, never a request field) and FORCE RLS is the second isolation
   * layer. refund_request has no SELECT grant to gcos_app by design, so both
   * buyer and tenant refund reads go through SECURITY DEFINER functions whose
   * own gcos_refund_assert_tenant re-checks the tenant GUC (fail-closed).
   * Any permission/function failure throws and rolls the transaction back.
   * No irreversible deletion is performed: `permanentDeleteAllowed` stays
   * false and no data is purged here.
   */
  private async assertClosurePrerequisites(
    tenantId: string,
    userId: string,
    requestId: string,
  ): Promise<void> {
    // Fail-closed BEFORE any DB connection on an incomplete caller scope.
    if (!tenantId || !userId) {
      lifecycleFail(
        'ACCOUNT_CLOSURE_SCOPE_INVALID',
        'Closure verification rejected: missing tenant or user scope',
        requestId,
      );
    }
    return this.tx(tenantId, userId, (client) =>
      this.assertClosurePrerequisitesOnClient(client, tenantId, userId, requestId),
    );
  }

  /**
   * AUDIT-5.2: the same obligation checks run against an EXISTING transaction
   * client so they can be repeated inside the final close transition's
   * transaction — eliminating the verify→close race where a new obligation
   * could appear after verification but before the CLOSED state commit.
   */
  private async assertClosurePrerequisitesOnClient(
    client: import('pg').PoolClient,
    tenantId: string,
    userId: string,
    requestId: string,
  ): Promise<void> {
    // Fail-closed on an incomplete caller scope; an empty tenant GUC would
    // otherwise make every RLS-guarded count read zero.
    if (!tenantId || !userId) {
      lifecycleFail(
        'ACCOUNT_CLOSURE_SCOPE_INVALID',
        'Closure verification rejected: missing tenant or user scope',
        requestId,
      );
    }
    const result = await client.query(
        `WITH me AS (SELECT lower(email) AS email FROM public.app_user WHERE id = $2)
         SELECT
           -- buyer side (unchanged semantics, backed by existing HTTP evidence)
           (SELECT count(*)::int FROM public.customer_order o, me
             WHERE o.tenant_id = $1 AND lower(o.buyer_email) = me.email
               AND lower(coalesce(o.status, '')) NOT IN
                 ('completed','cancelled','canceled','refunded','failed','delivered_accepted','expired')) AS orders,
           (SELECT count(*)::int FROM public.ops_dispute d, me
             WHERE d.tenant_id = $1 AND (d.buyer_ref = $2 OR lower(coalesce(d.buyer_ref,'')) = me.email)
               AND lower(coalesce(d.status, '')) NOT IN ('resolved','closed','cancelled','canceled','rejected')) AS disputes,
           -- gcos_app has no SELECT on refund_request by design; use the
           -- SECURITY DEFINER buyer-list function that enforces tenant scope.
           (SELECT count(*)::int
              FROM jsonb_array_elements(public.gcos_refund_list_by_buyer($1, $2)) AS r
             WHERE lower(coalesce(r->>'status', '')) NOT IN
               ('succeeded','completed','cancelled','canceled','rejected','failed')) AS refunds,
           -- seller side: obligations of the merchant's own tenant/store. All
           -- reads are tenant_id=$1 scoped and RLS-guarded; tenant refunds use
           -- the SECURITY DEFINER tenant-list function (no direct table grant).
           (SELECT count(*)::int FROM public.customer_order o
             WHERE o.tenant_id = $1
               AND lower(coalesce(o.status, '')) NOT IN
                 ('completed','cancelled','canceled','refunded','failed','delivered_accepted','expired')) AS seller_orders,
           (SELECT count(*)::int
              FROM jsonb_array_elements(public.gcos_refund_list_by_tenant($1)) AS r
             WHERE lower(coalesce(r->>'status', '')) NOT IN
               ('succeeded','completed','cancelled','canceled','rejected','failed')) AS seller_refunds,
           (SELECT count(*)::int FROM public.ops_dispute d
             WHERE d.tenant_id = $1
               AND lower(coalesce(d.status, '')) NOT IN
                 ('resolved','resolved_buyer','resolved_merchant','closed','cancelled','canceled','rejected')) AS seller_disputes,
           (SELECT count(*)::int FROM public.service_order s
             WHERE s.tenant_id = $1
               AND lower(coalesce(s.state, '')) NOT IN ('completed','cancelled','canceled'))
           +
           (SELECT count(*)::int FROM public.order_fulfillment_bridge b
             WHERE b.tenant_id = $1
               AND lower(coalesce(b.status, '')) NOT IN ('fulfilled')) AS seller_fulfillment,
           (SELECT count(*)::int FROM public.settlement_application sa
             WHERE sa.tenant_id = $1
               AND lower(coalesce(sa.status, '')) NOT IN ('rejected','cancelled','canceled')) AS seller_settlements,
           (SELECT count(*)::int FROM public.account_lifecycle l
             WHERE l.tenant_id = $1 AND l.user_id = $2
               AND (l.legal_hold IS TRUE
                    OR NULLIF(btrim(coalesce(l.retention_basis, '')), '') IS NOT NULL)) AS legal_hold`,
        [tenantId, userId],
      );
    const open = (result.rows[0] ?? {}) as Row;
    if (Number(open.orders ?? 0) > 0) {
      lifecycleFail(
        'ACCOUNT_CLOSURE_OPEN_ORDERS',
        'Closure verification rejected: open orders exist for this buyer',
        requestId,
      );
    }
    if (Number(open.disputes ?? 0) > 0) {
      lifecycleFail(
        'ACCOUNT_CLOSURE_OPEN_DISPUTES',
        'Closure verification rejected: unresolved disputes exist for this buyer',
        requestId,
      );
    }
    if (Number(open.refunds ?? 0) > 0) {
      lifecycleFail(
        'ACCOUNT_CLOSURE_OPEN_REFUNDS',
        'Closure verification rejected: unfinished refunds exist for this buyer',
        requestId,
      );
    }
    if (Number(open.seller_orders ?? 0) > 0) {
      lifecycleFail(
        'ACCOUNT_CLOSURE_SELLER_OPEN_ORDERS',
        'Closure verification rejected: open orders exist for this merchant as seller',
        requestId,
      );
    }
    if (Number(open.seller_refunds ?? 0) > 0) {
      lifecycleFail(
        'ACCOUNT_CLOSURE_SELLER_OPEN_REFUNDS',
        'Closure verification rejected: unfinished refunds exist for this merchant as seller',
        requestId,
      );
    }
    if (Number(open.seller_disputes ?? 0) > 0) {
      lifecycleFail(
        'ACCOUNT_CLOSURE_SELLER_OPEN_DISPUTES',
        'Closure verification rejected: unresolved disputes exist for this merchant as seller',
        requestId,
      );
    }
    if (Number(open.seller_fulfillment ?? 0) > 0) {
      lifecycleFail(
        'ACCOUNT_CLOSURE_SELLER_OPEN_FULFILLMENT',
        'Closure verification rejected: unfinished fulfilment exists for this merchant as seller',
        requestId,
      );
    }
    if (Number(open.seller_settlements ?? 0) > 0) {
      lifecycleFail(
        'ACCOUNT_CLOSURE_SELLER_OPEN_SETTLEMENTS',
        'Closure verification rejected: unsettled settlement requests exist for this merchant as seller',
        requestId,
      );
    }
    if (Number(open.legal_hold ?? 0) > 0) {
      lifecycleFail(
        'ACCOUNT_CLOSURE_LEGAL_HOLD',
        'Closure verification rejected: legal hold or retention basis applies to this account',
        requestId,
      );
    }
  }

  verifyClosure(
    tenantId: string,
    userId: string,
    role: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    assertMerchantLifecycleRole(role, requestId);
    return this.assertClosurePrerequisites(tenantId, userId, requestId).then(() =>
      this.applyTransition(
        tenantId,
        userId,
        (r) => r,
        'VERIFIED',
        userId,
        'MERCHANT',
        'CLOSURE_VERIFIED',
        null,
        requestId,
      ),
    );
  }

  enterGrace(
    tenantId: string,
    userId: string,
    role: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    assertMerchantLifecycleRole(role, requestId);
    return this.applyTransition(
      tenantId,
      userId,
      (r) => r,
      'GRACE',
      userId,
      'MERCHANT',
      'GRACE_STARTED',
      null,
      requestId,
    );
  }

  async closeUnretained(
    tenantId: string,
    userId: string,
    role: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    assertMerchantLifecycleRole(role, requestId);
    return this.applyTransition(
      tenantId,
      userId,
      (r) => {
        if (r.legalHold || r.retentionBasis) {
          lifecycleFail(
            'LIFECYCLE_LEGAL_HOLD',
            'Legal retention applies; closure is retained',
            requestId,
          );
        }
        return r;
      },
      'CLOSED',
      userId,
      'MERCHANT',
      'ACCOUNT_CLOSED',
      null,
      requestId,
      // AUDIT-5.2: re-check ALL closure obligations inside the SAME
      // transaction that writes CLOSED. A new order/refund/dispute/fulfilment/
      // settlement/legal-hold created after an earlier verify now aborts the
      // close transaction instead of leaving a closed account with obligations.
      (client) => this.assertClosurePrerequisitesOnClient(client, tenantId, userId, requestId),
    );
  }

  /**
   * Phase 9 A / Phase 10 C: a legal-hold target must be a real, non-deleted
   * tenant/user pair with durable evidence of a prior relationship. Active
   * membership is preferred; historical accounts that have exited remain
   * eligible when a tenant-scoped session or lifecycle record still exists.
   * Arbitrary tenant/user guesses are still rejected.
   */
  private async assertLegalHoldTarget(
    tenantId: string,
    userId: string,
    requestId: string,
  ): Promise<void> {
    const valid = await this.tx(tenantId, userId, async (client) => {
      const r = await client.query(
        `SELECT 1
           FROM public.tenant t
           JOIN public.app_user u ON u.id = $2 AND u.deleted_at IS NULL
          WHERE t.id = $1 AND t.deleted_at IS NULL
            AND (
              EXISTS (SELECT 1 FROM public.membership m
                       WHERE m.tenant_id=$1 AND m.user_id=$2)
              OR EXISTS (SELECT 1 FROM public.app_session s
                          WHERE s.tenant_id=$1 AND s.user_id=$2)
              OR EXISTS (SELECT 1 FROM public.account_lifecycle l
                          WHERE l.tenant_id=$1 AND l.user_id=$2)
            )
          LIMIT 1`,
        [tenantId, userId],
      );
      return (r.rowCount ?? 0) > 0;
    });
    if (!valid) {
      lifecycleFail(
        'LIFECYCLE_TARGET_NOT_FOUND',
        'Legal-hold target has no valid tenant relationship',
        requestId,
      );
    }
  }

  async applyLegalHold(
    tenantId: string,
    userId: string,
    actorId: string,
    retentionBasis: string,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    await this.assertLegalHoldTarget(tenantId, userId, requestId);
    if (!retentionBasis.trim()) {
      lifecycleFail('LIFECYCLE_RETENTION_BASIS_REQUIRED', 'Retention basis is required', requestId);
    }
    // First read current state to choose the transition target. Applying a hold
    // to ACTIVE/EXPORT_REQUESTED moves to RETAINED; to an already-RETAINED row
    // it is an in-place hold update (no-op state move via a self-transition is
    // not in the matrix, so we record the audit through a dedicated path).
    const current = await this.tx(tenantId, userId, (client) =>
      this.materialize(client, tenantId, userId),
    );
    if (current.state === 'RETAINED') {
      return this.updateHoldInPlace(tenantId, userId, actorId, retentionBasis, current, requestId);
    }
    return this.applyTransition(
      tenantId,
      userId,
      (r) => ({ ...r, legalHold: true, retentionBasis }),
      'RETAINED',
      actorId,
      'PLATFORM',
      'LEGAL_HOLD_APPLIED',
      retentionBasis,
      requestId,
    );
  }

  private async updateHoldInPlace(
    tenantId: string,
    userId: string,
    actorId: string,
    retentionBasis: string,
    current: AccountLifecycleRecord,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    return this.tx(tenantId, userId, async (client) => {
      const now = new Date().toISOString();
      await client.query(
        `UPDATE public.account_lifecycle
            SET legal_hold=true, retention_basis=$3, updated_at=$4
          WHERE tenant_id=$1 AND user_id=$2`,
        [tenantId, userId, retentionBasis, now],
      );
      await client.query(
        `INSERT INTO public.account_lifecycle_audit
           (id, tenant_id, user_id, at, actor_id, actor_scope, action, from_state, to_state, reason)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          `lcaudit_${randomBytes(12).toString('hex')}`,
          tenantId,
          userId,
          now,
          actorId,
          'PLATFORM',
          'LEGAL_HOLD_APPLIED',
          current.state,
          'RETAINED',
          retentionBasis,
        ],
      );
      const updated = await this.load(client, tenantId, userId);
      if (!updated)
        lifecycleFail('LIFECYCLE_READBACK_FAILED', 'Lifecycle readback failed', requestId);
      return toLifecycleView(updated);
    });
  }

  async releaseLegalHold(
    tenantId: string,
    userId: string,
    actorId: string,
    code: string | undefined,
    requestId: string,
  ): Promise<AccountLifecycleView> {
    await this.assertLegalHoldTarget(tenantId, userId, requestId);
    await this.mfaPolicy.assertStepUp(actorId, code, 'legal_hold_release', requestId);
    return this.applyTransition(
      tenantId,
      userId,
      (r) => ({ ...r, legalHold: false, retentionBasis: null }),
      'PURGED_ELIGIBLE',
      actorId,
      'PLATFORM',
      'LEGAL_HOLD_RELEASED',
      null,
      requestId,
    );
  }

  /** Cross-tenant ownership assertion (used before tenant-scoped reads). */
  async assertTenantOwnership(tenantId: string, userId: string, requestId: string): Promise<void> {
    const found = await this.tx(tenantId, userId, async (client) => {
      const r = await client.query(
        `SELECT 1 FROM public.account_lifecycle WHERE tenant_id=$1 AND user_id=$2`,
        [tenantId, userId],
      );
      return (r.rowCount ?? 0) > 0;
    });
    if (!found) {
      throw new UnauthorizedException(
        apiError('TENANT_ACCESS_DENIED' as never, 'Lifecycle record not found', requestId),
      );
    }
  }

  /** Dry-run cleanup candidates. NEVER deletes; legal hold and retention are respected. */
  async dryRunCleanup(_requestId: string): Promise<{
    candidates: Array<{ tenantId: string; userId: string; state: AccountLifecycleState }>;
    permanentDeleteAllowed: false;
  }> {
    const r = await this.pool.query(
      `SELECT tenant_id, user_id, state
         FROM public.account_lifecycle
        WHERE state IN ('CLOSED','RETAINED','PURGED_ELIGIBLE')
          AND legal_hold = false
          AND retention_basis IS NULL
          AND state = 'PURGED_ELIGIBLE'
        ORDER BY tenant_id, user_id`,
    );
    return {
      candidates: (r.rows as Row[]).map((row) => ({
        tenantId: String(row.tenant_id),
        userId: String(row.user_id),
        state: this.toState(row),
      })),
      permanentDeleteAllowed: false,
    };
  }
}
