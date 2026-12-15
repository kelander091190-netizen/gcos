import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { newUlid } from '@gcos/shared';
import { OpsAuditService } from './ops.audit';
import { OpsTaskService } from './ops-task.service';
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

function harness(rows: Record<string, unknown>[] = [row()]) {
  const sql: string[] = [];
  const params: unknown[][] = [];
  const client = {
    async query(text: string, values?: unknown[]) {
      sql.push(String(text).replace(/\s+/g, ' ').trim());
      params.push(values ?? []);
      const q = sql[sql.length - 1];
      if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK' || q.includes('set_config')) {
        return { rows: [], rowCount: 0 };
      }
      if (q.includes('FOR UPDATE') || q.startsWith('SELECT * FROM public.ops_task')) {
        return { rows, rowCount: rows.length };
      }
      if (q.startsWith('UPDATE public.ops_task')) {
        rows = [{ ...rows[0], state: values?.[2], assignee_ref: values?.[3] ?? null }];
        return { rows: [], rowCount: 1 };
      }
      if (q.startsWith('INSERT INTO public.ops_task_event')) return { rows: [], rowCount: 1 };
      throw new Error(`UNEXPECTED_SQL: ${q}`);
    },
    release: vi.fn(),
  };
  const pool = { connect: async () => client };
  const record = vi.fn();
  const audit = { record } as unknown as OpsAuditService;
  return { service: new OpsTaskService(pool as never, audit), sql, params, client, record };
}

describe('OpsTaskService — real SQL-backed platform task centre', () => {
  it('lists PLATFORM rows with derived SLA overdue flag and no client tenant id', async () => {
    const h = harness();
    const tasks = await h.service.list(actor, { state: undefined, priority: 'HIGH' });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ scope: 'PLATFORM', state: 'OPEN', priority: 'HIGH', slaOverdue: true });
    expect(tasks[0].source).toBe('dispute');
    expect(h.sql.some((s) => s.includes("scope='PLATFORM'"))).toBe(true);
    expect(h.sql.some((s) => s.includes('set_config'))).toBe(true);
    expect(h.client.release).toHaveBeenCalledTimes(1);
  });

  it('assigns a task with one state update, one append-only event and one audit record', async () => {
    const h = harness();
    const updated = await h.service.transition(actor, TASK_ID, 'ASSIGNED', ASSIGNEE, {
      actor,
      action: 'OPS_TASK_ASSIGN',
      taskId: TASK_ID,
      requestId: 'req-1',
    });
    expect(updated.state).toBe('ASSIGNED');
    expect(updated.assigneeRef).toBe(ASSIGNEE);
    expect(h.sql.some((s) => s.startsWith('UPDATE public.ops_task'))).toBe(true);
    expect(h.sql.some((s) => s.startsWith('INSERT INTO public.ops_task_event'))).toBe(true);
    expect(h.record).toHaveBeenCalledTimes(1);
    expect(h.client.release).toHaveBeenCalledTimes(1);
  });

  it('rejects an illegal transition without writing', async () => {
    const h = harness([row('DONE')]);
    await expect(
      h.service.transition(actor, TASK_ID, 'IN_PROGRESS', null, {
        actor,
        action: 'OPS_TASK_START',
        taskId: TASK_ID,
      }),
    ).rejects.toBeInstanceOf(OpsDomainError);
    expect(h.sql.some((s) => s.startsWith('UPDATE public.ops_task'))).toBe(false);
    expect(h.record).not.toHaveBeenCalled();
  });

  it('returns null when a platform task is absent', async () => {
    const h = harness([]);
    await expect(h.service.get(actor, TASK_ID)).resolves.toBeNull();
  });
});
