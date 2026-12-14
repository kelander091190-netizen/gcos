import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpsAtomicService } from './ops-atomic.service';
import type { PostgresOpsStore } from './postgres-ops-store';
import type { AtomicDisputeInput, AtomicTicketInput } from './postgres-ops-store';

const DISPUTE: AtomicDisputeInput = {
  actor: { scope: 'BUYER', id: 'guest_01J00000000000000000000001', role: 'BUYER' },
  buyerRef: 'guest_01J00000000000000000000001',
  orderNo: 'GC-20260101-ABC12345',
  reason: '订单商品未交付',
};
const TICKET: AtomicTicketInput = {
  ownerScope: 'BUYER',
  ownerId: DISPUTE.buyerRef,
  tenantId: null,
  subject: 'subject',
  body: 'body',
  actor: DISPUTE.actor,
};

const DISPUTE_ROW = {
  id: 'opsdisp-1',
  order_no: DISPUTE.orderNo,
  tenant_id: null,
  buyer_ref: DISPUTE.buyerRef,
  status: 'OPEN',
  reason: DISPUTE.reason,
  resolution_reason: null,
  resolved_by: null,
  created_at: new Date('2026-12-06T00:00:00.000Z'),
  updated_at: new Date('2026-12-06T00:00:00.000Z'),
};
const TICKET_ROW = {
  id: 'opstkt-1',
  owner_scope: 'BUYER',
  owner_id: DISPUTE.buyerRef,
  tenant_id: null,
  subject: TICKET.subject,
  body: TICKET.body,
  status: 'OPEN',
  assignee_id: null,
  created_at: new Date('2026-12-06T00:00:00.000Z'),
  updated_at: new Date('2026-12-06T00:00:00.000Z'),
};

function mockStore() {
  return {
    createDispute: vi.fn(async () => ({
      value: 'opsdisp-1',
      outbox: {} as never,
      committed: true,
    })),
    createTicket: vi.fn(async () => ({ value: 'opstkt-1', outbox: {} as never, committed: true })),
    readDispute: vi.fn(async () => DISPUTE_ROW as unknown as Record<string, unknown>),
    readTicket: vi.fn(async () => TICKET_ROW as unknown as Record<string, unknown>),
    projectDispute: vi.fn(async () => ({ wouldSucceed: true })),
  } as unknown as PostgresOpsStore;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Phase 7 OpsAtomicService mode routing', () => {
  it('memory mode never touches the PG store', async () => {
    vi.stubEnv('OPS_PERSISTENCE_MODE', 'memory');
    const store = mockStore();
    const svc = new OpsAtomicService(store);
    expect(svc.getMode()).toBe('memory');
    expect(svc.isPostgres()).toBe(false);
    await expect(svc.createDispute(DISPUTE)).rejects.toThrow('OPS_ATOMIC_NOT_POSTGRES_MODE');
    expect(store.createDispute).not.toHaveBeenCalled();
    const projection = await svc.projectDispute(DISPUTE);
    expect(projection.attempted).toBe(false);
    expect(store.projectDispute).not.toHaveBeenCalled();
  });

  it('shadow mode only projects and never commits authority', async () => {
    vi.stubEnv('OPS_PERSISTENCE_MODE', 'shadow');
    const store = mockStore();
    const svc = new OpsAtomicService(store);
    const projection = await svc.projectDispute(DISPUTE);
    expect(projection).toEqual({ attempted: true, wouldSucceed: true, error: null });
    expect(store.projectDispute).toHaveBeenCalledOnce();
    expect(store.createDispute).not.toHaveBeenCalled();
    await expect(svc.createTicket(TICKET)).rejects.toThrow('OPS_ATOMIC_NOT_POSTGRES_MODE');
    expect(svc.getMetrics().shadowProjections).toBe(1);
    expect(svc.getMetrics().committedWrites).toBe(0);
  });

  it('shadow projection records a failure without throwing', async () => {
    vi.stubEnv('OPS_PERSISTENCE_MODE', 'shadow');
    const store = mockStore();
    vi.mocked(store.projectDispute).mockRejectedValueOnce(new Error('PG_UNAVAILABLE'));
    const svc = new OpsAtomicService(store);
    const projection = await svc.projectDispute(DISPUTE);
    expect(projection.wouldSucceed).toBe(false);
    expect(projection.error).toBe('PG_UNAVAILABLE');
    expect(svc.getMetrics().shadowFailures).toBe(1);
    expect(svc.getMetrics().committedWrites).toBe(0);
  });

  it('postgres mode returns a committed readback view and counts writes', async () => {
    vi.stubEnv('OPS_PERSISTENCE_MODE', 'postgres');
    const store = mockStore();
    const svc = new OpsAtomicService(store);
    const dispute = await svc.createDispute(DISPUTE);
    expect(dispute.id).toBe('opsdisp-1');
    expect(dispute.buyerRef).toBe(DISPUTE.buyerRef);
    const ticket = await svc.createTicket(TICKET);
    expect(ticket.id).toBe('opstkt-1');
    expect(svc.getMetrics().committedWrites).toBe(2);
    const projection = await svc.projectDispute(DISPUTE);
    expect(projection.attempted).toBe(false);
  });

  it('fails closed when the DB readback is missing', async () => {
    vi.stubEnv('OPS_PERSISTENCE_MODE', 'postgres');
    const store = mockStore();
    vi.mocked(store.readDispute).mockResolvedValueOnce(null);
    const svc = new OpsAtomicService(store);
    await expect(svc.createDispute(DISPUTE)).rejects.toThrow('OPS_DISPUTE_READBACK_FAILED');
  });

  it('rejects an invalid mode value fail-closed', async () => {
    vi.stubEnv('OPS_PERSISTENCE_MODE', 'bogus');
    expect(() => new OpsAtomicService(mockStore())).toThrow('OPS_PERSISTENCE_MODE_INVALID');
  });
});
