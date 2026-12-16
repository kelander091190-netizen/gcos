import { describe, expect, it } from 'vitest';
import {
  classifySlaInstance,
  computeResumedDueAt,
  computeSlaDueAt,
  computeSlaWarnAt,
} from './sla.service';
import { readSlaWorkerConfig } from './sla-worker.service';

describe('SLA pure functions', () => {
  const t0 = new Date('2026-01-01T00:00:00.000Z');
  it('due = start + duration', () => {
    expect(computeSlaDueAt(t0, 3600).toISOString()).toBe('2026-01-01T01:00:00.000Z');
  });
  it('rejects non-positive duration', () => {
    expect(() => computeSlaDueAt(t0, 0)).toThrow('SLA_DURATION_INVALID');
    expect(() => computeSlaDueAt(t0, -5)).toThrow('SLA_DURATION_INVALID');
  });
  it('warnAt at warnRatio of duration', () => {
    expect(computeSlaWarnAt(t0, 1000, 0.8).toISOString()).toBe('2026-01-01T00:13:20.000Z');
  });
  it('resume shifts due by paused interval only', () => {
    const due = new Date('2026-01-01T01:00:00Z');
    const resumed = computeResumedDueAt(due, new Date('2026-01-01T00:10:00Z'), new Date('2026-01-01T00:25:00Z'));
    expect(resumed.toISOString()).toBe('2026-01-01T01:15:00.000Z');
  });
  it('resume with clock skew never moves due backwards', () => {
    const due = new Date('2026-01-01T01:00:00Z');
    const resumed = computeResumedDueAt(due, new Date('2026-01-01T00:25:00Z'), new Date('2026-01-01T00:10:00Z'));
    expect(resumed.toISOString()).toBe('2026-01-01T01:00:00.000Z');
  });
  it('classifies OK before warn', () => {
    const due = new Date('2026-01-01T01:00:00Z');
    expect(classifySlaInstance({ status: 'RUNNING', dueAt: due, warnAt: new Date('2026-01-01T00:48:00Z') }, new Date('2026-01-01T00:10:00Z'))).toBe('OK');
  });
  it('classifies WARN_DUE after warn threshold', () => {
    const due = new Date('2026-01-01T01:00:00Z');
    expect(classifySlaInstance({ status: 'RUNNING', dueAt: due, warnAt: new Date('2026-01-01T00:48:00Z') }, new Date('2026-01-01T00:50:00Z'))).toBe('WARN_DUE');
  });
  it('classifies OVERDUE at/after due', () => {
    const due = new Date('2026-01-01T01:00:00Z');
    expect(classifySlaInstance({ status: 'WARNED', dueAt: due, warnAt: null }, due)).toBe('OVERDUE');
  });
  it('PAUSED and terminal states', () => {
    expect(classifySlaInstance({ status: 'PAUSED', dueAt: new Date(0), warnAt: null }, new Date())).toBe('PAUSED');
    for (const s of ['MET', 'CANCELLED', 'BREACHED'] as const) {
      expect(classifySlaInstance({ status: s, dueAt: new Date(0), warnAt: null }, new Date())).toBe('CLOSED');
    }
  });
});

describe('readSlaWorkerConfig', () => {
  it('disabled by default and enabled only by 1', () => {
    expect(readSlaWorkerConfig({} as NodeJS.ProcessEnv).enabled).toBe(false);
    expect(readSlaWorkerConfig({ OPS_SLA_WORKER_ENABLED: '1' } as NodeJS.ProcessEnv).enabled).toBe(true);
  });
  it('clamps interval and batch', () => {
    const c = readSlaWorkerConfig({ OPS_SLA_WORKER_INTERVAL_MS: '5', OPS_SLA_WORKER_BATCH: '100000' } as NodeJS.ProcessEnv);
    expect(c.intervalMs).toBe(200);
    expect(c.batch).toBe(500);
  });
});
