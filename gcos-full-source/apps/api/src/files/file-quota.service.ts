import { MAX_FILE_BYTES } from './file.dto';

/**
 * FILE-006 / OPS-006 — internal capacity & abuse protection.
 *
 * No real MinIO/ClamAV/BullMQ integration is introduced. This is an in-process
 * quota ledger with explicit reservation/commit/release semantics and an
 * INTERNAL_ESTIMATE cost view (never a real bill or provider charge).
 */
export const FILE_QUOTA_CODES = ['FILE_TOO_LARGE', 'VALIDATION_ERROR'] as const;
export type FileQuotaCode = (typeof FILE_QUOTA_CODES)[number];

export class FileQuotaError extends Error {
  constructor(
    readonly code: FileQuotaCode,
    message: string,
  ) {
    super(message);
    this.name = 'FileQuotaError';
  }
}

export function readFileQuotaConfig(env: NodeJS.ProcessEnv = process.env) {
  const int = (key: string, dflt: number, max: number): number => {
    const raw = env[key];
    if (raw === undefined || raw === '') return dflt;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.min(max, Math.floor(n)) : dflt;
  };
  return {
    tenantByteQuota: int('FILE_TENANT_BYTE_QUOTA', 2 * 1024 * 1024 * 1024, 64 * 1024 * 1024 * 1024),
    tenantObjectQuota: int('FILE_TENANT_OBJECT_QUOTA', 500, 100_000),
    abuseWindowMs: int('FILE_ABUSE_WINDOW_MS', 60_000, 3_600_000),
    abuseMaxAttempts: int('FILE_ABUSE_MAX_ATTEMPTS', 20, 10_000),
    /** Internal accounting rate only; explicitly not a provider price. */
    internalRatePerGbDay: 0.23,
  };
}

export interface TenantUsage {
  readonly tenantId: string;
  readonly reservedBytes: number;
  readonly usedBytes: number;
  readonly reservedObjects: number;
  readonly usedObjects: number;
  readonly byteQuota: number;
  readonly objectQuota: number;
  readonly costEstimate: {
    readonly amount: number;
    readonly currency: 'INTERNAL_UNIT';
    readonly basis: 'INTERNAL_ESTIMATE';
    readonly note: string;
  };
}

export class FileQuotaService {
  private readonly config = readFileQuotaConfig();
  private readonly usage = new Map<
    string,
    { reservedBytes: number; usedBytes: number; reservedObjects: number; usedObjects: number; attempts: number[] }
  >();

  private state(tenantId: string) {
    let state = this.usage.get(tenantId);
    if (!state) {
      state = { reservedBytes: 0, usedBytes: 0, reservedObjects: 0, usedObjects: 0, attempts: [] };
      this.usage.set(tenantId, state);
    }
    return state;
  }

  /** Called before an upload intent is created. Bounded, deterministic, auditable. */
  assertUploadAllowed(input: { tenantId: string; userId: string; sizeBytes: number }): void {
    if (!input.tenantId || !input.userId) throw new FileQuotaError('VALIDATION_ERROR', 'TENANT_USER_REQUIRED');
    if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > MAX_FILE_BYTES) {
      throw new FileQuotaError('FILE_TOO_LARGE', 'FILE_SIZE_OUT_OF_RANGE');
    }
    const state = this.state(input.tenantId);
    const now = Date.now();
    state.attempts = state.attempts.filter((t) => now - t < this.config.abuseWindowMs);
    if (state.attempts.length >= this.config.abuseMaxAttempts) {
      throw new FileQuotaError('VALIDATION_ERROR', 'FILE_ABUSE_LIMIT');
    }
    if (state.usedBytes + state.reservedBytes + input.sizeBytes > this.config.tenantByteQuota) {
      throw new FileQuotaError('FILE_TOO_LARGE', 'FILE_TENANT_BYTE_QUOTA_EXCEEDED');
    }
    if (state.usedObjects + state.reservedObjects + 1 > this.config.tenantObjectQuota) {
      throw new FileQuotaError('VALIDATION_ERROR', 'FILE_TENANT_OBJECT_QUOTA_EXCEEDED');
    }
    state.attempts.push(now);
  }

  reserve(tenantId: string, sizeBytes: number): void {
    const state = this.state(tenantId);
    state.reservedBytes += sizeBytes;
    state.reservedObjects += 1;
  }

  commit(tenantId: string, sizeBytes: number): void {
    const state = this.state(tenantId);
    state.reservedBytes = Math.max(0, state.reservedBytes - sizeBytes);
    state.reservedObjects = Math.max(0, state.reservedObjects - 1);
    state.usedBytes += sizeBytes;
    state.usedObjects += 1;
  }

  release(tenantId: string, sizeBytes: number): void {
    const state = this.state(tenantId);
    state.reservedBytes = Math.max(0, state.reservedBytes - sizeBytes);
    state.reservedObjects = Math.max(0, state.reservedObjects - 1);
  }

  usageFor(tenantId: string): TenantUsage {
    const state = this.state(tenantId);
    const gbDays = (state.usedBytes + state.reservedBytes) / (1024 ** 3);
    const amount = Math.round(gbDays * this.config.internalRatePerGbDay * 100) / 100;
    return {
      tenantId,
      reservedBytes: state.reservedBytes,
      usedBytes: state.usedBytes,
      reservedObjects: state.reservedObjects,
      usedObjects: state.usedObjects,
      byteQuota: this.config.tenantByteQuota,
      objectQuota: this.config.tenantObjectQuota,
      costEstimate: {
        amount,
        currency: 'INTERNAL_UNIT',
        basis: 'INTERNAL_ESTIMATE',
        note: '内部容量成本估算，不代表真实账单、币种汇率或 Provider 收费。',
      },
    };
  }

  /** OPS-006: platform-wide internal capacity summary. */
  platformSummary(): {
    tenants: number;
    usedBytes: number;
    reservedBytes: number;
    usedObjects: number;
    costEstimate: TenantUsage['costEstimate'];
  } {
    const ids = [...this.usage.keys()];
    const total = ids.reduce(
      (acc, id) => {
        const u = this.usageFor(id);
        acc.usedBytes += u.usedBytes;
        acc.reservedBytes += u.reservedBytes;
        acc.usedObjects += u.usedObjects;
        return acc;
      },
      { usedBytes: 0, reservedBytes: 0, usedObjects: 0 },
    );
    const amount =
      Math.round(((total.usedBytes + total.reservedBytes) / 1024 ** 3) * this.config.internalRatePerGbDay * 100) / 100;
    return {
      tenants: ids.length,
      ...total,
      costEstimate: {
        amount,
        currency: 'INTERNAL_UNIT',
        basis: 'INTERNAL_ESTIMATE',
        note: '内部容量成本估算，不代表真实账单。',
      },
    };
  }
}
