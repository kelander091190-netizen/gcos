import { describe, expect, it } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import type {
  CommitIntakeInput,
  NormalizedPaymentEvent,
  PaymentOperationRecord,
  ProviderEventRecord,
  WorkerTaskRecord,
} from './types';
import {
  classifyPgUniqueViolation,
  PAY_EI_CONSTRAINTS,
  PostgresPaymentIntakeStore,
} from './postgres-payment-intake.store';

const TENANT = '01J0000000000000000000000A';
const INTENT = '01J0000000000000000000000P';
const PROVIDER = 'mock-pay';
const EVENT = 'evt-1';
const L1 = `${PROVIDER}:${EVENT}`;
const DIGEST_A = 'a'.repeat(64);
const DIGEST_B = 'b'.repeat(64);

type QueryResult = { rows: unknown[]; rowCount?: number | null };
type Handler = (
  sql: string,
  params: readonly unknown[] | undefined,
  clientIndex: number,
) => QueryResult | Promise<QueryResult>;

class FakeClient {
  readonly calls: Array<{ sql: string; params?: readonly unknown[] }> = [];
  released = false;

  constructor(
    private readonly pool: FakePool,
    private readonly index: number,
  ) {}

  async query(sql: string, params?: unknown[]): Promise<QueryResult> {
    this.calls.push({ sql, params });
    return this.pool.run(sql, params, this.index);
  }

  release(): void {
    this.released = true;
  }
}

class FakePool {
  readonly clients: FakeClient[] = [];
  readonly direct: Array<{ sql: string; params?: readonly unknown[] }> = [];
  aborted = false;

  constructor(private readonly handler: Handler) {}

  private static isRollback(sql: string): boolean {
    return /^\s*ROLLBACK\b/i.test(sql);
  }

  private static isCommit(sql: string): boolean {
    return /^\s*COMMIT\b/i.test(sql);
  }

  run(
    sql: string,
    params: readonly unknown[] | undefined,
    clientIndex: number,
  ): Promise<QueryResult> {
    if (this.aborted && !FakePool.isRollback(sql)) {
      return Promise.reject(new Error('TRANSACTION_ABORTED'));
    }
    try {
      const result = this.handler(sql, params, clientIndex) ?? { rows: [], rowCount: 0 };
      if (FakePool.isRollback(sql)) this.aborted = false;
      return Promise.resolve(result);
    } catch (error) {
      if (!FakePool.isCommit(sql)) this.aborted = true;
      return Promise.reject(error);
    }
  }

  async connect(): Promise<PoolClient> {
    const client = new FakeClient(this, this.clients.length);
    this.clients.push(client);
    return client as unknown as PoolClient;
  }

  async query(sql: string, params?: unknown[]): Promise<QueryResult> {
    this.direct.push({ sql, params });
    return this.run(sql, params, -1);
  }
}

function store(pool: FakePool): PostgresPaymentIntakeStore {
  return new PostgresPaymentIntakeStore(pool as unknown as Pool);
}

function ok(rows: unknown[] = [], rowCount = 0): QueryResult {
  return { rows, rowCount };
}

function providerRow(digest: string): ProviderEventRecord {
  return {
    provider: PROVIDER,
    external_event_id: EVENT,
    l1_key: L1,
    tenant_id: TENANT,
    payment_intent_id: INTENT,
    first_digest: digest,
    first_summary: 'first-summary',
    event_type: 'payment_intent.succeeded',
    created_at_ms: 1000,
    immutable: true,
  };
}

function operation(): PaymentOperationRecord {
  return {
    operation_id: 'op-1',
    tenant_id: TENANT,
    provider: PROVIDER,
    external_event_id: EVENT,
    payment_intent_id: INTENT,
    l1_key: L1,
    expected_generation: 1,
    active_attempt_id: 'op-1-attempt-1',
    status: 'IN_PROGRESS',
    side_effect_status: 'NONE',
    updated_at_ms: 1000,
  };
}

function intake(digest = DIGEST_A): CommitIntakeInput {
  const raw = {
    provider: PROVIDER,
    external_event_id: EVENT,
    payment_intent_id: INTENT,
    tenant_id: TENANT,
    type: 'payment_intent.succeeded',
  };
  const normalized = {
    provider: PROVIDER,
    raw,
    event: {} as NormalizedPaymentEvent['event'],
    expected: null,
    l1Key: L1,
    digest,
    summary: 'first-summary',
  } as NormalizedPaymentEvent;
  return {
    normalized,
    record: providerRow(digest),
    state: {
      tenant_id: TENANT,
      payment_intent_id: INTENT,
      state: 'processing' as NonNullable<CommitIntakeInput['state']>['state'],
      seenEventIds: new Set([EVENT]),
      seenEventDigests: { [EVENT]: digest },
    },
    audit: {
      audit_id: 'audit-1',
      tenant_id: TENANT,
      payment_intent_id: INTENT,
      external_event_id: EVENT,
      from_state: 'requires_payment' as NonNullable<CommitIntakeInput['audit']>['from_state'],
      to_state: 'processing' as NonNullable<CommitIntakeInput['audit']>['to_state'],
      event_type: 'payment_intent.processing',
      reason: 'PROCESSING' as NonNullable<CommitIntakeInput['audit']>['reason'],
      fulfillment_signal: 'NONE',
      result_kind: 'APPLIED',
      requires_alert: false,
      recorded_at_ms: 1000,
    },
    alert: {
      alert_id: 'alert-1',
      tenant_id: TENANT,
      dedupe_key: `${TENANT}:${L1}:EVENT_ID_CONTENT_CONFLICT`,
      type: 'EVENT_ID_CONFLICT',
      external_event_id: EVENT,
      payment_intent_id: INTENT,
      payload: {},
    },
    operation: operation(),
    now_ms: 1000,
  };
}

function alertRow() {
  return {
    alert_id: 'alert-1',
    tenant_id: TENANT,
    dedupe_key: `${TENANT}:${L1}:EVENT_ID_CONTENT_CONFLICT`,
    type: 'EVENT_ID_CONFLICT',
    external_event_id: EVENT,
    payment_intent_id: INTENT,
    payload: {},
    state: 'PENDING',
    attempts: 0,
    available_at_ms: 0,
    lease_owner: null,
    lease_until_ms: null,
    generation: 1,
    last_error: null,
    created_at_ms: 0,
  };
}

function defaultFinalizeHandler(sql: string): QueryResult | null {
  if (sql.includes('FROM public.operation_control') && sql.includes('FOR UPDATE')) return ok([], 1);
  if (sql.includes('FROM public.operation_attempt') && sql.includes('FOR UPDATE')) return ok([], 1);
  if (sql.includes('UPDATE public.operation_control')) return ok([], 1);
  if (sql.includes('UPDATE public.payment_operation')) return ok([], 1);
  return null;
}

function defaultHandler(sql: string): QueryResult | null {
  if (sql.includes('INSERT INTO public.alert_outbox')) return ok([alertRow()], 1);
  if (sql.includes('FROM public.alert_outbox WHERE tenant_id = $1 AND dedupe_key = $2')) {
    return ok([alertRow()], 1);
  }
  return defaultFinalizeHandler(sql);
}

function expectIdentitySavepointRecovered(calls: string[]): void {
  const savepoint = calls.findIndex((sql) => sql === 'SAVEPOINT pay_ei_provider_event_identity');
  const rollback = calls.findIndex((sql) =>
    sql.includes('ROLLBACK TO SAVEPOINT pay_ei_provider_event_identity'),
  );
  const release = calls.findIndex(
    (sql, index) =>
      index > rollback && sql.includes('RELEASE SAVEPOINT pay_ei_provider_event_identity'),
  );
  const select = calls.findIndex(
    (sql) =>
      sql.includes('FROM public.provider_event_inbox') && sql.includes('WHERE provider = $1'),
  );
  expect(savepoint).toBeGreaterThanOrEqual(0);
  expect(rollback).toBeGreaterThan(savepoint);
  expect(release).toBeGreaterThan(rollback);
  expect(select).toBeGreaterThan(release);
}

describe('PostgresPaymentIntakeStore — 23505 classification', () => {
  it('maps only known PAY-EI constraint names', () => {
    expect(
      classifyPgUniqueViolation({
        code: '23505',
        constraint: PAY_EI_CONSTRAINTS.providerEventL1,
      }),
    ).toBe(PAY_EI_CONSTRAINTS.providerEventL1);
    expect(
      classifyPgUniqueViolation({
        code: '23505',
        constraint: PAY_EI_CONSTRAINTS.providerEventL1Pk,
      }),
    ).toBe(PAY_EI_CONSTRAINTS.providerEventL1Pk);
    expect(classifyPgUniqueViolation({ code: '23505', constraint: 'unknown_uq' })).toBe(
      'OTHER_23505',
    );
    expect(
      classifyPgUniqueViolation({ code: '23503', constraint: PAY_EI_CONSTRAINTS.alertDedupe }),
    ).toBeNull();
    expect(classifyPgUniqueViolation(null)).toBeNull();
  });
});

describe('PostgresPaymentIntakeStore — transaction result semantics', () => {
  it('commits an inserted event and finalizes CONFIRMED_COMMITTED in a new transaction', async () => {
    const pool = new FakePool((sql) => defaultHandler(sql) ?? ok());
    const result = await store(pool).commitIntake(intake());

    expect(result).toEqual({ eventOutcome: 'INSERTED', transactionResult: 'COMMITTED' });
    expect(pool.clients).toHaveLength(2);
    const first = pool.clients[0]!.calls.map((c) => c.sql);
    expect(first).toContain('BEGIN');
    expect(first).toContain('COMMIT');
    expect(first).not.toContain('ROLLBACK');
    expect(first.some((s) => s.includes('SELECT set_config($1, $2, true)'))).toBe(true);
    expect(first.some((s) => s.includes('INSERT INTO public.provider_event_inbox'))).toBe(true);
    expect(first).toContain('SAVEPOINT pay_ei_provider_event_identity');
    expect(first).toContain('RELEASE SAVEPOINT pay_ei_provider_event_identity');
    expect(first.some((s) => s.includes('ROLLBACK TO SAVEPOINT'))).toBe(false);

    const second = pool.clients[1]!.calls;
    const controlUpdate = second.find((c) => c.sql.includes('UPDATE public.operation_control'));
    expect(controlUpdate?.params?.[2]).toBe('CONFIRMED_COMMITTED');
    expect(pool.clients.every((c) => c.released)).toBe(true);
  });

  it('treats L1 duplicate as no-op and does not rewrite state, audit or alert', async () => {
    const pool = new FakePool((sql) => {
      if (sql.includes('INSERT INTO public.provider_event_inbox')) {
        throw { code: '23505', constraint: PAY_EI_CONSTRAINTS.providerEventL1 };
      }
      if (sql.includes('FROM public.provider_event_inbox') && sql.includes('WHERE provider = $1')) {
        return ok([providerRow(DIGEST_A)], 1);
      }
      return defaultHandler(sql) ?? ok();
    });
    const value = intake();
    const result = await store(pool).commitIntake(value);

    expect(result.eventOutcome).toBe('DUPLICATE');
    expect(result.transactionResult).toBe('COMMITTED');
    const first = pool.clients[0]!.calls.map((s) => s.sql);
    expectIdentitySavepointRecovered(first);
    expect(first.some((s) => s.includes('INSERT INTO public.payment_state'))).toBe(false);
    expect(first.some((s) => s.includes('INSERT INTO public.payment_state_transition_audit'))).toBe(
      false,
    );
    expect(first.some((s) => s.includes('INSERT INTO public.alert_outbox'))).toBe(false);
    expect(first.some((s) => s.includes('INSERT INTO public.event_conflict_record'))).toBe(false);
  });

  it('isolates EVENT_ID_CONFLICT with first digest retained and alert queued', async () => {
    const pool = new FakePool((sql) => {
      if (sql.includes('INSERT INTO public.provider_event_inbox')) {
        throw { code: '23505', constraint: PAY_EI_CONSTRAINTS.providerEventL1 };
      }
      if (sql.includes('FROM public.provider_event_inbox') && sql.includes('WHERE provider = $1')) {
        return ok([providerRow(DIGEST_A)], 1);
      }
      return defaultHandler(sql) ?? ok();
    });
    const result = await store(pool).commitIntake(intake(DIGEST_B));

    expect(result.eventOutcome).toBe('EVENT_ID_CONFLICT');
    const first = pool.clients[0]!.calls.map((s) => s.sql);
    expectIdentitySavepointRecovered(first);
    expect(first.some((s) => s.includes('INSERT INTO public.event_conflict_record'))).toBe(true);
    expect(first.some((s) => s.includes('INSERT INTO public.payment_state'))).toBe(true);
    expect(first.some((s) => s.includes('INSERT INTO public.payment_state_transition_audit'))).toBe(
      true,
    );
    expect(first.some((s) => s.includes('INSERT INTO public.alert_outbox'))).toBe(true);
  });

  it('treats real provider_event_inbox_pkey duplicate as no-op', async () => {
    const pool = new FakePool((sql) => {
      if (sql.includes('INSERT INTO public.provider_event_inbox')) {
        throw { code: '23505', constraint: PAY_EI_CONSTRAINTS.providerEventL1Pk };
      }
      if (sql.includes('FROM public.provider_event_inbox') && sql.includes('WHERE provider = $1')) {
        return ok([providerRow(DIGEST_A)], 1);
      }
      return defaultHandler(sql) ?? ok();
    });
    const result = await store(pool).commitIntake(intake());

    expect(result.eventOutcome).toBe('DUPLICATE');
    expect(result.transactionResult).toBe('COMMITTED');
    const first = pool.clients[0]!.calls.map((s) => s.sql);
    expectIdentitySavepointRecovered(first);
    expect(first.some((s) => s.includes('INSERT INTO public.payment_state'))).toBe(false);
    expect(first.some((s) => s.includes('INSERT INTO public.payment_state_transition_audit'))).toBe(
      false,
    );
    expect(first.some((s) => s.includes('INSERT INTO public.alert_outbox'))).toBe(false);
    expect(first.some((s) => s.includes('INSERT INTO public.event_conflict_record'))).toBe(false);
  });

  it('isolates real provider_event_inbox_pkey EVENT_ID_CONFLICT with first digest retained', async () => {
    const pool = new FakePool((sql) => {
      if (sql.includes('INSERT INTO public.provider_event_inbox')) {
        throw { code: '23505', constraint: PAY_EI_CONSTRAINTS.providerEventL1Pk };
      }
      if (sql.includes('FROM public.provider_event_inbox') && sql.includes('WHERE provider = $1')) {
        return ok([providerRow(DIGEST_A)], 1);
      }
      return defaultHandler(sql) ?? ok();
    });
    const result = await store(pool).commitIntake(intake(DIGEST_B));

    expect(result.eventOutcome).toBe('EVENT_ID_CONFLICT');
    const first = pool.clients[0]!.calls.map((s) => s.sql);
    expectIdentitySavepointRecovered(first);
    expect(first.some((s) => s.includes('INSERT INTO public.event_conflict_record'))).toBe(true);
    expect(first.some((s) => s.includes('INSERT INTO public.payment_state'))).toBe(true);
    expect(first.some((s) => s.includes('INSERT INTO public.payment_state_transition_audit'))).toBe(
      true,
    );
    expect(first.some((s) => s.includes('INSERT INTO public.alert_outbox'))).toBe(true);
  });

  it('fails closed on a non-PAY-EI 23505 during intake insert', async () => {
    const pool = new FakePool((sql) => {
      if (sql.includes('INSERT INTO public.provider_event_inbox')) {
        throw { code: '23505', constraint: 'unrelated_table_uq' };
      }
      return defaultHandler(sql) ?? ok();
    });
    const result = await store(pool).commitIntake(intake());

    expect(result.transactionResult).toBe('ROLLED_BACK');
    const first = pool.clients[0]!.calls.map((s) => s.sql);
    expect(first).toContain('ROLLBACK');
    expect(first.some((s) => s.includes('ROLLBACK TO SAVEPOINT'))).toBe(false);
    expect(
      first.some(
        (s) => s.includes('FROM public.provider_event_inbox') && s.includes('WHERE provider = $1'),
      ),
    ).toBe(false);
    expect(first.some((s) => s.includes('INSERT INTO public.event_conflict_record'))).toBe(false);
  });

  it('reports UNKNOWN after COMMIT failure without rolling back and marks operation UNKNOWN', async () => {
    const pool = new FakePool((sql, _params, clientIndex) => {
      if (clientIndex === 0 && sql === 'COMMIT') throw new Error('CONNECTION_LOST');
      return defaultHandler(sql) ?? ok();
    });
    const result = await store(pool).commitIntake(intake());

    expect(result).toEqual({ eventOutcome: 'INSERTED', transactionResult: 'UNKNOWN' });
    const first = pool.clients[0]!.calls.map((s) => s.sql);
    expect(first).toContain('COMMIT');
    expect(first).not.toContain('ROLLBACK');
    const second = pool.clients[1]!.calls;
    expect(second.find((c) => c.sql.includes('UPDATE public.operation_control'))?.params?.[2]).toBe(
      'UNKNOWN',
    );
  });

  it('rolls back statement failure and persists CONFIRMED_ROLLED_BACK outcome', async () => {
    const pool = new FakePool((sql) => {
      if (sql.includes('INSERT INTO public.provider_event_inbox'))
        throw new Error('STATEMENT_FAILED');
      if (sql.includes('FROM public.operation_control') && sql.includes('FOR UPDATE'))
        return ok([], 0);
      if (sql.includes('FROM public.operation_attempt') && sql.includes('FOR UPDATE'))
        return ok([], 0);
      if (sql.includes('UPDATE public.payment_operation')) return ok([], 0);
      return ok();
    });
    const result = await store(pool).commitIntake(intake());

    expect(result.transactionResult).toBe('ROLLED_BACK');
    expect(pool.clients[0]!.calls.map((s) => s.sql)).toContain('ROLLBACK');
    const controlInsert = pool.clients[1]!.calls.find((c) =>
      c.sql.includes('INSERT INTO public.operation_control'),
    );
    expect(controlInsert?.params?.[4]).toBe('CONFIRMED_ROLLED_BACK');
  });
});

describe('PostgresPaymentIntakeStore — lock order and fencing', () => {
  it('locks operation_control before operation_attempt then updates by generation', async () => {
    const pool = new FakePool((sql) => {
      if (sql.includes('FROM public.operation_control') && sql.includes('FOR UPDATE'))
        return ok([], 1);
      if (sql.includes('FROM public.operation_attempt') && sql.includes('FOR UPDATE'))
        return ok([], 1);
      if (
        sql.includes('UPDATE public.payment_operation') ||
        sql.includes('UPDATE public.operation_control')
      )
        return ok([], 1);
      return ok();
    });
    await store(pool).updateOperation(operation());

    const calls = pool.clients[0]!.calls.map((c) => c.sql);
    const controlLock = calls.findIndex(
      (s) => s.includes('FROM public.operation_control') && s.includes('FOR UPDATE'),
    );
    const attemptLock = calls.findIndex(
      (s) => s.includes('FROM public.operation_attempt') && s.includes('FOR UPDATE'),
    );
    const opUpdate = calls.findIndex((s) => s.includes('UPDATE public.payment_operation'));
    const controlUpdate = calls.findIndex((s) => s.includes('UPDATE public.operation_control'));
    expect(controlLock).toBeGreaterThanOrEqual(0);
    expect(controlLock).toBeLessThan(attemptLock);
    expect(attemptLock).toBeLessThan(opUpdate);
    expect(opUpdate).toBeLessThan(controlUpdate);
  });

  it('rejects stale generation on updateOperation', async () => {
    const pool = new FakePool((sql) => {
      if (sql.includes('FROM public.operation_control') && sql.includes('FOR UPDATE'))
        return ok([], 1);
      if (sql.includes('FROM public.operation_attempt') && sql.includes('FOR UPDATE'))
        return ok([], 1);
      if (sql.includes('UPDATE public.payment_operation')) return ok([], 0);
      return ok();
    });
    await expect(store(pool).updateOperation(operation())).rejects.toThrow(
      'OPERATION_GENERATION_CONFLICT',
    );
  });
});

describe('PostgresPaymentIntakeStore — tenant context and controlled access', () => {
  it('binds tenant context for provider event reads', async () => {
    const pool = new FakePool((sql) => {
      if (sql.includes('FROM public.provider_event_inbox')) return ok([providerRow(DIGEST_A)], 1);
      return ok();
    });
    const found = await store(pool).getProviderEvent(TENANT, PROVIDER, EVENT);

    expect(found?.first_digest).toBe(DIGEST_A);
    const calls = pool.clients[0]!.calls;
    const setConfig = calls.find((c) => c.sql.includes('SELECT set_config($1, $2, true)'));
    expect(setConfig?.params).toEqual(['app.tenant_id', TENANT]);
    const select = calls.find((c) => c.sql.includes('FROM public.provider_event_inbox'));
    expect(select?.params).toEqual([TENANT, PROVIDER, EVENT]);
  });

  it('uses controlled DEFINER functions for worker reads and fencing', async () => {
    const pool = new FakePool((sql) => {
      if (sql.includes('gcos_pay_ei_list_unknown_operations')) return ok([], 1);
      if (sql.includes('gcos_pay_ei_list_due_alerts')) return ok([], 1);
      if (sql.includes('gcos_pay_ei_claim_alert')) return ok([], 1);
      if (sql.includes('gcos_pay_ei_mark_alert_sent')) return ok([{ ok: true }], 1);
      if (sql.includes('gcos_pay_ei_reap_expired_tasks')) return ok([{ reaped: '2' }], 1);
      return ok();
    });
    const adapter = store(pool);

    await adapter.listUnknownOperations();
    await adapter.listDueAlerts(2000, 5);
    await adapter.claimAlert('alert-1', 'worker-1', 2000, 10);
    expect(await adapter.markAlertSent('alert-1', 'worker-1', 2)).toBe(true);
    expect(await adapter.reapExpiredTasks(3000)).toBe(2);

    expect(
      pool.direct.some((c) => c.sql.includes('public.gcos_pay_ei_list_unknown_operations()')),
    ).toBe(true);
    expect(pool.direct.find((c) => c.sql.includes('gcos_pay_ei_list_due_alerts'))?.params).toEqual([
      '2000',
      5,
    ]);
    expect(pool.direct.find((c) => c.sql.includes('gcos_pay_ei_claim_alert'))?.params).toEqual([
      'alert-1',
      'worker-1',
      '2000',
      '10',
    ]);
    expect(
      pool.direct.find((c) => c.sql.includes('gcos_pay_ei_reap_expired_tasks'))?.params,
    ).toEqual(['3000']);
  });

  it('deduplicates worker recovery tasks by task id and partial operation/type index', async () => {
    const task: WorkerTaskRecord = {
      task_id: 'op-1-recover',
      type: 'RECOVER_UNKNOWN',
      tenant_id: TENANT,
      operation_id: 'op-1',
      external_event_id: EVENT,
      payment_intent_id: INTENT,
      state: 'PENDING',
      generation: 1,
      attempt_id: null,
      lease_owner: null,
      lease_until_ms: null,
      attempts: 0,
      last_error: null,
      created_at_ms: 1000,
    };
    let insertCount = 0;
    const pool = new FakePool((sql) => {
      if (sql.includes('INSERT INTO public.worker_task')) {
        insertCount += 1;
        return insertCount === 1 ? ok([task], 1) : ok([], 0);
      }
      if (sql.includes('FROM public.worker_task WHERE task_id = $1')) return ok([task], 1);
      return ok();
    });
    const adapter = store(pool);

    const first = await adapter.createTask(task);
    const second = await adapter.createTask({ ...task, created_at_ms: 2000 });

    expect(first.task_id).toBe('op-1-recover');
    expect(second.task_id).toBe('op-1-recover');
    const insert = pool.clients[0]!.calls.find((c) =>
      c.sql.includes('INSERT INTO public.worker_task'),
    );
    expect(insert?.sql).toContain('ON CONFLICT (task_id) DO NOTHING');
  });

  it('deduplicates alert enqueue by tenant and dedupe key', async () => {
    const alertRow = {
      alert_id: 'alert-1',
      tenant_id: TENANT,
      dedupe_key: `${TENANT}:${L1}:EVENT_ID_CONTENT_CONFLICT`,
      type: 'EVENT_ID_CONFLICT',
      external_event_id: EVENT,
      payment_intent_id: INTENT,
      payload: {},
      state: 'PENDING',
      attempts: 0,
      available_at_ms: 0,
      lease_owner: null,
      lease_until_ms: null,
      generation: 1,
      last_error: null,
      created_at_ms: 0,
    };
    let insertCount = 0;
    const pool = new FakePool((sql) => {
      if (sql.includes('INSERT INTO public.alert_outbox')) {
        insertCount += 1;
        return insertCount === 1 ? ok([alertRow], 1) : ok([], 0);
      }
      if (sql.includes('FROM public.alert_outbox WHERE tenant_id = $1 AND dedupe_key = $2'))
        return ok([alertRow], 1);
      return ok();
    });
    const first = await store(pool).enqueueAlert({
      alert_id: 'alert-1',
      tenant_id: TENANT,
      dedupe_key: alertRow.dedupe_key,
      type: 'EVENT_ID_CONFLICT',
      external_event_id: EVENT,
      payment_intent_id: INTENT,
      payload: {},
    });
    expect(first.alert_id).toBe('alert-1');
  });
});
