import { Injectable } from '@nestjs/common';
import { opsNow } from '../ops.ids';
import type {
  DisputeRepositoryPort,
  NotificationRepositoryPort,
  OutboxRepositoryPort,
  OpsAuditRepositoryPort,
  PlatformAdminRepositoryPort,
  TicketRepositoryPort,
} from '../ops.ports';
import type {
  Dispute,
  DisputeEvidence,
  OutboxEntry,
  OpsAuditEntry,
  PlatformUser,
  SupportTicket,
  SystemSetting,
  TicketReply,
  UserNotification,
} from '../ops.types';

/**
 * LOCAL_ONLY shared in-memory store. No SQL, no provider, no external side
 * effect. Historical records are append-only: no generic update/delete exists.
 * The store is a single process-local singleton shared by the adapters below.
 */
@Injectable()
export class OpsMemoryStore {
  readonly disputes = new Map<string, Dispute>();
  readonly tickets = new Map<string, SupportTicket>();
  readonly notifications = new Map<string, UserNotification>();
  readonly outbox = new Map<string, OutboxEntry>();
  readonly outboxByKey = new Map<string, string>();
  readonly users = new Map<string, PlatformUser>();
  readonly settings = new Map<string, SystemSetting>();
  readonly auditEntries: OpsAuditEntry[] = [];

  constructor() {
    const seededAt = '2026-01-01T00:00:00.000Z';
    for (const user of [
      {
        id: 'opsusr_owner_1',
        email: 'owner1@gcos.local',
        displayName: 'Owner One',
        role: 'PLATFORM_OWNER' as const,
      },
      {
        id: 'opsusr_owner_2',
        email: 'owner2@gcos.local',
        displayName: 'Owner Two',
        role: 'PLATFORM_OWNER' as const,
      },
      {
        id: 'opsusr_admin_1',
        email: 'admin@gcos.local',
        displayName: 'Platform Admin',
        role: 'PLATFORM_ADMIN' as const,
      },
      {
        id: 'opsusr_support_1',
        email: 'support@gcos.local',
        displayName: 'Platform Support',
        role: 'PLATFORM_SUPPORT' as const,
      },
      {
        id: 'opsusr_viewer_1',
        email: 'viewer@gcos.local',
        displayName: 'Platform Viewer',
        role: 'PLATFORM_VIEWER' as const,
      },
    ]) {
      this.users.set(user.id, { ...user, status: 'ACTIVE', createdAt: seededAt });
    }
    this.settings.set('support.sla_hours', {
      key: 'support.sla_hours',
      value: '48',
      updatedAt: seededAt,
      updatedBy: 'system',
    });
  }
}

@Injectable()
export class InMemoryDisputeRepository implements DisputeRepositoryPort {
  constructor(private readonly store: OpsMemoryStore) {}

  save(dispute: Dispute): Dispute {
    const copy: Dispute = { ...dispute, evidence: [...dispute.evidence] };
    this.store.disputes.set(copy.id, copy);
    return { ...copy, evidence: [...copy.evidence] };
  }

  findById(id: string): Dispute | null {
    const found = this.store.disputes.get(id);
    return found ? { ...found, evidence: [...found.evidence] } : null;
  }

  list(): Dispute[] {
    return [...this.store.disputes.values()].map((d) => ({ ...d, evidence: [...d.evidence] }));
  }

  listByBuyer(buyerRef: string): Dispute[] {
    return this.list().filter((d) => d.buyerRef === buyerRef);
  }

  listByTenant(tenantId: string): Dispute[] {
    return this.list().filter((d) => d.tenantId === tenantId);
  }

  appendEvidence(disputeId: string, evidence: DisputeEvidence): Dispute {
    const current = this.store.disputes.get(disputeId);
    if (!current) throw new Error('OPS_DISPUTE_MISSING');
    const next: Dispute = {
      ...current,
      evidence: [...current.evidence, evidence],
      updatedAt: opsNow(),
    };
    this.store.disputes.set(disputeId, next);
    return { ...next, evidence: [...next.evidence] };
  }
}

@Injectable()
export class InMemoryTicketRepository implements TicketRepositoryPort {
  constructor(private readonly store: OpsMemoryStore) {}

  save(ticket: SupportTicket): SupportTicket {
    const copy: SupportTicket = { ...ticket, replies: [...ticket.replies] };
    this.store.tickets.set(copy.id, copy);
    return { ...copy, replies: [...copy.replies] };
  }

  findById(id: string): SupportTicket | null {
    const found = this.store.tickets.get(id);
    return found ? { ...found, replies: [...found.replies] } : null;
  }

  list(): SupportTicket[] {
    return [...this.store.tickets.values()].map((t) => ({ ...t, replies: [...t.replies] }));
  }

  listByOwner(scope: 'BUYER' | 'MERCHANT', ownerId: string): SupportTicket[] {
    return this.list().filter((t) => t.ownerScope === scope && t.ownerId === ownerId);
  }

  appendReply(ticketId: string, reply: TicketReply): SupportTicket {
    const current = this.store.tickets.get(ticketId);
    if (!current) throw new Error('OPS_TICKET_MISSING');
    const next: SupportTicket = {
      ...current,
      replies: [...current.replies, reply],
      updatedAt: opsNow(),
    };
    this.store.tickets.set(ticketId, next);
    return { ...next, replies: [...next.replies] };
  }
}

@Injectable()
export class InMemoryNotificationRepository implements NotificationRepositoryPort {
  constructor(private readonly store: OpsMemoryStore) {}

  append(notification: UserNotification): UserNotification {
    const copy = { ...notification };
    this.store.notifications.set(copy.id, copy);
    return { ...copy };
  }

  list(scope: string, principalId: string): UserNotification[] {
    return [...this.store.notifications.values()]
      .filter((n) => n.scope === scope && n.principalId === principalId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((n) => ({ ...n }));
  }

  listUnread(scope: string, principalId: string): UserNotification[] {
    return this.list(scope, principalId).filter((n) => n.readAt === null);
  }

  findOwned(id: string, scope: string, principalId: string): UserNotification | null {
    const found = this.store.notifications.get(id);
    if (!found || found.scope !== scope || found.principalId !== principalId) return null;
    return { ...found };
  }

  markRead(id: string, at: string): UserNotification {
    const current = this.store.notifications.get(id);
    if (!current) throw new Error('OPS_NOTIFICATION_MISSING');
    const next = { ...current, readAt: at };
    this.store.notifications.set(id, next);
    return { ...next };
  }
}

@Injectable()
export class InMemoryOutboxRepository implements OutboxRepositoryPort {
  constructor(private readonly store: OpsMemoryStore) {}

  enqueue(entry: OutboxEntry): OutboxEntry {
    const existingId = this.store.outboxByKey.get(entry.dedupeKey);
    if (existingId) {
      const existing = this.store.outbox.get(existingId);
      if (existing) return { ...existing };
    }
    const copy = { ...entry };
    this.store.outbox.set(copy.id, copy);
    this.store.outboxByKey.set(copy.dedupeKey, copy.id);
    return { ...copy };
  }

  findByDedupeKey(key: string): OutboxEntry | null {
    const id = this.store.outboxByKey.get(key);
    const found = id ? this.store.outbox.get(id) : undefined;
    return found ? { ...found } : null;
  }

  findById(id: string): OutboxEntry | null {
    const found = this.store.outbox.get(id);
    return found ? { ...found } : null;
  }

  list(): OutboxEntry[] {
    return [...this.store.outbox.values()].map((e) => ({ ...e }));
  }

  listPending(): OutboxEntry[] {
    return this.list().filter((e) => e.status === 'PENDING');
  }

  update(entry: OutboxEntry): OutboxEntry {
    if (!this.store.outbox.has(entry.id)) throw new Error('OPS_OUTBOX_MISSING');
    const copy = { ...entry };
    this.store.outbox.set(copy.id, copy);
    return { ...copy };
  }
}

@Injectable()
export class InMemoryPlatformAdminRepository implements PlatformAdminRepositoryPort {
  constructor(private readonly store: OpsMemoryStore) {}

  listUsers(): PlatformUser[] {
    return [...this.store.users.values()].map((u) => ({ ...u }));
  }

  findUser(id: string): PlatformUser | null {
    const found = this.store.users.get(id);
    return found ? { ...found } : null;
  }

  updateUser(user: PlatformUser): PlatformUser {
    if (!this.store.users.has(user.id)) throw new Error('OPS_USER_MISSING');
    const copy = { ...user };
    this.store.users.set(copy.id, copy);
    return { ...copy };
  }

  listSettings(): SystemSetting[] {
    return [...this.store.settings.values()]
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((s) => ({ ...s }));
  }

  findSetting(key: string): SystemSetting | null {
    const found = this.store.settings.get(key);
    return found ? { ...found } : null;
  }

  saveSetting(setting: SystemSetting): SystemSetting {
    const copy = { ...setting };
    this.store.settings.set(copy.key, copy);
    return { ...copy };
  }
}

@Injectable()
export class InMemoryOpsAuditRepository implements OpsAuditRepositoryPort {
  constructor(private readonly store: OpsMemoryStore) {}

  append(entry: OpsAuditEntry): OpsAuditEntry {
    const copy = { ...entry };
    this.store.auditEntries.push(copy); // append-only: no update/delete API exists
    return { ...copy };
  }

  list(): OpsAuditEntry[] {
    return this.store.auditEntries.map((e) => ({ ...e }));
  }
}
