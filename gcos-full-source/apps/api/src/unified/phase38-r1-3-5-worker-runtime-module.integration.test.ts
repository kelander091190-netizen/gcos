import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DATABASE_POOL } from '../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { RATE_LIMIT_STORE } from '../common/rate-limit/rate-limit-tokens';
import { InMemoryRateLimitStore } from '../common/rate-limit/rate-limit-store';
import { S3_CLIENT, S3_BUCKET } from '../files/minio.module';
import { SCAN_QUEUE } from '../files/scan-queue';

// Real production modules
import { UnifiedModule } from './unified.module';
import { FileModule } from '../files/file.module';
import { OpsModule } from '../ops/ops.module';
import { MediaModule } from '../media/media.module';
import { PaymentIntakeModule } from '../payment-intake/payment-intake.module';
import { FinancialLedgerModule } from '../financial-ledger/financial-ledger.module';
import { FinancialRecoveryModule } from '../financial-ledger/observation/financial-recovery.module';

// Real worker classes / DI tokens
import { QuotaExpiryWorkerService } from './quota-expiry.worker';
import { FileScanWorkerService } from '../files/file-scan.worker';
import { OutboxWorkerService } from '../ops/outbox-worker.service';
import { SlaWorkerService } from '../ops/sla-worker.service';
import { MediaDistributionWorker } from '../media/distribution.worker';
import { PaymentRecoveryWorker } from '../payment-intake/payment-worker';
import { PAYMENT_RECOVERY_WORKER } from '../payment-intake/payment-intake.tokens';
import { LedgerRecoveryWorker } from '../financial-ledger/workers/ledger-recovery.worker';
import { FINANCIAL_LEDGER_RECOVERY_WORKER } from '../financial-ledger/financial-ledger.tokens';
import { FINANCIAL_RECOVERY_RUNNER } from '../financial-ledger/observation/observation.tokens';

/**
 * Phase38 R1.3.3.5 (P1-01): REAL production-module worker assembly.
 *
 * Unlike R1.3.3.4's WP-01 (which used a hand-written TestingModule provider
 * list plus hand-declared design:paramtypes), this suite imports the ACTUAL
 * production NestJS modules and resolves every worker through their real
 * providers / provider factories. Only infrastructure boundaries are
 * overridden: DATABASE_POOL, PLATFORM_DATABASE_POOL, RATE_LIMIT_STORE,
 * S3_CLIENT/S3_BUCKET and SCAN_QUEUE. No worker class is `new`-ed by the test.
 *
 * The assertions prove:
 *  - each worker is container-owned and resolves by its real DI token;
 *  - the pool injected into each worker is the expected trust boundary;
 *  - lifecycle hooks (onModuleInit/onModuleDestroy) exist and are gated by
 *    explicit enable flags (no accidental background timers by default).
 */
const BASE =
  process.env.R1_3_5_PG16_BASE_URL ?? process.env.R1_3_4_PG16_BASE_URL ??
  'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_4_pg16_test';
const PW: Record<string, string> = {
  migadmin: 'lead_admin_pw_2026',
  gcos_app: 'lead_e2e_pw_2026',
  gcos_platform_app: 'lead_plat_pw_2026',
};
function roleUrl(role: string): string {
  const u = new URL(BASE);
  u.username = role;
  u.password = PW[role] ?? '';
  return u.toString();
}

interface PoolTag {
  __tag: string;
}
function taggedPool(sql: string, tag: string): Pool & PoolTag {
  const p = new Pool({ connectionString: sql, max: 6 });
  Object.defineProperty(p, '__tag', { value: tag, enumerable: true });
  return p as Pool & PoolTag;
}
function poolTagOf(worker: object, key: string): string | undefined {
  const pool = (worker as unknown as Record<string, unknown>)[key];
  if (!pool || typeof pool !== 'object') return undefined;
  return (pool as unknown as PoolTag).__tag;
}

/** Global test DB module so every real production module sees the test pools. */
let appPool: Pool & PoolTag;
let platformPool: Pool & PoolTag;
@Global()
@Module({
  providers: [
    { provide: DATABASE_POOL, useFactory: () => appPool },
    { provide: RATE_LIMIT_STORE, useFactory: () => new InMemoryRateLimitStore() },
    { provide: S3_CLIENT, useFactory: () => ({ send: async () => ({ Body: undefined }) }) },
    { provide: S3_BUCKET, useValue: 'gcos-private-test' },
    { provide: SCAN_QUEUE, useFactory: () => ({ add: async (d: { jobId?: string }) => ({ id: d.jobId ?? 'noop' }) }) },
  ],
  exports: [DATABASE_POOL, RATE_LIMIT_STORE, S3_CLIENT, S3_BUCKET, SCAN_QUEUE],
})
class R135GlobalTestInfraModule {}

describe('Phase38 R1.3.3.5 real production-module worker assembly (PG16)', () => {
  let moduleRef: TestingModule;
  let saved: Record<string, string | undefined>;

  beforeAll(async () => {
    saved = {
      SUBSCRIPTION_PERSISTENCE_MODE: process.env.SUBSCRIPTION_PERSISTENCE_MODE,
      OPS_PERSISTENCE_MODE: process.env.OPS_PERSISTENCE_MODE,
      PLATFORM_DATABASE_URL: process.env.PLATFORM_DATABASE_URL,
      MEDIA_WORKER_ENABLED: process.env.MEDIA_WORKER_ENABLED,
      FILE_SCAN_WORKER_ENABLED: process.env.FILE_SCAN_WORKER_ENABLED,
      OPS_OUTBOX_WORKER_ENABLED: process.env.OPS_OUTBOX_WORKER_ENABLED,
      OPS_SLA_WORKER_ENABLED: process.env.OPS_SLA_WORKER_ENABLED,
    };
    // Keep workers disabled so compilation proves assembly, not background side effects.
    process.env.SUBSCRIPTION_PERSISTENCE_MODE = 'postgres';
    process.env.OPS_PERSISTENCE_MODE = 'postgres';
    process.env.PLATFORM_DATABASE_URL = roleUrl('gcos_platform_app');
    process.env.MEDIA_WORKER_ENABLED = '0';
    process.env.FILE_SCAN_WORKER_ENABLED = '0';
    process.env.OPS_OUTBOX_WORKER_ENABLED = '0';
    process.env.OPS_SLA_WORKER_ENABLED = '0';

    appPool = taggedPool(roleUrl('gcos_app'), 'DATABASE_POOL');
    platformPool = taggedPool(roleUrl('gcos_platform_app'), 'PLATFORM_DATABASE_POOL');

    moduleRef = await Test.createTestingModule({
      imports: [
        R135GlobalTestInfraModule,
        UnifiedModule,
        FileModule,
        OpsModule,
        MediaModule,
        PaymentIntakeModule,
        FinancialLedgerModule,
        FinancialRecoveryModule,
      ],
    })
      .overrideProvider(PLATFORM_DATABASE_POOL)
      .useValue(platformPool)
      .compile();
  });

  afterAll(async () => {
    await moduleRef?.close().catch(() => undefined);
    await appPool?.end().catch(() => undefined);
    await platformPool?.end().catch(() => undefined);
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('WA-01 QuotaExpiryWorker resolves from real UnifiedModule with DATABASE_POOL', () => {
    const w = moduleRef.get(QuotaExpiryWorkerService);
    expect(w).toBeInstanceOf(QuotaExpiryWorkerService);
    expect(poolTagOf(w, 'pool')).toBe('DATABASE_POOL');
    expect(typeof w.runOnce).toBe('function');
    expect(typeof w.onModuleInit).toBe('function');
    expect(typeof w.onModuleDestroy).toBe('function');
  });

  it('WA-02 FileScanWorkerService resolves from real FileModule with PLATFORM_DATABASE_POOL', () => {
    const w = moduleRef.get(FileScanWorkerService);
    expect(w).toBeInstanceOf(FileScanWorkerService);
    expect(poolTagOf(w, 'pool')).toBe('PLATFORM_DATABASE_POOL');
    expect(typeof w.runOnce).toBe('function');
  });

  it('WA-03 OutboxWorkerService resolves from real OpsModule with PLATFORM_DATABASE_POOL', () => {
    const w = moduleRef.get(OutboxWorkerService);
    expect(w).toBeInstanceOf(OutboxWorkerService);
    expect(poolTagOf(w, 'pool')).toBe('PLATFORM_DATABASE_POOL');
    expect(typeof w.runOnce).toBe('function');
    expect(typeof w.replay).toBe('function');
  });

  it('WA-04 SlaWorkerService resolves from real OpsModule with PLATFORM_DATABASE_POOL', () => {
    const w = moduleRef.get(SlaWorkerService);
    expect(w).toBeInstanceOf(SlaWorkerService);
    expect(poolTagOf(w, 'pool')).toBe('PLATFORM_DATABASE_POOL');
    expect(typeof w.runOnce).toBe('function');
  });

  it('WA-05 MediaDistributionWorker resolves from real MediaModule with PLATFORM_DATABASE_POOL', () => {
    const w = moduleRef.get(MediaDistributionWorker);
    expect(w).toBeInstanceOf(MediaDistributionWorker);
    expect(poolTagOf(w, 'pool')).toBe('PLATFORM_DATABASE_POOL');
    expect(typeof w.runOnce).toBe('function');
    expect(typeof w.onModuleInit).toBe('function');
  });

  it('WA-06 PaymentRecoveryWorker resolves via real PAYMENT_RECOVERY_WORKER factory', () => {
    const w = moduleRef.get<PaymentRecoveryWorker>(PAYMENT_RECOVERY_WORKER);
    expect(w).toBeInstanceOf(PaymentRecoveryWorker);
    expect(typeof w.tick).toBe('function');
    expect(typeof w.tReap).toBe('function');
  });

  it('WA-07 LedgerRecoveryWorker resolves via real FINANCIAL_LEDGER_RECOVERY_WORKER factory', () => {
    const w = moduleRef.get<LedgerRecoveryWorker>(FINANCIAL_LEDGER_RECOVERY_WORKER);
    expect(w).toBeInstanceOf(LedgerRecoveryWorker);
    expect(typeof w.evaluate).toBe('function');
    // FinancialRecoveryModule composes the real runner from this worker.
    expect(moduleRef.get(FINANCIAL_RECOVERY_RUNNER)).toBeDefined();
  });

  it('WA-08 no worker starts a background timer when its enable flag is off', () => {
    // QuotaExpiryWorker only ticks in postgres mode with a real expiry pool;
    // the others require explicit *_WORKER_ENABLED=1. All were set to 0/'postgres'
    // with disabled flags, so isRunning()/active must stay falsy.
    expect(moduleRef.get(OutboxWorkerService).isRunning()).toBe(false);
    expect(moduleRef.get(SlaWorkerService).isRunning()).toBe(false);
    expect(moduleRef.get(FileScanWorkerService).isRunning()).toBe(false);
  });
});
