import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { OutboxRepositoryPort } from '../ops.ports';
import type { OutboxEntry } from '../ops.types';

/**
 * NOT-002 — DB-free durable outbox authority for INTERNAL_SIMULATION mode.
 *
 * The outbox is the ONLY thing persisted here: the notification sink stays
 * NOOP and no email/SMS/HTTP/webhook is ever performed. Entries survive a
 * process restart because every mutation is atomically flushed to a local
 * JSON file (tmp write + rename). A corrupt snapshot fails closed.
 */
export const OPS_OUTBOX_FILE_ENV = 'OPS_OUTBOX_FILE';
export const DEFAULT_OPS_OUTBOX_FILE = '.gcos-data/ops-outbox.json';

export function readOutboxFilePath(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env[OPS_OUTBOX_FILE_ENV]?.trim();
  return resolve(raw && raw.length > 0 ? raw : DEFAULT_OPS_OUTBOX_FILE);
}

function isEntry(value: unknown): value is OutboxEntry {
  if (typeof value !== 'object' || value === null) return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    typeof e.dedupeKey === 'string' &&
    typeof e.status === 'string' &&
    typeof e.attempts === 'number' &&
    typeof e.createdAt === 'string' &&
    typeof e.updatedAt === 'string'
  );
}

export interface OutboxFileEvidence {
  readonly file: string;
  readonly entries: number;
  readonly byStatus: Readonly<Record<string, number>>;
  readonly sha256: string;
}

export class FileOutboxRepository implements OutboxRepositoryPort {
  private readonly entries = new Map<string, OutboxEntry>();
  private readonly byKey = new Map<string, string>();

  constructor(readonly filePath: string = readOutboxFilePath()) {
    this.hydrate();
  }

  /** Reload from disk. Calling this simulates a fresh process after restart. */
  hydrate(): void {
    this.entries.clear();
    this.byKey.clear();
    if (!existsSync(this.filePath)) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.filePath, 'utf8'));
    } catch {
      throw new Error('OPS_OUTBOX_FILE_CORRUPT');
    }
    if (!Array.isArray(parsed) || !parsed.every(isEntry)) {
      throw new Error('OPS_OUTBOX_FILE_CORRUPT');
    }
    for (const entry of parsed as OutboxEntry[]) {
      this.entries.set(entry.id, entry);
      this.byKey.set(entry.dedupeKey, entry.id);
    }
  }

  private flush(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify([...this.entries.values()], null, 2), 'utf8');
    renameSync(tmp, this.filePath);
  }

  enqueue(entry: OutboxEntry): OutboxEntry {
    const existingId = this.byKey.get(entry.dedupeKey);
    if (existingId) {
      const existing = this.entries.get(existingId);
      if (existing) return { ...existing };
    }
    const copy = { ...entry };
    this.entries.set(copy.id, copy);
    this.byKey.set(copy.dedupeKey, copy.id);
    this.flush();
    return { ...copy };
  }

  findByDedupeKey(key: string): OutboxEntry | null {
    const id = this.byKey.get(key);
    const found = id ? this.entries.get(id) : undefined;
    return found ? { ...found } : null;
  }

  findById(id: string): OutboxEntry | null {
    const found = this.entries.get(id);
    return found ? { ...found } : null;
  }

  list(): OutboxEntry[] {
    return [...this.entries.values()].map((entry) => ({ ...entry }));
  }

  listPending(): OutboxEntry[] {
    return this.list()
      .filter((entry) => entry.status === 'PENDING')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  update(entry: OutboxEntry): OutboxEntry {
    if (!this.entries.has(entry.id)) throw new Error('OPS_OUTBOX_MISSING');
    const copy = { ...entry };
    this.entries.set(copy.id, copy);
    this.flush();
    return { ...copy };
  }

  /** Read-only evidence used by the internal recovery drill (OPS-004). */
  evidence(): OutboxFileEvidence {
    const rows = [...this.entries.values()].sort((a, b) => a.id.localeCompare(b.id));
    const byStatus: Record<string, number> = {};
    for (const row of rows) byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    return {
      file: this.filePath,
      entries: rows.length,
      byStatus,
      sha256: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
    };
  }
}
