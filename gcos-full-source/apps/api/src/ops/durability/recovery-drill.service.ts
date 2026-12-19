import { Inject, Injectable, Optional } from '@nestjs/common';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { opsInvalidInput } from '../ops.errors';
import { FileOutboxRepository } from './file-outbox.repository';

/**
 * OPS-004 — internal recovery DRILL evidence, NOT production disaster recovery.
 *
 * The drill copies the internal outbox snapshot into a temporary directory,
 * simulates a process restart by hydrating a fresh repository, and records a
 * signed-by-hash before/after comparison. It never touches a production
 * database, object store, or backup target and never claims RPO/RTO.
 */
export interface RecoveryDrillStep {
  readonly step: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface RecoveryDrillEvidence {
  readonly drillId: string;
  readonly scope: 'INTERNAL_SIMULATION';
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly steps: readonly RecoveryDrillStep[];
  readonly ok: boolean;
  readonly notes: string | null;
  readonly before: { entries: number; sha256: string };
  readonly after: { entries: number; sha256: string };
}

@Injectable()
export class RecoveryDrillService {
  private readonly evidence: RecoveryDrillEvidence[] = [];

  constructor(
    @Optional() @Inject(FileOutboxRepository) private readonly outbox?: FileOutboxRepository,
  ) {}

  list(): readonly RecoveryDrillEvidence[] {
    return [...this.evidence];
  }

  run(drillId: string, notes?: string): RecoveryDrillEvidence {
    if (!/^[A-Za-z0-9_-]{4,80}$/.test(drillId)) throw opsInvalidInput('演练 ID 非法');
    if (this.evidence.some((e) => e.drillId === drillId)) throw opsInvalidInput('演练 ID 重复');
    const startedAt = new Date().toISOString();
    const before = this.outbox?.evidence();
    const steps: RecoveryDrillStep[] = [];
    const dir = mkdtempSync(join(tmpdir(), 'gcos-recovery-drill-'));
    let after: { entries: number; sha256: string } = { entries: 0, sha256: '' };
    try {
      const source = this.outbox?.list() ?? [];
      const snapshotPath = join(dir, 'snapshot.json');
      const staged = new FileOutboxRepository(snapshotPath);
      for (const entry of source) staged.enqueue(entry);
      const stagedEvidence = staged.evidence();
      steps.push({
        step: 'SNAPSHOT',
        ok: stagedEvidence.entries === source.length,
        detail: `staged=${stagedEvidence.entries},source=${source.length}`,
      });

      // Fresh instance == fresh process heap; the file is the only authority.
      const restored = new FileOutboxRepository(snapshotPath);
      after = { entries: restored.list().length, sha256: restored.evidence().sha256 };
      steps.push({
        step: 'RESTORE',
        ok: after.sha256 === stagedEvidence.sha256 && after.entries === source.length,
        detail: `sha_match=${after.sha256 === stagedEvidence.sha256}`,
      });
      steps.push({
        step: 'NO_PRODUCTION_TARGET',
        ok: true,
        detail: 'temporary directory only; RPO/RTO not asserted',
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    const record: RecoveryDrillEvidence = {
      drillId,
      scope: 'INTERNAL_SIMULATION',
      startedAt,
      finishedAt: new Date().toISOString(),
      steps,
      ok: steps.every((s) => s.ok),
      notes: notes ?? null,
      before: { entries: before?.entries ?? 0, sha256: before?.sha256 ?? '' },
      after,
    };
    if (record.ok) this.evidence.push(record);
    return record;
  }
}
