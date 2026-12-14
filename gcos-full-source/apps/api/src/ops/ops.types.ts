import type { DisputeStatus, OutboxStatus, PlatformRole, TicketStatus } from './ops.constants';

/** Actor is ALWAYS server-derived from a guard. Never accepted from a DTO. */
export type OpsActorScope = 'BUYER' | 'MERCHANT' | 'PLATFORM' | 'SYSTEM';

export interface OpsActor {
  readonly scope: OpsActorScope;
  readonly id: string;
  readonly role?: string;
}

export function platformActor(userId: string, role: string): OpsActor {
  return { scope: 'PLATFORM', id: userId, role };
}

export function buyerActor(buyerRef: string): OpsActor {
  return { scope: 'BUYER', id: buyerRef };
}

export function merchantActor(tenantId: string, userId: string): OpsActor {
  return { scope: 'MERCHANT', id: tenantId, role: userId };
}

export function systemActor(): OpsActor {
  return { scope: 'SYSTEM', id: 'internal-ops' };
}

/* ----------------------------- Dispute ----------------------------- */

export type EvidenceAuthorRole = OpsActorScope;

export interface DisputeEvidence {
  readonly id: string;
  readonly authorScope: EvidenceAuthorRole;
  readonly authorId: string;
  readonly content: string;
  readonly sha256: string;
  readonly createdAt: string;
}

export interface Dispute {
  readonly id: string;
  readonly orderNo: string;
  readonly tenantId: string | null;
  readonly buyerRef: string;
  readonly reason: string;
  readonly status: DisputeStatus;
  readonly evidence: readonly DisputeEvidence[];
  readonly resolutionReason: string | null;
  readonly resolvedBy: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DisputeView {
  id: string;
  orderNo: string;
  tenantId: string | null;
  buyerRef: string;
  status: DisputeStatus;
  reason: string;
  evidence: Array<{
    id: string;
    authorScope: EvidenceAuthorRole;
    sha256: string;
    content: string;
    createdAt: string;
  }>;
  resolutionReason: string | null;
  resolvedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/* --------------------------- Support ticket -------------------------- */

export interface TicketReply {
  readonly id: string;
  readonly authorScope: OpsActorScope;
  readonly authorId: string;
  readonly body: string;
  readonly createdAt: string;
}

export interface SupportTicket {
  readonly id: string;
  readonly ownerScope: 'BUYER' | 'MERCHANT';
  readonly ownerId: string;
  readonly tenantId: string | null;
  readonly subject: string;
  readonly body: string;
  readonly status: TicketStatus;
  readonly assigneeId: string | null;
  readonly replies: readonly TicketReply[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TicketView {
  id: string;
  ownerScope: 'BUYER' | 'MERCHANT';
  subject: string;
  body: string;
  status: TicketStatus;
  assigneeId: string | null;
  replies: TicketViewReply[];
  createdAt: string;
  updatedAt: string;
}

export interface TicketViewReply {
  id: string;
  authorScope: OpsActorScope;
  body: string;
  createdAt: string;
}

/* ------------------------- Notification center ----------------------- */

export type NotificationScope = 'BUYER' | 'MERCHANT' | 'PLATFORM';

export interface UserNotification {
  readonly id: string;
  readonly scope: NotificationScope;
  readonly principalId: string;
  readonly type: string;
  readonly title: string;
  readonly body: string;
  readonly sourceId: string | null;
  readonly readAt: string | null;
  readonly createdAt: string;
}

export interface OutboxEntry {
  readonly id: string;
  readonly dedupeKey: string;
  readonly scope: NotificationScope;
  readonly principalId: string;
  readonly type: string;
  readonly title: string;
  readonly body: string;
  readonly sourceId: string | null;
  readonly status: OutboxStatus;
  readonly attempts: number;
  readonly lastError: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Structured result of a bounded outbox relay pass (no external side effect). */
export interface OutboxRelaySummary {
  readonly requestedLimit: number;
  readonly batchSize: number;
  readonly attempted: number;
  readonly sent: number;
  readonly pending: number;
  readonly deadLettered: number;
  readonly entries: readonly OutboxEntry[];
}

export interface DeliveryResult {
  readonly status: 'LOCAL_DELIVERED';
  readonly sink: 'NOOP';
  readonly deliveredAt: string;
}

export interface NotificationEnqueueInput {
  readonly dedupeKey: string;
  readonly scope: NotificationScope;
  readonly principalId: string;
  readonly type: string;
  readonly title: string;
  readonly body: string;
  readonly sourceId?: string;
}

/* --------------------------- Platform admin -------------------------- */

export interface PlatformUser {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly role: PlatformRole;
  readonly status: 'ACTIVE' | 'SUSPENDED';
  readonly createdAt: string;
}

export interface SystemSetting {
  readonly key: string;
  readonly value: string;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

/* ------------------------------- Audit -------------------------------- */

export interface OpsAuditEntry {
  readonly id: string;
  readonly actorScope: OpsActorScope;
  readonly actorId: string;
  readonly actorRole: string | null;
  readonly action: string;
  readonly target: string;
  readonly reason: string | null;
  readonly result: string;
  readonly requestId: string | null;
  readonly createdAt: string;
}

export interface OpsAuditInput {
  readonly actor: OpsActor;
  readonly action: string;
  readonly target: string;
  readonly reason?: string;
  readonly result?: string;
  readonly requestId?: string;
}
