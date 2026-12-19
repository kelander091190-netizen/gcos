import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileOutboxRepository } from './file-outbox.repository';
import { RecoveryDrillService } from './recovery-drill.service';

describe('OPS-004 internal recovery drill evidence', () => {
  it('records a verified restore of the internal outbox without a production target', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gcos-drill-test-'));
    const outbox = new FileOutboxRepository(join(dir, 'outbox.json'));
    outbox.enqueue({
      id: 'e1',
      dedupeKey: 'drill:e1',
      scope: 'PLATFORM',
      principalId: 'PLATFORM_SUPPORT',
      type: 'DRILL',
      title: 't',
      body: 'b',
      sourceId: null,
      status: 'PENDING',
      attempts: 0,
      lastError: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const drills = new RecoveryDrillService(outbox);
    const evidence = drills.run('drill_001', '内部演练');
    expect(evidence).toMatchObject({
      drillId: 'drill_001',
      scope: 'INTERNAL_SIMULATION',
      ok: true,
      notes: '内部演练',
      before: { entries: 1 },
      after: { entries: 1 },
    });
    expect(evidence.steps.map((s) => s.step)).toEqual([
      'SNAPSHOT',
      'RESTORE',
      'NO_PRODUCTION_TARGET',
    ]);
    expect(drills.list()).toHaveLength(1);
    try {
      drills.run('drill_001');
      throw new Error('expected OpsDomainError');
    } catch (error) {
      expect((error as { code: string }).code).toBe('OPS_INVALID_INPUT');
    }
    try {
      drills.run('bad id');
      throw new Error('expected OpsDomainError');
    } catch (error) {
      expect((error as { code: string }).code).toBe('OPS_INVALID_INPUT');
    }
  });
});
