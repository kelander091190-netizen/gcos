import { newUlid } from '@gcos/shared';
import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  PostgresIdentityRepository,
  IDENTITY_PLATFORM_ACTOR_GUC,
  IDENTITY_PLATFORM_REVIEW_GUC,
  mapCaseRow,
} from './postgres-identity.repository';

interface QueryCall {
  readonly sql: string;
  readonly params?: unknown[];
}

class FakePool {
  readonly calls: QueryCall[] = [];
  readonly gucs: Record<string, string> = {};
  rows: unknown[] = [];

  constructor(private readonly responder?: (call: QueryCall) => unknown[]) {}

  async connect() {
    return {
      query: async (sql: string, params?: unknown[]) => {
        const call: QueryCall = { sql, params };
        this.calls.push(call);
        if (sql.includes('set_config') && params) {
          this.gucs[String(params[0])] = String(params[1]);
        }
        const rows = this.responder ? this.responder(call) : this.rows;
        return { rows, rowCount: rows.length };
      },
      release: () => undefined,
    };
  }
}

function asPool(fake: FakePool): Pool {
  return fake as unknown as Pool;
}

function caseRow(tenantId: string, id = newUlid()) {
  return {
    id,
    tenant_id: tenantId,
    type: 'KYB',
    subject_type: 'ENTITY',
    subject_id: newUlid(),
    state: 'PENDING',
    policy_version: 1,
    evidence_ids: [],
    created_at: new Date('2026-01-01T00:00:00.000Z'),
    updated_at: new Date('2026-01-01T00:00:00.000Z'),
  };
}

function historyRow(tenantId: string, caseId: string) {
  return {
    id: newUlid(),
    tenant_id: tenantId,
    case_id: caseId,
    action: 'MERCHANT_SUBMITTED',
    from_state: 'NOT_SUBMITTED',
    to_state: 'PENDING',
    actor_ref: newUlid(),
    reason_code: null,
    created_at: new Date('2026-01-01T00:00:00.000Z'),
  };
}

describe('PostgresIdentityRepository adapter', () => {
  it('binds tenant GUC and keeps an explicit tenant predicate on every read', async () => {
    const tenantId = newUlid();
    const entityId = newUlid();
    const fake = new FakePool(() => [
      {
        id: entityId,
        tenant_id: tenantId,
        subject_type: 'INDIVIDUAL_CREATOR',
        legal_name: '创作者主体',
        registration_number: null,
        country_code: 'CN',
        registered_address: '地址',
        contact_email: null,
        created_at: new Date('2026-01-01T00:00:00.000Z'),
        updated_at: new Date('2026-01-01T00:00:00.000Z'),
      },
    ]);
    const repository = new PostgresIdentityRepository(asPool(fake));
    const found = await repository.getMerchantEntity(tenantId, entityId);

    expect(found?.subjectType).toBe('INDIVIDUAL_CREATOR');
    expect(found?.tenantId).toBe(tenantId);
    expect(fake.gucs['app.tenant_id']).toBe(tenantId);
    expect(fake.gucs[IDENTITY_PLATFORM_REVIEW_GUC]).toBeUndefined();
    const select = fake.calls.find((call) => call.sql.includes('FROM public.identity_entity'));
    expect(select?.sql).toContain('tenant_id = $2');
    expect(select?.params).toEqual([entityId, tenantId]);
    expect(fake.calls.some((call) => call.sql === 'BEGIN')).toBe(true);
    expect(fake.calls.some((call) => call.sql === 'COMMIT')).toBe(true);
  });

  it('uses an authenticated tenant transaction when an actor ref is present', async () => {
    const tenantId = newUlid();
    const actor = newUlid();
    const caseId = newUlid();
    const fake = new FakePool(() => [historyRow(tenantId, caseId)]);
    const repository = new PostgresIdentityRepository(asPool(fake));
    await repository.appendHistory({
      id: newUlid(),
      tenantId,
      caseId,
      action: 'MERCHANT_SUPPLEMENTED',
      fromState: 'NEEDS_INFO',
      toState: 'PENDING',
      actorRef: actor,
      reasonCode: '补充材料',
      createdAt: new Date().toISOString(),
    });
    expect(fake.gucs['app.tenant_id']).toBe(tenantId);
    expect(fake.gucs['app.user_id']).toBe(actor);
  });

  it('keeps history insert-only and rejects duplicate ids without an update path', async () => {
    const tenantId = newUlid();
    const caseId = newUlid();
    const fake = new FakePool(() => [historyRow(tenantId, caseId)]);
    const repository = new PostgresIdentityRepository(asPool(fake));
    await repository.appendHistory({
      id: newUlid(),
      tenantId,
      caseId,
      action: 'MERCHANT_SUBMITTED',
      fromState: null,
      toState: 'PENDING',
      actorRef: newUlid(),
      reasonCode: null,
      createdAt: new Date().toISOString(),
    });
    const writes = fake.calls.filter((call) => /INSERT|UPDATE|DELETE/i.test(call.sql));
    expect(writes).toHaveLength(1);
    expect(writes[0].sql).toContain('INSERT INTO public.identity_review_history');
    expect(writes[0].sql).toContain('ON CONFLICT (id) DO NOTHING');
    expect(writes[0].sql).not.toMatch(/UPDATE|DELETE/);

    const conflicting = new FakePool(() => []);
    const conflictingRepo = new PostgresIdentityRepository(asPool(conflicting));
    await expect(
      conflictingRepo.appendHistory({
        id: newUlid(),
        tenantId,
        caseId,
        action: 'MERCHANT_SUBMITTED',
        fromState: null,
        toState: 'PENDING',
        actorRef: newUlid(),
        reasonCode: null,
        createdAt: new Date().toISOString(),
      }),
    ).rejects.toMatchObject({ code: 'IDENTITY_STATE_CONFLICT' });
  });

  it('refuses cross-tenant reads without an explicit platform actor', async () => {
    const repository = new PostgresIdentityRepository(asPool(new FakePool()));
    await expect(repository.listAllVerificationCases()).rejects.toMatchObject({
      code: 'IDENTITY_FORBIDDEN',
    });
    await expect(repository.getVerificationCaseById(newUlid())).rejects.toMatchObject({
      code: 'IDENTITY_FORBIDDEN',
    });
  });

  it('sets both platform GUCs only in the explicit platform review transaction', async () => {
    const tenantId = newUlid();
    const actor = { userId: newUlid(), role: 'PLATFORM_ADMIN' };
    const fake = new FakePool(() => [caseRow(tenantId)]);
    const repository = new PostgresIdentityRepository(asPool(fake));

    const cases = await repository.listAllVerificationCases('KYB', actor);
    const byId = await repository.getVerificationCaseById(cases[0].id, actor);

    expect(mapCaseRow(caseRow(tenantId)).type).toBe('KYB');
    expect(byId?.tenantId).toBe(tenantId);
    expect(fake.gucs[IDENTITY_PLATFORM_REVIEW_GUC]).toBe('1');
    expect(fake.gucs[IDENTITY_PLATFORM_ACTOR_GUC]).toBe(actor.userId);
    expect(fake.gucs['app.tenant_id']).toBeUndefined();
    const crossTenantSelect = fake.calls.find(
      (call) =>
        call.sql.includes('SELECT') &&
        call.sql.includes('public.identity_case') &&
        !call.params?.includes(tenantId),
    );
    expect(crossTenantSelect).toBeDefined();
    expect(crossTenantSelect?.sql).not.toContain('tenant_id = $');
  });
});
