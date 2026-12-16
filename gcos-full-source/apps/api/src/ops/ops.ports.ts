import type {
  DeliveryResult,
  OpsActor,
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
  /** actor is the server-resolved caller; adapters use it for the 0056 RLS context. */
  save(dispute: Dispute, actor?: OpsActor): Dispute;
  findById(id: string, actor?: OpsActor): Dispute | null;
  list(): Dispute[];
  listByBuyer(buyerRef: string): Dispute[];
  listByTenant(tenantId: string): Dispute[];
  appendEvidence(disputeId: string, evidence: DisputeEvidence, actor?: OpsActor): Dispute;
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

/** Context handed to a sink for one delivery attempt. */
export interface DeliveryContext {
  /** Stable per entry; a retry / takeover / replay reuses the same key. */
  readonly idempotencyKey: string;
  readonly attemptNo: number;
  readonly generation: number;
}

/** Result of reconciling an ambiguous attempt against the sink. */
export interface SinkQueryResult {
  readonly delivered: boolean;
  readonly externalRef: string | null;
}

/**
 * A notification sink that NEVER sends email, SMS, HTTP or webhooks.
 * LOCAL_DELIVERED is an explicit in-process delivery marker.
 *
 * v3 contract:
 *  - `deliver` is called OUTSIDE any database transaction and may be async.
 *  - A sink that cannot guarantee idempotency MUST implement `queryResult` so
 *    an UNKNOWN attempt can be reconciled instead of blindly retried.
 */
export interface NotificationSinkPort {
  deliver(
    entry: OutboxEntry,
    context?: DeliveryContext,
  ): DeliveryResult | Promise<DeliveryResult>;
  /** Optional reconciliation read. `null` means "the sink cannot tell". */
  queryResult?(idempotencyKey: string): Promise<SinkQueryResult | null> | SinkQueryResult | null;
}

