import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { OutboxEntry } from '../ops.types';
import { FileOutboxRepository, readOutboxFilePath } from './file-outbox.repository';

const entry = (id: string, key: string, status: OutboxEntry['status'] = 'PENDING'): OutboxEntry => ({
  id,
  dedupeKey: key,
  scope: 'PLATFORM',
  principalId: 'PLATFORM_SUPPORT',
  type: 'NOT-002',
  title: '本地告警',
  body: 'NOOP sink；无外部投递',
  sourceId: null,
  status,
  attempts: 0,
  lastError: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

describe('NOT-002 file outbox durability', () => {
  it('resolves an explicit file path and fails closed on invalid JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gcos-outbox-path-'));
    expect(readOutboxFilePath({ OPS_OUTBOX_FILE: join(dir, 'o.json') })).toBe(join(dir, 'o.json'));
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, '{not-json', 'utf8');
    expect(() => new FileOutboxRepository(bad)).toThrow('OPS_OUTBOX_FILE_CORRUPT');
  });

  it('survives a restart, keeps dedupe, and persists lifecycle updates', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gcos-outbox-restart-'));
    const path = join(dir, 'outbox.json');
    const first = new FileOutboxRepository(path);
    first.enqueue(entry('id1', 'key1'));
    first.enqueue(entry('id1', 'key1')); // dedupe: no second row
    expect(first.list()).toHaveLength(1);

    // Simulate process restart: a brand-new instance with an empty heap.
    const afterRestart = new FileOutboxRepository(path);
    expect(afterRestart.listPending().map((e) => e.dedupeKey)).toEqual(['key1']);
    expect(afterRestart.findByDedupeKey('key1')?.id).toBe('id1');

    const sent = afterRestart.update({ ...afterRestart.findById('id1')!, status: 'SENT', attempts: 1 });
    expect(sent.status).toBe('SENT');
    expect(new FileOutboxRepository(path).list()).toMatchObject([{ status: 'SENT', attempts: 1 }]);
    expect(afterRestart.evidence()).toMatchObject({ entries: 1, byStatus: { SENT: 1 } });
  });
});
