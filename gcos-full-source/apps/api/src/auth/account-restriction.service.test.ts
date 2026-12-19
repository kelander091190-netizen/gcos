import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Pool } from 'pg';
import {
  AccountRestrictionService,
  ACCOUNT_RESTRICTION_EVENTS as EV,
} from './account-restriction.service';

/** AUTH-007 focused tests — no DB. append-only event log is mocked. */

const USER = '01J00000000000000000000002';
const IMPOSER = '01J0000000000000000000AAA';
const REVIEWER = '01J0000000000000000000BBB';

interface Event {
  event_type: string;
  actor_id: string;
  reason: string;
  result: string;
  metadata: Record<string, unknown>;
  created_at: Date;
}

function buildPool(events: Event[]) {
  const added: Event[] = [];
  let lockCleared = false;
  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      const flat = sql.replace(/\s+/g, ' ');
      if (flat === 'BEGIN' || flat === 'COMMIT' || flat === 'ROLLBACK') return { rowCount: 0, rows: [] };
      if (flat.includes('INSERT INTO auth_security_event')) {
        added.push({
          event_type: String(params[2]),
          actor_id: String(params[3]),
          result: String(params[4]),
          reason: String(params[5]),
          metadata: JSON.parse(String(params[7])),
          created_at: new Date(Date.now() + added.length),
        });
        return { rowCount: 1, rows: [] };
      }
      if (flat.includes('UPDATE app_user SET locked_until = NULL')) {
        lockCleared = true;
        return { rowCount: 1, rows: [] };
      }
      if (flat.includes('UPDATE app_user') || flat.includes('UPDATE app_session')) {
        return { rowCount: 1, rows: [] };
      }
      if (flat.includes('FROM auth_security_event')) {
        const all = [...events, ...added];
        return { rowCount: all.length, rows: all };
      }
      return { rowCount: 0, rows: [] };
    }),
    release: vi.fn(),
  };
  const pool = {
    connect: vi.fn(async () => client),
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      const flat = sql.replace(/\s+/g, ' ');
      if (flat.includes('INSERT INTO auth_security_event')) {
        added.push({
          event_type: String(params[2]),
          actor_id: String(params[3]),
          result: String(params[4]),
          reason: String(params[5]),
          metadata: JSON.parse(String(params[7])),
          created_at: new Date(Date.now() + added.length),
        });
        return { rowCount: 1, rows: [] };
      }
      if (flat.includes('FROM auth_security_event')) {
        const all = [...events, ...added];
        return { rowCount: all.length, rows: all };
      }
      return { rowCount: 0, rows: [] };
    }),
  } as unknown as Pool;
  return { pool, added, get lockCleared() { return lockCleared; } };
}

const restrictionEvent = (actor = IMPOSER, level = 'LOGIN_BLOCK'): Event => ({
  event_type: EV.RESTRICTED,
  actor_id: actor,
  reason: 'policy violation',
  result: 'DENIED',
  metadata: { level },
  created_at: new Date(1),
});
const appealEvent = (): Event => ({
  event_type: EV.APPEAL_SUBMITTED,
  actor_id: USER,
  reason: 'appeal reason',
  result: 'REQUESTED',
  metadata: {},
  created_at: new Date(2),
});

describe('AccountRestrictionService (mocked pool, no DB)', () => {
  it('derives an active restriction with no appeal from the event log', async () => {
    const { pool } = buildPool([restrictionEvent()]);
    const service = new AccountRestrictionService(pool);
    const view = await service.getCurrent(USER, 'r1');
    expect(view.restricted).toBe(true);
    expect(view.level).toBe('LOGIN_BLOCK');
    expect(view.imposed_by).toBe(IMPOSER);
    expect(view.appeal.status).toBe('NONE');
  });

  it('derives a pending appeal after an appeal event', async () => {
    const { pool } = buildPool([restrictionEvent(), appealEvent()]);
    const service = new AccountRestrictionService(pool);
    const view = await service.getCurrent(USER, 'r2');
    expect(view.appeal.status).toBe('PENDING');
    expect(view.appeal.reason).toBe('appeal reason');
  });

  it('submitAppeal fails closed when there is no active restriction', async () => {
    const { pool } = buildPool([]);
    const service = new AccountRestrictionService(pool);
    await expect(service.submitAppeal(USER, 'a valid reason', 'r3')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('submitAppeal rejects duplicate pending appeals', async () => {
    const { pool } = buildPool([restrictionEvent(), appealEvent()]);
    const service = new AccountRestrictionService(pool);
    await expect(service.submitAppeal(USER, 'another reason', 'r4')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('reviewAppeal forbids self-review by the imposing actor', async () => {
    const { pool } = buildPool([restrictionEvent(IMPOSER), appealEvent()]);
    const service = new AccountRestrictionService(pool);
    await expect(
      service.reviewAppeal(USER, 'LIFT', 'ok', IMPOSER, 'r5'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('reviewAppeal LIFT clears the lock and is reflected in derived state', async () => {
    const harness = buildPool([restrictionEvent(IMPOSER), appealEvent()]);
    const service = new AccountRestrictionService(harness.pool);
    const result = await service.reviewAppeal(USER, 'LIFT', 'approved by reviewer', REVIEWER, 'r6');
    expect(result.decision).toBe('LIFT');
    expect(harness.lockCleared).toBe(true);
    const view = await service.getCurrent(USER, 'r6');
    expect(view.restricted).toBe(false);
    expect(view.appeal.status).toBe('APPROVED');
    expect(view.appeal.reviewed_by).toBe(REVIEWER);
  });

  it('reviewAppeal UPHOLD keeps the restriction active', async () => {
    const harness = buildPool([restrictionEvent(IMPOSER), appealEvent()]);
    const service = new AccountRestrictionService(harness.pool);
    await service.reviewAppeal(USER, 'UPHOLD', 'appeal denied', REVIEWER, 'r7');
    expect(harness.lockCleared).toBe(false);
    const view = await service.getCurrent(USER, 'r7');
    expect(view.restricted).toBe(true);
    expect(view.appeal.status).toBe('REJECTED');
  });

  it('restrictAccount rejects an invalid level', async () => {
    const { pool } = buildPool([]);
    const service = new AccountRestrictionService(pool);
    await expect(
      service.restrictAccount(USER, 'DELETE_ALL' as never, 'reason here', IMPOSER, 'r8'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
