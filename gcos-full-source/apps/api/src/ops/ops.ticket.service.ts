import { Inject, Injectable, Optional } from '@nestjs/common';
import { TICKET_TRANSITIONS, type TicketStatus } from './ops.constants';
import { OpsAuditService } from './ops.audit';
import { opsForbidden, opsNotFound, opsStateConflict } from './ops.errors';
import { opsId, opsNow } from './ops.ids';
import { NotificationCenterService } from './ops.notification';
import type { TicketRepositoryPort } from './ops.ports';
import {
  OPS_READ_STORE,
  type OpsReadFilter,
  type OpsReadStorePort,
} from './persistence/postgres-ops-read.store';
import { OPS_TICKET_REPOSITORY } from './ops.tokens';
import type { OpsActor, SupportTicket, TicketView } from './ops.types';
import { readPlatformSupportPrincipal } from './ops.platform-recipient';

/** Support ticket lifecycle with append-only replies and internal notification intents. */
@Injectable()
export class TicketService {
  constructor(
    @Inject(OPS_TICKET_REPOSITORY) private readonly repo: TicketRepositoryPort,
    private readonly audit: OpsAuditService,
    private readonly notification: NotificationCenterService,
    @Optional()
    @Inject(OPS_READ_STORE)
    private readonly readStore?: OpsReadStorePort,
  ) {}

  private view(ticket: SupportTicket): TicketView {
    return {
      id: ticket.id,
      ownerScope: ticket.ownerScope,
      subject: ticket.subject,
      body: ticket.body,
      status: ticket.status,
      assigneeId: ticket.assigneeId,
      replies: ticket.replies.map((r) => ({
        id: r.id,
        authorScope: r.authorScope,
        body: r.body,
        createdAt: r.createdAt,
      })),
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
    };
  }

  private getRaw(id: string): SupportTicket {
    const found = this.repo.findById(id);
    if (!found) throw opsNotFound('客服工单');
    return found;
  }

  private assertOwn(ticket: SupportTicket, actor: OpsActor): void {
    if (actor.scope !== 'BUYER' && actor.scope !== 'MERCHANT') {
      throw opsForbidden('客服工单仅能由买家、商户或平台处理');
    }
    if (ticket.ownerScope !== actor.scope || ticket.ownerId !== actor.id) {
      throw opsNotFound('客服工单');
    }
  }

  private transition(
    current: SupportTicket,
    next: TicketStatus,
    actor: OpsActor,
    action: string,
    reason: string,
    requestId?: string,
  ): SupportTicket {
    if (next !== current.status && !TICKET_TRANSITIONS[current.status].includes(next)) {
      throw opsStateConflict(current.status, next);
    }
    const updated = this.repo.save({ ...current, status: next, updatedAt: opsNow() });
    this.audit.record({ actor, action, target: `ticket:${current.id}`, reason, requestId });
    return updated;
  }

  private notify(ticket: SupportTicket, actor: OpsActor, event: string, message: string): void {
    const targetScope = actor.scope === 'PLATFORM' ? ticket.ownerScope : 'PLATFORM';
    const targetPrincipal = actor.scope === 'PLATFORM' ? ticket.ownerId : readPlatformSupportPrincipal();
    this.notification.enqueueAndDeliver({
      dedupeKey: `ticket:${ticket.id}:${event}`,
      scope: targetScope,
      principalId: targetPrincipal,
      type: 'TICKET_EVENT',
      title: `工单 ${ticket.id} 更新`,
      body: message,
      sourceId: ticket.id,
    });
  }

  create(input: {
    actor: OpsActor;
    subject: string;
    body: string;
    requestId?: string;
  }): TicketView {
    if (input.actor.scope !== 'BUYER' && input.actor.scope !== 'MERCHANT') {
      throw opsForbidden('只有买家或商户可以创建客服工单');
    }
    const now = opsNow();
    const created = this.repo.save({
      id: opsId('opstkt'),
      ownerScope: input.actor.scope,
      ownerId: input.actor.id,
      tenantId: input.actor.scope === 'MERCHANT' ? input.actor.id : null,
      subject: input.subject,
      body: input.body,
      status: 'OPEN',
      assigneeId: null,
      replies: [],
      createdAt: now,
      updatedAt: now,
    });
    this.audit.record({
      actor: input.actor,
      action: 'TICKET_CREATED',
      target: `ticket:${created.id}`,
      reason: input.subject,
      requestId: input.requestId,
    });
    this.notify(created, input.actor, 'created', `新工单：${created.subject}`);
    return this.view(created);
  }

  listForOwner(actor: OpsActor): TicketView[] {
    if (actor.scope !== 'BUYER' && actor.scope !== 'MERCHANT') throw opsNotFound('客服工单');
    return this.repo.listByOwner(actor.scope, actor.id).map((t) => this.view(t));
  }

  getForOwner(id: string, actor: OpsActor): TicketView {
    const ticket = this.getRaw(id);
    this.assertOwn(ticket, actor);
    return this.view(ticket);
  }

  /**
   * P15 P1-B: authenticated read path. Memory mode keeps the legacy in-memory
   * authority; postgres mode reads the committed rows through the read-only
   * store with server-derived scope filters. No dual-write is introduced.
   */
  async listForOwnerRead(actor: OpsActor): Promise<TicketView[]> {
    if (actor.scope !== 'BUYER' && actor.scope !== 'MERCHANT') throw opsNotFound('客服工单');
    if (this.readStore?.mode !== 'postgres') return this.listForOwner(actor);
    const filter: OpsReadFilter = {
      ownerScope: actor.scope,
      ownerId: actor.id,
      ...(actor.scope === 'MERCHANT' ? { tenantId: actor.id } : {}),
      limit: 200,
    };
    return [...(await this.readStore.listTicketViews(filter))];
  }

  async getForOwnerRead(id: string, actor: OpsActor): Promise<TicketView> {
    if (actor.scope !== 'BUYER' && actor.scope !== 'MERCHANT') throw opsNotFound('客服工单');
    if (this.readStore?.mode !== 'postgres') return this.getForOwner(id, actor);
    const filter: OpsReadFilter = {
      ownerScope: actor.scope,
      ownerId: actor.id,
      ...(actor.scope === 'MERCHANT' ? { tenantId: actor.id } : {}),
    };
    const view = await this.readStore.findTicketView(id, filter);
    if (!view) throw opsNotFound('客服工单');
    return view;
  }

  list(): TicketView[] {
    return this.repo.list().map((t) => this.view(t));
  }

  /** Platform governance read path; platform scope is server-derived. */
  async listRead(): Promise<TicketView[]> {
    if (this.readStore?.mode !== 'postgres') return this.list();
    return [...(await this.readStore.listTicketViews({ platform: true, limit: 500 }))];
  }

  async getRead(id: string): Promise<TicketView> {
    if (this.readStore?.mode !== 'postgres') return this.get(id);
    const view = await this.readStore.findTicketView(id, { platform: true });
    if (!view) throw opsNotFound('客服工单');
    return view;
  }

  get(id: string): TicketView {
    return this.view(this.getRaw(id));
  }

  assign(input: {
    id: string;
    actor: OpsActor;
    assigneeId: string;
    requestId?: string;
  }): TicketView {
    if (input.actor.scope !== 'PLATFORM') throw opsForbidden('只有平台可以分派工单');
    const current = this.getRaw(input.id);
    const updated = this.repo.save({
      ...this.transition(
        current,
        'ASSIGNED',
        input.actor,
        'TICKET_ASSIGNED',
        input.assigneeId,
        input.requestId,
      ),
      assigneeId: input.assigneeId,
    });
    this.notify(updated, input.actor, 'assigned', `工单已分派给 ${input.assigneeId}`);
    return this.view(updated);
  }

  startProgress(input: { id: string; actor: OpsActor; requestId?: string }): TicketView {
    if (input.actor.scope !== 'PLATFORM') throw opsForbidden('只有平台可以推进工单处理');
    const current = this.getRaw(input.id);
    const updated = this.transition(
      current,
      'IN_PROGRESS',
      input.actor,
      'TICKET_IN_PROGRESS',
      'platform accepted',
      input.requestId,
    );
    this.notify(updated, input.actor, 'in-progress', '工单处理中');
    return this.view(updated);
  }

  reply(input: { id: string; actor: OpsActor; body: string; requestId?: string }): TicketView {
    const current = this.getRaw(input.id);
    if (input.actor.scope === 'PLATFORM') {
      // platform reply → wait for customer
    } else {
      this.assertOwn(current, input.actor);
    }
    if (['RESOLVED', 'CLOSED'].includes(current.status)) {
      throw opsStateConflict(current.status, 'REPLY');
    }
    const reply = {
      id: opsId('opsreply'),
      authorScope: input.actor.scope,
      authorId: input.actor.id,
      body: input.body,
      createdAt: opsNow(),
    };
    const withReply = this.repo.appendReply(current.id, reply);
    this.audit.record({
      actor: input.actor,
      action: 'TICKET_REPLIED',
      target: `ticket:${current.id}`,
      reason: 'reply',
      requestId: input.requestId,
    });
    if (
      input.actor.scope === 'PLATFORM' &&
      ['ASSIGNED', 'IN_PROGRESS', 'WAITING_CUSTOMER'].includes(current.status)
    ) {
      const updated = this.transition(
        withReply,
        'WAITING_CUSTOMER',
        input.actor,
        'TICKET_WAITING_CUSTOMER',
        'platform replied',
        input.requestId,
      );
      this.notify(updated, input.actor, `reply:${reply.id}`, '平台已回复，等待您的反馈');
      return this.view(updated);
    }
    if (
      input.actor.scope !== 'PLATFORM' &&
      ['ASSIGNED', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'REOPEN'].includes(current.status)
    ) {
      const updated = this.transition(
        withReply,
        'IN_PROGRESS',
        input.actor,
        'TICKET_IN_PROGRESS',
        'customer replied',
        input.requestId,
      );
      this.notify(updated, input.actor, `reply:${reply.id}`, '客户已回复工单');
      return this.view(updated);
    }
    this.notify(withReply, input.actor, `reply:${reply.id}`, '工单收到新回复');
    return this.view(withReply);
  }

  resolve(input: { id: string; actor: OpsActor; reason: string; requestId?: string }): TicketView {
    if (input.actor.scope !== 'PLATFORM') throw opsForbidden('只有平台可以办结工单');
    const current = this.getRaw(input.id);
    const updated = this.transition(
      current,
      'RESOLVED',
      input.actor,
      'TICKET_RESOLVED',
      input.reason,
      input.requestId,
    );
    this.notify(updated, input.actor, 'resolved', '工单已办结');
    return this.view(updated);
  }

  close(input: { id: string; actor: OpsActor; reason: string; requestId?: string }): TicketView {
    const current = this.getRaw(input.id);
    if (input.actor.scope !== 'PLATFORM') this.assertOwn(current, input.actor);
    const updated = this.transition(
      current,
      'CLOSED',
      input.actor,
      'TICKET_CLOSED',
      input.reason,
      input.requestId,
    );
    this.notify(updated, input.actor, 'closed', '工单已关闭');
    return this.view(updated);
  }

  reopen(input: { id: string; actor: OpsActor; reason: string; requestId?: string }): TicketView {
    const current = this.getRaw(input.id);
    if (input.actor.scope !== 'PLATFORM') this.assertOwn(current, input.actor);
    const updated = this.transition(
      current,
      'REOPEN',
      input.actor,
      'TICKET_REOPENED',
      input.reason,
      input.requestId,
    );
    this.notify(updated, input.actor, 'reopened', '工单已重开');
    return this.view(updated);
  }
}
