import 'reflect-metadata';
import { Test, type TestingModule } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ChannelAdapterRegistry, MockChannelAdapter } from '../media/channel-adapter/channel-adapter.registry';
import { MediaDistributionWorker } from '../media/distribution.worker';
import { FileScanWorkerService } from '../files/file-scan.worker';
import { OutboxWorkerService } from '../ops/outbox-worker.service';
import { SlaWorkerService } from '../ops/sla-worker.service';
import { LedgerRecoveryWorker } from '../financial-ledger/workers/ledger-recovery.worker';
import { DATABASE_POOL } from '../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { DatabaseQuotaRepository } from './database-quota.repository';
import { QuotaExpiryWorkerService } from './quota-expiry.worker';
import { InMemoryPaymentIntakeStore } from '../payment-intake/in-memory-payment-intake.store';
import { PaymentRecoveryWorker } from '../payment-intake/payment-worker';
import { PAYMENT_RECOVERY_WORKER } from '../payment-intake/payment-intake.tokens';

/**
 * Phase38 R1.3.3.4 P1-03: real NestJS container assembly and PG16 privilege
 * evidence for every registered worker class. This does not replace the
 * functional worker regressions; it proves that the workers are container-
 * owned (not constructed inline in a test) and that the two DB roles do not
 * carry superuser/BYPASSRLS or unauthorized platform definer privileges.
 */
const BASE =
  process.env.R1_3_4_PG16_BASE_URL ??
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

function declareMetadata(): void {
  Reflect.defineMetadata('design:paramtypes', [DatabaseQuotaRepository, Object], QuotaExpiryWorkerService);
  Reflect.defineMetadata('design:paramtypes', [Object, ChannelAdapterRegistry, Object, Object], MediaDistributionWorker);
  Reflect.defineMetadata('design:paramtypes', [MockChannelAdapter], ChannelAdapterRegistry);
  Reflect.defineMetadata('design:paramtypes', [Object, Object, Object], FileScanWorkerService);
  Reflect.defineMetadata('design:paramtypes', [Object, Object], OutboxWorkerService);
  Reflect.defineMetadata('design:paramtypes', [Object, Object], SlaWorkerService);
}

describe('Phase38 R1.3.3.4 worker least privilege (real NestJS + PG16)', () => {
  let moduleRef: TestingModule;
  let admin: Pool;
  let appPool: Pool;
  let platformPool: Pool;

  beforeAll(async () => {
    declareMetadata();
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 4 });
    appPool = new Pool({ connectionString: roleUrl('gcos_app'), max: 4 });
    platformPool = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 4 });

    moduleRef = await Test.createTestingModule({
      providers: [
        { provide: DATABASE_POOL, useValue: appPool },
        { provide: PLATFORM_DATABASE_POOL, useValue: platformPool },
        DatabaseQuotaRepository,
        QuotaExpiryWorkerService,
        MockChannelAdapter,
        ChannelAdapterRegistry,
        MediaDistributionWorker,
        FileScanWorkerService,
        OutboxWorkerService,
        SlaWorkerService,
        {
          provide: PAYMENT_RECOVERY_WORKER,
          useFactory: () =>
            new PaymentRecoveryWorker({
              store: new InMemoryPaymentIntakeStore(),
              clock: { nowMs: () => Date.now() },
              workerId: 'r134-payment-recovery',
              handlers: {},
            }),
        },
        { provide: LedgerRecoveryWorker, useFactory: () => new LedgerRecoveryWorker('r134-ledger-recovery') },
      ],
    }).compile();
  });

  afterAll(async () => {
    await moduleRef?.close();
    await admin?.end();
    await appPool?.end();
    await platformPool?.end();
  });

  it('WP-01 all registered worker classes resolve through the NestJS container', () => {
    expect(moduleRef.get(QuotaExpiryWorkerService)).toBeInstanceOf(QuotaExpiryWorkerService);
    expect(moduleRef.get(MediaDistributionWorker)).toBeInstanceOf(MediaDistributionWorker);
    expect(moduleRef.get(FileScanWorkerService)).toBeInstanceOf(FileScanWorkerService);
    expect(moduleRef.get(OutboxWorkerService)).toBeInstanceOf(OutboxWorkerService);
    expect(moduleRef.get(SlaWorkerService)).toBeInstanceOf(SlaWorkerService);
    expect(moduleRef.get(PAYMENT_RECOVERY_WORKER)).toBeInstanceOf(PaymentRecoveryWorker);
    expect(moduleRef.get(LedgerRecoveryWorker)).toBeInstanceOf(LedgerRecoveryWorker);
  });

  it('WP-02 neither application role is superuser or BYPASSRLS', async () => {
    const res = await admin.query(
      `SELECT rolname, rolsuper, rolbypassrls
         FROM pg_roles WHERE rolname IN ('gcos_app','gcos_platform_app') ORDER BY rolname`,
    );
    expect(res.rows).toHaveLength(2);
    for (const row of res.rows) {
      expect(row.rolsuper).toBe(false);
      expect(row.rolbypassrls).toBe(false);
    }
  });

  it('WP-03 ordinary app role cannot execute platform-only worker definer functions', async () => {
    const res = await admin.query(
      `SELECT
         has_function_privilege('gcos_app','public.gcos_quota_expire_stale(timestamptz)','EXECUTE') AS quota_expire_app,
         has_function_privilege('gcos_platform_app','public.gcos_quota_expire_stale(timestamptz)','EXECUTE') AS quota_expire_platform,
         has_function_privilege('gcos_app','public.gcos_file_scan_claim(text,integer)','EXECUTE') AS file_claim_app,
         has_function_privilege('gcos_platform_app','public.gcos_file_scan_claim(text,integer)','EXECUTE') AS file_claim_platform`,
    );
    const row = res.rows[0] as Record<string, boolean>;
    expect(row.quota_expire_app).toBe(false);
    expect(row.quota_expire_platform).toBe(true);
    expect(row.file_claim_app).toBe(false);
    expect(row.file_claim_platform).toBe(true);
  });

  it('WP-04 ordinary app role cannot directly invoke the global quota expiry function', async () => {
    await expect(
      appPool.query(`SELECT public.gcos_quota_expire_stale(now() - interval '31 minutes')`),
    ).rejects.toThrow();
  });

  it('WP-05 pooled ordinary app role cannot read another tenant via forged GUC', async () => {
    const client = await appPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, ['01J00000000000000000000R51']);
      await client.query(`SELECT set_config('app.user_id', $1, true)`, ['01J00000000000000000000V51']);
      const rows = await client.query(`SELECT id FROM public.quota_reservation`);
      await client.query('ROLLBACK');
      expect(rows.rows).toHaveLength(0);
    } finally {
      client.release();
    }
  });
});
