import type {
  DeliveryResult,
  Dispute,
  DisputeEvidence,
  OutboxEntry,
  OpsAuditEntry,
  PlatformUser,
  SupportTicket,
  SystemSetting,
  TicketReply,
  UserNotification,
} from './ops.types';

/**
 * Ports & Adapters boundary. Every repository is append-only for historical
 * records (evidence / replies / notifications / audit / outbox). Mutations of
 * aggregate HEAD state use bounded update methods only; no generic delete.
 */
export interface DisputeRepositoryPort {
  save(dispute: Dispute): Dispute;
  findById(id: string): Dispute | null;
  list(): Dispute[];
  listByBuyer(buyerRef: string): Dispute[];
  listByTenant(tenantId: string): Dispute[];
  appendEvidence(disputeId: string, evidence: DisputeEvidence): Dispute;
}

/**
 * Authoritative order-ownership check for buyer disputes. A rejected check
 * means the order number is UNBOUND to the caller and the dispute MUST NOT be
 * created. Implementations must derive both values from the server, never
 * from a request body.
 */
export interface DisputeOrderBindingPort {
  assertBuyerOrderBinding(buyerRef: string, orderNo: string): Promise<void>;
}

export interface TicketRepositoryPort {
  save(ticket: SupportTicket): SupportTicket;
  findById(id: string): SupportTicket | null;
  list(): SupportTicket[];
  listByOwner(scope: 'BUYER' | 'MERCHANT', ownerId: string): SupportTicket[];
  appendReply(ticketId: string, reply: TicketReply): SupportTicket;
}

export interface NotificationRepositoryPort {
  append(notification: UserNotification): UserNotification;
  list(scope: string, principalId: string): UserNotification[];
  listUnread(scope: string, principalId: string): UserNotification[];
  findOwned(id: string, scope: string, principalId: string): UserNotification | null;
  markRead(id: string, at: string): UserNotification;
}

export interface OutboxRepositoryPort {
  enqueue(entry: OutboxEntry): OutboxEntry;
  findByDedupeKey(key: string): OutboxEntry | null;
  findById(id: string): OutboxEntry | null;
  list(): OutboxEntry[];
  listPending(): OutboxEntry[];
  update(entry: OutboxEntry): OutboxEntry;
}

export interface PlatformAdminRepositoryPort {
  listUsers(): PlatformUser[];
  findUser(id: string): PlatformUser | null;
  updateUser(user: PlatformUser): PlatformUser;
  listSettings(): SystemSetting[];
  findSetting(key: string): SystemSetting | null;
  saveSetting(setting: SystemSetting): SystemSetting;
}

export interface OpsAuditRepositoryPort {
  append(entry: OpsAuditEntry): OpsAuditEntry;
  list(): OpsAuditEntry[];
}

/**
 * A notification sink that NEVER sends email, SMS, HTTP or webhooks.
 * LOCAL_DELIVERED is an explicit in-process delivery marker.
 */
export interface NotificationSinkPort {
  deliver(entry: OutboxEntry): DeliveryResult;
}
