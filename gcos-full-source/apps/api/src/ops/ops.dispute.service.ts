import { Inject, Injectable, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  DISPUTE_TERMINAL_STATUSES,
  DISPUTE_TRANSITIONS,
  type DisputeStatus,
} from './ops.constants';
import { OpsAuditService } from './ops.audit';
import { opsForbidden, opsNotFound, opsStateConflict, opsTerminal } from './ops.errors';
import { opsId, opsNow } from './ops.ids';
import { NotificationCenterService } from './ops.notification';
import type { DisputeRepositoryPort } from './ops.ports';
import { OPS_DISPUTE_REPOSITORY } from './ops.tokens';
import type { Dispute, DisputeEvidence, DisputeView, OpsActor } from './ops.types';
import { readPlatformSupportPrincipal } from './ops.platform-recipient';
import { OPS_READ_STORE, type OpsReadStorePort } from './persistence/postgres-ops-read.store';

/** Buyer submits / merchant responds / platform adjudicates. Terminal states are immutable. */
@Injectable()
export class DisputeService {
  constructor(
    @Inject(OPS_DISPUTE_REPOSITORY) private readonly repo: DisputeRepositoryPort,
    private readonly audit: OpsAuditService,
    private readonly notification: NotificationCenterService,
    @Optional() @Inject(OPS_READ_STORE) private readonly readStore?: OpsReadStorePort,
  ) {}

  private view(dispute: Dispute): DisputeView {
    return {
      id: dispute.id,
      orderNo: dispute.orderNo,
      tenantId: dispute.tenantId,
      buyerRef: dispute.buyerRef,
      status: dispute.status,
      reason: dispute.reason,
      evidence: dispute.evidence.map((e) => ({
        id: e.id,
        authorScope: e.authorScope,
        sha256: e.sha256,
        content: e.content,
        createdAt: e.createdAt,
      })),
      resolutionReason: dispute.resolutionReason,
      resolvedBy: dispute.resolvedBy,
      createdAt: dispute.createdAt,
      updatedAt: dispute.updatedAt,
    };
  }

  private assertPlatform(actor: OpsActor): void {
    if (actor.scope !== 'PLATFORM') throw opsForbidden('只有平台可以执行争议裁决操作');
  }

  private assertOwner(dispute: Dispute, actor: OpsActor, scope: 'BUYER' | 'MERCHANT'): void {
    if (actor.scope !== scope) throw opsForbidden('主体类型不匹配');
    if (scope === 'BUYER' && dispute.buyerRef !== actor.id) throw opsNotFound('争议');
    if (scope === 'MERCHANT' && dispute.tenantId !== actor.id) throw opsNotFound('争议');
  }

  private assertMutable(dispute: Dispute): void {
    if (DISPUTE_TERMINAL_STATUSES.includes(dispute.status)) throw opsTerminal();
  }

  private owned(id: string, actor: OpsActor, scope: 'BUYER' | 'MERCHANT'): Dispute {
    const found = this.repo.findById(id, actor);
    if (!found) throw opsNotFound('争议');
    this.assertOwner(found, actor, scope);
    return found;
  }

  private transition(
    current: Dispute,
    next: DisputeStatus,
    actor: OpsActor,
    action: string,
    reason: string,
    requestId?: string,
  ): Dispute {
    this.assertMutable(current);
    if (!DISPUTE_TRANSITIONS[current.status].includes(next)) {
      throw opsStateConflict(current.status, next);
    }
    const updated = this.repo.save(
      { ...current, status: next, updatedAt: opsNow() },
      actor,
    );
    this.audit.record({ actor, action, target: `dispute:${current.id}`, reason, requestId });
    return updated;
  }

  private evidence(dispute: Dispute, actor: OpsActor, content: string): DisputeEvidence {
    this.assertMutable(dispute);
    return {
      id: opsId('opsevid'),
      authorScope: actor.scope,
      authorId: actor.id,
      content,
      sha256: createHash('sha256').update(content).digest('hex'),
      createdAt: opsNow(),
    };
  }

  private notify(dispute: Dispute, actor: OpsActor, event: string, message: string): void {
    const scope =
      actor.scope === 'BUYER' ? 'BUYER' : actor.scope === 'MERCHANT' ? 'MERCHANT' : 'PLATFORM';
    const principalId = actor.scope === 'PLATFORM' ? readPlatformSupportPrincipal() : actor.id;
    this.notification.enqueueAndDeliver({
      dedupeKey: `dispute:${dispute.id}:${event}`,
      scope,
      principalId,
      type: 'DISPUTE_EVENT',
      title: `争议 ${dispute.id} 状态更新`,
      body: message,
      sourceId: dispute.id,
    });
  }

  /* ------------------------------- Buyer ------------------------------ */

  /**
   * `actor` is ALWAYS supplied by BuyerOpsController from BuyerSessionGuard —
   * never from a request body. `orderNo` is a reference only; the HTTP layer
   * must first assert the order is bound to actor.id via the trust anchor.
   */
  createBuyer(input: {
    actor: OpsActor;
    orderNo: string;
    reason: string;
    requestId?: string;
  }): DisputeView {
    if (input.actor.scope !== 'BUYER') throw opsForbidden('只有买家可以提交争议');
    const now = opsNow();
    const created = this.repo.save({
      id: opsId('opsdisp'),
      orderNo: input.orderNo,
      tenantId: null,
      buyerRef: input.actor.id,
      reason: input.reason,
      status: 'OPEN',
      evidence: [],
      resolutionReason: null,
      resolvedBy: null,
      createdAt: now,
      updatedAt: now,
    }, input.actor);
    this.audit.record({
      actor: input.actor,
      action: 'DISPUTE_CREATED',
      target: `dispute:${created.id}`,
      reason: input.reason,
      requestId: input.requestId,
    });
    this.notification.enqueueAndDeliver({
      dedupeKey: `dispute:${created.id}:created`,
      scope: 'PLATFORM',
      principalId: readPlatformSupportPrincipal(),
      type: 'DISPUTE_CREATED',
      title: `新争议 ${created.id}`,
      body: `订单 ${created.orderNo} 提交争议：${created.reason}`,
      sourceId: created.id,
    });
    return this.view(created);
  }

  listForBuyer(buyerRef: string): DisputeView[] {
    return this.repo.listByBuyer(buyerRef).map((d) => this.view(d));
  }

  getForBuyer(id: string, buyerRef: string): DisputeView {
    return this.view(this.owned(id, { scope: 'BUYER', id: buyerRef }, 'BUYER'));
  }

  appendBuyerEvidence(input: {
    id: string;
    actor: OpsActor;
    content: string;
    requestId?: string;
  }): DisputeView {
    const current = this.owned(input.id, input.actor, 'BUYER');
    this.assertMutable(current);
    if (!['OPEN', 'EVIDENCE_REQUESTED'].includes(current.status)) {
      throw opsStateConflict(current.status, 'EVIDENCE_APPENDED');
    }
    const entry = this.evidence(current, input.actor, input.content);
    const updated = this.repo.appendEvidence(current.id, entry, input.actor);
    this.audit.record({
      actor: input.actor,
      action: 'DISPUTE_EVIDENCE_APPENDED',
      target: `dispute:${current.id}`,
      reason: 'buyer evidence',
      requestId: input.requestId,
    });
    this.notify(updated, input.actor, `evidence:${entry.id}`, '买家补充了争议证据');
    return this.view(updated);
  }

  cancelBuyer(input: {
    id: string;
    actor: OpsActor;
    reason: string;
    requestId?: string;
  }): DisputeView {
    const current = this.owned(input.id, input.actor, 'BUYER');
    const updated = this.transition(
      current,
      'CANCELLED',
      input.actor,
      'DISPUTE_CANCELLED',
      input.reason,
      input.requestId,
    );
    this.notify(updated, input.actor, 'cancelled', '买家撤回了争议');
    return this.view(updated);
  }

  /* ------------------------------ Merchant ---------------------------- */

  listForMerchant(tenantId: string): DisputeView[] {
    return this.repo.listByTenant(tenantId).map((d) => this.view(d));
  }

  getForMerchant(id: string, tenantId: string): DisputeView {
    return this.view(this.owned(id, { scope: 'MERCHANT', id: tenantId }, 'MERCHANT'));
  }

  respondMerchant(input: {
    id: string;
    actor: OpsActor;
    tenantId: string;
    content: string;
    requestId?: string;
  }): DisputeView {
    const current = this.owned(input.id, input.actor, 'MERCHANT');
    if (input.actor.id !== input.tenantId) throw opsForbidden('签名商户与会话租户不一致');
    this.assertMutable(current);
    if (current.status !== 'EVIDENCE_REQUESTED') {
      throw opsStateConflict(current.status, 'RESPONDED');
    }
    // Status is validated before any evidence append so an illegal response
    // cannot write an append-only record.
    const entry = this.evidence(current, input.actor, input.content);
    const withEvidence = this.repo.appendEvidence(current.id, entry, input.actor);
    const updated = this.transition(
      withEvidence,
      'RESPONDED',
      input.actor,
      'DISPUTE_RESPONDED',
      'merchant evidence',
      input.requestId,
    );
    this.notify(updated, input.actor, `responded:${entry.id}`, '商户提交了争议回应');
    return this.view(updated);
  }

  /* ------------------------------ Platform ---------------------------- */

  list(): DisputeView[] {
    return this.repo.list().map((d) => this.view(d));
  }

  /**
   * Platform list reads committed PostgreSQL rows in durable mode. The list
   * endpoint intentionally returns summary rows; evidence remains available
   * only through the separately authorized detail endpoint.
   */
  async listRead(): Promise<DisputeView[]> {
    if (this.readStore?.mode !== 'postgres') return this.list();
    const rows = await this.readStore.listDisputes({ platform: true, limit: 500 });
    return rows.map((row) => ({
      ...row,
      evidence: [],
      resolutionReason: null,
      resolvedBy: null,
    }));
  }

  get(id: string): DisputeView {
    // Platform review view: 0056 platform branch requires a non-empty actor ref.
    const found = this.repo.findById(id, { scope: 'PLATFORM', id: 'system:platform-dispute-read' });
    if (!found) throw opsNotFound('争议');
    return this.view(found);
  }

  /**
   * Platform-only tenant association. The merchant tenant is never accepted
   * from a merchant request; a platform reviewer binds it to the dispute.
   */
  linkTenant(input: {
    id: string;
    actor: OpsActor;
    tenantId: string;
    reason: string;
    requestId?: string;
  }): DisputeView {
    this.assertPlatform(input.actor);
    const current = this.getRaw(input.id, input.actor);
    this.assertMutable(current);
    const updated = this.repo.save({ ...current, tenantId: input.tenantId, updatedAt: opsNow() }, input.actor);
    this.audit.record({
      actor: input.actor,
      action: 'DISPUTE_TENANT_LINKED',
      target: `dispute:${current.id}`,
      reason: input.reason,
      requestId: input.requestId,
    });
    this.notify(updated, input.actor, 'tenant-linked', `争议已关联商户 ${input.tenantId}`);
    return this.view(updated);
  }

  requestEvidence(input: {
    id: string;
    actor: OpsActor;
    reason: string;
    requestId?: string;
  }): DisputeView {
    this.assertPlatform(input.actor);
    const current = this.getRaw(input.id, input.actor);
    const updated = this.transition(
      current,
      'EVIDENCE_REQUESTED',
      input.actor,
      'DISPUTE_EVIDENCE_REQUESTED',
      input.reason,
      input.requestId,
    );
    this.notify(updated, input.actor, 'evidence-requested', '平台要求补充争议证据');
    return this.view(updated);
  }

  underReview(input: {
    id: string;
    actor: OpsActor;
    reason: string;
    requestId?: string;
  }): DisputeView {
    this.assertPlatform(input.actor);
    const current = this.getRaw(input.id, input.actor);
    const updated = this.transition(
      current,
      'UNDER_REVIEW',
      input.actor,
      'DISPUTE_UNDER_REVIEW',
      input.reason,
      input.requestId,
    );
    this.notify(updated, input.actor, 'under-review', '争议进入平台复核');
    return this.view(updated);
  }

  resolve(input: {
    id: string;
    actor: OpsActor;
    decision: 'RESOLVED_BUYER' | 'RESOLVED_MERCHANT';
    reason: string;
    requestId?: string;
  }): DisputeView {
    this.assertPlatform(input.actor);
    const current = this.getRaw(input.id, input.actor);
    const updated = this.repo.save({
      ...this.transition(
        current,
        input.decision,
        input.actor,
        'DISPUTE_RESOLVED',
        input.reason,
        input.requestId,
      ),
      resolutionReason: input.reason,
      resolvedBy: input.actor.id,
    }, input.actor);
    this.notify(updated, input.actor, `resolved:${input.decision}`, `平台裁决：${input.decision}`);
    return this.view(updated);
  }

  close(input: { id: string; actor: OpsActor; reason: string; requestId?: string }): DisputeView {
    this.assertPlatform(input.actor);
    const current = this.getRaw(input.id, input.actor);
    const updated = this.transition(
      current,
      'CLOSED',
      input.actor,
      'DISPUTE_CLOSED',
      input.reason,
      input.requestId,
    );
    this.notify(updated, input.actor, 'closed', '争议已关闭');
    return this.view(updated);
  }

  private getRaw(id: string, actor?: OpsActor): Dispute {
    const found = this.repo.findById(id, actor);
    if (!found) throw opsNotFound('争议');
    return found;
  }
}
