import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { newUlid } from '@gcos/shared';
import {
  OPS_TASK_DEFAULT_LIMIT,
  OPS_TASK_MAX_LIMIT,
  OPS_TASK_MAX_OFFSET,
  OpsTaskService,
} from './ops-task.service';
import { OpsDomainError } from './ops.errors';

/** Unit proof that the task centre reads/writes ops_task via SQL, not fixtures. */
const ACTOR_ID = newUlid();
const TASK_ID = newUlid();
const ASSIGNEE = newUlid();
const actor = { scope: 'PLATFORM' as const, id: ACTOR_ID, role: 'PLATFORM_ADMIN' };

function row(state = 'OPEN') {
  return {
    id: TASK_ID,
    scope: 'PLATFORM',
    task_type: 'dispute.followup',
    title: 'Check dispute evidence',
    state,
    priority: 'HIGH',
    created_by_ref: ACTOR_ID,
    assignee_ref: null,
    payload: { source: 'dispute', disputeId: newUlid(), refundId: null },
    due_at: new Date(Date.now() - 60_000).toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

interface HarnessOptions {
  failAudit?: boolean;
  failCommit?: boolean;
  updateRowCount?: number;
}

function harness(rows: Record<string, unknown>[] = [row()], opts: HarnessOptions = {}) {
  const sql: string[] = [];
  const params: unknown[][] = [];
  const auditInserts: unknown[][] = [];
  let committed = false;
  let rolledBack = false;
  let auditRowPersisted = false;
  const client = {
    async query(text: string, values?: unknown[]) {
      sql.push(String(text).replace(/\s+/g, ' ').trim());
      params.push(values ?? []);
      const q = sql[sql.length - 1];
      if (q === 'BEGIN' || q.includes('set_config')) return { rows: [], rowCount: 0 };
      if (q === 'COMMIT') {
        if (opts.failCommit) throw new Error('SIMULATED_COMMIT_FAILURE');
        committed = true;
        return { rows: [], rowCount: 0 };
      }
      if (q === 'ROLLBACK') {
        rolledBack = true;
        auditRowPersisted = false;
        return { rows: [], rowCount: 0 };
      }
      if (q.includes('FOR UPDATE') || q.startsWith('SELECT * FROM public.ops_task')) {
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('UPDATE public.ops_task')) {
        if (opts.updateRowCount !== undefined) return { rows: [], rowCount: opts.updateRowCount };
        rows = [{ ...rows[0], state: values?.[2], assignee_ref: values?.[3] ?? null }];
        return { rows: [], rowCount: 1 };
      }
      if (q.startsWith('INSERT INTO public.ops_task_event')) return { rows: [], rowCount: 1 };
      if (q.startsWith('INSERT INTO public.ops_audit_entry')) {
        if (opts.failAudit) throw new Error('SIMULATED_AUDIT_FAILURE');
        auditInserts.push(values ?? []);
        auditRowPersisted = true;
        return { rows: [], rowCount: 1 };
      }
      throw new Error(`UNEXPECTED_SQL: ${q}`);
    },
    release: vi.fn(),
  };
  const pool = { connect: async () => client };
  return {
    service: new OpsTaskService(pool as never),
    sql,
    params,
    client,
    auditInserts,
    isCommitted: () => committed,
    isRolledBack: () => rolledBack,
    auditRowPersisted: () => auditRowPersisted,
  };
}

describe('OpsTaskService — real SQL-backed platform task centre', () => {
  it('lists PLATFORM rows with default strict pagination and derived SLA overdue flag', async () => {
    const h = harness();
    const tasks = await h.service.list(actor, { state: undefined, priority: 'HIGH' });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      scope: 'PLATFORM',
      state: 'OPEN',
      priority: 'HIGH',
      slaOverdue: true,
    });
    expect(tasks[0].source).toBe('dispute');
    expect(h.sql.some((s) => s.includes("scope='PLATFORM'"))).toBe(true);
    expect(h.sql.some((s) => s.includes('set_config'))).toBe(true);
    const listCall = h.params.find((p) => p.length === 5);
    expect(listCall?.slice(3)).toEqual([OPS_TASK_DEFAULT_LIMIT, 0]);
    expect(h.client.release).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['limit=0', { limit: 0 }],
    ['limit=201', { limit: OPS_TASK_MAX_LIMIT + 1 }],
    ['limit=1.5', { limit: 1.5 }],
    ['limit=NaN', { limit: Number.NaN }],
    ['limit=Infinity', { limit: Number.POSITIVE_INFINITY }],
    ['offset=-1', { offset: -1 }],
    ['offset>max', { offset: OPS_TASK_MAX_OFFSET + 1 }],
    ['offset=0.5', { offset: 0.5 }],
    ['state invalid', { state: 'UNKNOWN' }],
    ['priority invalid', { priority: 'SUPER' }],
    ['assigneeRef invalid', { assigneeRef: 'not-a-ulid' }],
  ])('rejects invalid list query (%s) without touching SQL', async (_label, query) => {
    const h = harness();
    await expect(h.service.list(actor, query as never)).rejects.toMatchObject({
      code: 'OPS_INVALID_INPUT',
    });
    expect(h.sql).toHaveLength(0);
  });

  it('accepts boundary pagination values limit=1/200 and offset=0/max', async () => {
    for (const q of [
      { limit: 1, offset: 0 },
      { limit: OPS_TASK_MAX_LIMIT, offset: OPS_TASK_MAX_OFFSET },
    ]) {
      const h = harness();
      await expect(h.service.list(actor, q)).resolves.toHaveLength(1);
      const listCall = h.params.find((p) => p.length === 5);
      expect(listCall?.slice(3)).toEqual([q.limit, q.offset]);
    }
  });

  it('assign writes state update, event and audit row in ONE transaction before COMMIT', async () => {
    const h = harness();
    const updated = await h.service.transition(actor, TASK_ID, 'ASSIGNED', ASSIGNEE, {
      actor,
      action: 'OPS_TASK_ASSIGN',
      taskId: TASK_ID,
      requestId: 'req-1',
    });
    expect(updated.state).toBe('ASSIGNED');
    expect(updated.assigneeRef).toBe(ASSIGNEE);
    const iUpdate = h.sql.findIndex((s) => s.startsWith('UPDATE public.ops_task'));
    const iEvent = h.sql.findIndex((s) => s.startsWith('INSERT INTO public.ops_task_event'));
    const iAudit = h.sql.findIndex((s) => s.startsWith('INSERT INTO public.ops_audit_entry'));
    const iCommit = h.sql.indexOf('COMMIT');
    expect(iUpdate).toBeGreaterThan(-1);
    expect(iEvent).toBeGreaterThan(iUpdate);
    expect(iAudit).toBeGreaterThan(iEvent);
    expect(iCommit).toBeGreaterThan(iAudit);
    expect(h.auditInserts).toHaveLength(1);
    const audit = h.auditInserts[0];
    expect(audit[1]).toBe('PLATFORM');
    expect(audit[2]).toBe(ACTOR_ID);
    expect(audit[3]).toBe('PLATFORM_ADMIN');
    expect(audit[4]).toBe('OPS_TASK_ASSIGN');
    expect(audit[5]).toBe(`ops_task:${TASK_ID}`);
    expect(audit[7]).toBe('req-1');
    expect(h.isCommitted()).toBe(true);
    expect(h.client.release).toHaveBeenCalledTimes(1);
  });

  it('illegal transition writes nothing (no update, no event, no audit)', async () => {
    const h = harness([row('DONE')]);
    await expect(
      h.service.transition(actor, TASK_ID, 'IN_PROGRESS', null, {
        actor,
        action: 'OPS_TASK_START',
        taskId: TASK_ID,
      }),
    ).rejects.toBeInstanceOf(OpsDomainError);
    expect(h.sql.some((s) => s.startsWith('UPDATE public.ops_task'))).toBe(false);
    expect(h.sql.some((s) => s.startsWith('INSERT INTO public.ops_task_event'))).toBe(false);
    expect(h.sql.some((s) => s.startsWith('INSERT INTO public.ops_audit_entry'))).toBe(false);
    expect(h.isCommitted()).toBe(false);
    expect(h.isRolledBack()).toBe(true);
  });

  it('audit insert failure rolls back the whole transition (no committed state, no audit)', async () => {
    const h = harness([row('OPEN')], { failAudit: true });
    await expect(
      h.service.transition(actor, TASK_ID, 'ASSIGNED', ASSIGNEE, {
        actor,
        action: 'OPS_TASK_ASSIGN',
        taskId: TASK_ID,
        requestId: 'req-fail',
      }),
    ).rejects.toThrow('SIMULATED_AUDIT_FAILURE');
    expect(h.isRolledBack()).toBe(true);
    expect(h.isCommitted()).toBe(false);
    expect(h.auditInserts).toHaveLength(0);
    expect(h.auditRowPersisted()).toBe(false);
  });

  it('COMMIT failure rolls back and never reports a successful write', async () => {
    const h = harness([row('OPEN')], { failCommit: true });
    await expect(
      h.service.transition(actor, TASK_ID, 'ASSIGNED', ASSIGNEE, {
        actor,
        action: 'OPS_TASK_ASSIGN',
        taskId: TASK_ID,
      }),
    ).rejects.toThrow('SIMULATED_COMMIT_FAILURE');
    expect(h.isRolledBack()).toBe(true);
    expect(h.isCommitted()).toBe(false);
  });

  it('guarded UPDATE losing the race (rowCount 0) conflicts instead of committing', async () => {
    const h = harness([row('OPEN')], { updateRowCount: 0 });
    await expect(
      h.service.transition(actor, TASK_ID, 'ASSIGNED', ASSIGNEE, {
        actor,
        action: 'OPS_TASK_ASSIGN',
        taskId: TASK_ID,
      }),
    ).rejects.toMatchObject({ code: 'OPS_STATE_CONFLICT' });
    expect(h.sql.some((s) => s.startsWith('INSERT INTO public.ops_audit_entry'))).toBe(false);
    expect(h.isCommitted()).toBe(false);
  });

  it('rejects a non-ULID assignee before any SQL', async () => {
    const h = harness();
    await expect(
      h.service.transition(actor, TASK_ID, 'ASSIGNED', 'short', {
        actor,
        action: 'OPS_TASK_ASSIGN',
        taskId: TASK_ID,
      }),
    ).rejects.toMatchObject({ code: 'OPS_FORBIDDEN' });
    expect(h.sql).toHaveLength(0);
  });

  it('returns null when a platform task is absent', async () => {
    const h = harness([]);
    await expect(h.service.get(actor, TASK_ID)).resolves.toBeNull();
  });
});
