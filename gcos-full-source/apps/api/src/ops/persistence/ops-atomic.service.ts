import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { readOpsPersistenceMode, type OpsPersistenceMode } from './ops-persistence-mode';
import {
  PostgresOpsStore,
  type AtomicDisputeInput,
  type AtomicMutationInput,
  type AtomicMutationResult,
  type AtomicTicketInput,
} from './postgres-ops-store';
import type { DisputeView, TicketView } from '../ops.types';

export interface ShadowProjectionResult {
  readonly attempted: boolean;
  readonly wouldSucceed: boolean;
  readonly error: string | null;
}

/**
 * Phase 7 facade used by real Ops write call sites.
 *
 * - memory   : callers use the legacy synchronous services; this facade is not
 *              used for authority.
 * - shadow   : before the memory write, the FULL atomic PG sequence is executed
 *              and ROLLED BACK (projection only). Memory remains the sole
 *              authority; no dual write ever becomes visible.
 * - postgres : the atomic PG path is authoritative and committed. No memory
 *              business authority is used. Fail-closed on any error.
 */
@Injectable()
export class OpsAtomicService {
  private readonly mode: OpsPersistenceMode;
  private readonly metrics = {
    shadowProjections: 0,
    shadowFailures: 0,
    committedWrites: 0,
  };

  constructor(private readonly store: PostgresOpsStore) {
    this.mode = readOpsPersistenceMode();
  }

  getMode(): OpsPersistenceMode {
    return this.mode;
  }

  getMetrics(): Readonly<typeof this.metrics> {
    return { ...this.metrics };
  }

  isPostgres(): boolean {
    return this.mode === 'postgres';
  }

  /** Shadow-only: observe whether the atomic path would succeed; never commits. */
  async projectDispute(input: AtomicDisputeInput): Promise<ShadowProjectionResult> {
    if (this.mode !== 'shadow') {
      return { attempted: false, wouldSucceed: false, error: 'NOT_SHADOW_MODE' };
    }
    try {
      await this.store.projectDispute(input);
      this.metrics.shadowProjections += 1;
      return { attempted: true, wouldSucceed: true, error: null };
    } catch (error) {
      this.metrics.shadowFailures += 1;
      return {
        attempted: true,
        wouldSucceed: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /** Authoritative dispute creation in postgres mode. */
  async createDispute(input: AtomicDisputeInput): Promise<DisputeView> {
    if (this.mode !== 'postgres') {
      throw new Error('OPS_ATOMIC_NOT_POSTGRES_MODE');
    }
    const result = await this.store.createDispute(input);
    if (!result.replayed) this.metrics.committedWrites += 1;
    return this.disputeView(await this.store.readDispute(result.value, input.actor));
  }

  /** Authoritative ticket creation in postgres mode. */
  async createTicket(input: AtomicTicketInput): Promise<TicketView> {
    if (this.mode !== 'postgres') {
      throw new Error('OPS_ATOMIC_NOT_POSTGRES_MODE');
    }
    const result = await this.store.createTicket(input);
    if (!result.replayed) this.metrics.committedWrites += 1;
    const r = await this.store.readTicket(result.value);
    if (!r) throw new ServiceUnavailableException('OPS_TICKET_READBACK_FAILED');
    return {
      id: String(r.id),
      ownerScope: r.owner_scope as 'BUYER' | 'MERCHANT',
      subject: String(r.subject),
      body: String(r.body),
      status: r.status as TicketView['status'],
      assigneeId:
        r.assignee_id === null || r.assignee_id === undefined ? null : String(r.assignee_id),
      replies: [],
      createdAt: new Date(r.created_at as string | Date).toISOString(),
      updatedAt: new Date(r.updated_at as string | Date).toISOString(),
    };
  }

  private assertPostgres(): void {
    if (this.mode !== 'postgres') throw new Error('OPS_ATOMIC_NOT_POSTGRES_MODE');
  }

  /** Phase 14: append dispute evidence atomically with audit + outbox. */
  async appendEvidence(input: AtomicMutationInput): Promise<AtomicMutationResult> {
    this.assertPostgres();
    const result = await this.store.appendDisputeEvidence(input);
    if (!result.replayed) this.metrics.committedWrites += 1;
    return result;
  }

  /** Phase 14: reply to a ticket atomically with audit + outbox. */
  async replyTicket(input: AtomicMutationInput): Promise<AtomicMutationResult> {
    this.assertPostgres();
    const result = await this.store.replyTicket(input);
    if (!result.replayed) this.metrics.committedWrites += 1;
    return result;
  }

  /** Phase 14: reopen a ticket atomically with audit + outbox. */
  async reopenTicket(input: AtomicMutationInput): Promise<AtomicMutationResult> {
    this.assertPostgres();
    const result = await this.store.reopenTicket(input);
    if (!result.replayed) this.metrics.committedWrites += 1;
    return result;
  }

  /** Phase 14: mark a notification read atomically with audit + outbox. */
  async markNotificationRead(input: AtomicMutationInput): Promise<AtomicMutationResult> {
    this.assertPostgres();
    const result = await this.store.markNotificationRead(input);
    if (!result.replayed) this.metrics.committedWrites += 1;
    return result;
  }

  /** Phase 14: dispute status transition atomically with audit + outbox. */
  async transitionDispute(input: AtomicMutationInput): Promise<AtomicMutationResult> {
    this.assertPostgres();
    const result = await this.store.transitionDispute(input);
    if (!result.replayed) this.metrics.committedWrites += 1;
    return result;
  }

  /** Phase 14: ticket status transition atomically with audit + outbox. */
  async transitionTicket(input: AtomicMutationInput): Promise<AtomicMutationResult> {
    this.assertPostgres();
    const result = await this.store.transitionTicket(input);
    if (!result.replayed) this.metrics.committedWrites += 1;
    return result;
  }

  private disputeView(row: Record<string, unknown> | null): DisputeView {
    if (!row) throw new ServiceUnavailableException('OPS_DISPUTE_READBACK_FAILED');
    return {
      id: String(row.id),
      orderNo: String(row.order_no),
      tenantId:
        row.tenant_id === null || row.tenant_id === undefined ? null : String(row.tenant_id),
      buyerRef: String(row.buyer_ref),
      status: row.status as DisputeView['status'],
      reason: String(row.reason),
      evidence: [],
      resolutionReason:
        row.resolution_reason === null || row.resolution_reason === undefined
          ? null
          : String(row.resolution_reason),
      resolvedBy:
        row.resolved_by === null || row.resolved_by === undefined ? null : String(row.resolved_by),
      createdAt: new Date(row.created_at as string | Date).toISOString(),
      updatedAt: new Date(row.updated_at as string | Date).toISOString(),
    };
  }
}
