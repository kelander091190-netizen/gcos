import { RefundDomainError } from '../refund.errors';
import type { RefundAuditEntry, RefundOrderContext, RefundRecord } from '../refund.types';
import type { RefundRepositoryPort } from '../refund.ports';

/**
 * Source-level repository used for R1 offline tests. It models CAS + per-order
 * locking in memory and is NEVER represented as PostgreSQL persistence or R2
 * runtime verification. R2 supplies the real Postgres adapter.
 */
export class InMemoryRefundRepository implements RefundRepositoryPort {
  private readonly contexts = new Map<string, RefundOrderContext>();
  private readonly records = new Map<string, RefundRecord>();
  private readonly requestIndex = new Map<string, string>();
  private readonly evidenceIndex = new Map<string, string>();
  private readonly firstDigest = new Map<string, string>();
  private readonly audits = new Map<string, RefundAuditEntry[]>();
  private readonly locks = new Map<string, Promise<unknown>>();

  async seedOrderContext(context: RefundOrderContext): Promise<void> {
    this.contexts.set(`${context.tenantId}:${context.orderId}`, context);
  }

  async getOrderContext(tenantId: string, orderId: string): Promise<RefundOrderContext | null> {
    return this.contexts.get(`${tenantId}:${orderId}`) ?? null;
  }

  async findOrderContextByOrderId(orderId: string): Promise<RefundOrderContext | null> {
    for (const context of this.contexts.values()) {
      if (context.orderId === orderId) return context;
    }
    return null;
  }

  async withOrderItemLock<T>(
    tenantId: string,
    orderItemId: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const key = `${tenantId}:${orderItemId}`;
    const previous = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => gate);
    this.locks.set(key, tail);
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (this.locks.get(key) === tail) this.locks.delete(key);
    }
  }

  async findByRequestIdempotency(key: string): Promise<RefundRecord | null> {
    const id = this.requestIndex.get(key);
    return id ? (this.records.get(id) ?? null) : null;
  }

  async findByEvidenceIdempotency(key: string): Promise<RefundRecord | null> {
    const id = this.evidenceIndex.get(key);
    return id ? (this.records.get(id) ?? null) : null;
  }

  async indexEvidenceIdempotency(key: string, refundId: string): Promise<void> {
    this.evidenceIndex.set(key, refundId);
  }

  async getFirstEvidence(
    refundId: string,
    providerRefundReference: string,
  ): Promise<string | null> {
    return this.firstDigest.get(`${refundId}:${providerRefundReference}`) ?? null;
  }

  async setFirstEvidence(
    refundId: string,
    providerRefundReference: string,
    digest: string,
  ): Promise<void> {
    const key = `${refundId}:${providerRefundReference}`;
    if (!this.firstDigest.has(key)) this.firstDigest.set(key, digest);
  }

  async get(refundId: string): Promise<RefundRecord | null> {
    return this.records.get(refundId) ?? null;
  }

  async insert(record: RefundRecord): Promise<void> {
    if (this.records.has(record.refundId)) {
      throw new RefundDomainError('REFUND_DUPLICATE', 'Refund already exists');
    }
    this.records.set(record.refundId, record);
    this.requestIndex.set(record.idempotencyKey, record.refundId);
    this.audits.set(record.refundId, [...record.audits]);
  }

  async update(record: RefundRecord): Promise<void> {
    const current = this.records.get(record.refundId);
    if (!current) throw new RefundDomainError('REFUND_NOT_FOUND', 'Refund not found');
    if (current.generation !== record.generation - 1) {
      throw new RefundDomainError('REFUND_STATE_CONFLICT', 'Refund generation conflict');
    }
    this.records.set(record.refundId, record);
  }

  async updateMetadata(record: RefundRecord): Promise<void> {
    const current = this.records.get(record.refundId);
    if (!current) throw new RefundDomainError('REFUND_NOT_FOUND', 'Refund not found');
    if (current.generation !== record.generation) {
      throw new RefundDomainError('REFUND_STATE_CONFLICT', 'Refund metadata generation conflict');
    }
    this.records.set(record.refundId, record);
  }

  async listByTenant(tenantId: string): Promise<RefundRecord[]> {
    return [...this.records.values()].filter((record) => record.tenantId === tenantId);
  }

  async listByBuyer(buyerRef: string): Promise<RefundRecord[]> {
    return [...this.records.values()].filter((record) => record.buyerRef === buyerRef);
  }

  async appendAudit(entry: RefundAuditEntry): Promise<void> {
    const list = this.audits.get(entry.refundId) ?? [];
    list.push(entry);
    this.audits.set(entry.refundId, list);
  }

  /** Test helper: record the digest-aware confirmation idempotency key. */
  indexEvidence(key: string, refundId: string): void {
    this.evidenceIndex.set(key, refundId);
  }
}
