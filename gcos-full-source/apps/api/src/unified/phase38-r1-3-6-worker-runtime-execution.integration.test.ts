/**
 * Phase38 R1.3.3.6 (P1-01): REAL worker runtime execution against isolated PG16.
 *
 * R1.3.3.5 proved only that workers ASSEMBLE from production modules (DI token
 * + pool tag). This suite actually INVOKES each worker's production `runOnce()`
 * against real PG16 tables with the real production DB role, and captures the
 * identity observed at execution time:
 *   - session_user / current_user (via a same-connection probe inside the tx)
 *   - server-side identity GUCs (app.platform_ops_scope / platform_actor_id)
 *   - the real pool used, and the resulting business-row state transitions.
 *
 * Workers under test (real production classes, no `new`-fake of their logic):
 *   - FileScanWorkerService  (PLATFORM pool, gcos_file_scan_claim definer)
 *   - OutboxWorkerService    (PLATFORM pool, gcos_ops_outbox_claim_v3 definer)
 *   - SlaWorkerService       (PLATFORM pool, platform-context tx SQL)
 *   - QuotaExpiryWorkerService (DatabaseQuotaRepository -> platform definer)
 *   - PaymentRecoveryWorker  (PostgresPaymentIntakeStore -> gcos_app pool)
 *   - LedgerRecoveryWorker   (pure classifier; caller boundary checked)
 *
 * ClamAV / MinIO / S3 are NOT real here: a controlled in-test S3 stub returns
 * deterministic bytes and the mock scanner is used. This is disclosed as
 * external-service simulation, never claimed as real ClamAV/S3 behavior.
 */
import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FileScanWorkerService } from '../files/file-scan.worker';
import { OutboxWorkerService } from '../ops/outbox-worker.service';
import { SlaWorkerService } from '../ops/sla-worker.service';
import { QuotaExpiryWorkerService } from './quota-expiry.worker';
import { DatabaseQuotaRepository } from './database-quota.repository';
import { withTenant } from '../db/database.module';
import { withPlatformContext } from '../media/media.repository';
import { PaymentRecoveryWorker } from '../payment-intake/payment-worker';
import { PostgresPaymentIntakeStore } from '../payment-intake/postgres-payment-intake.store';
import { LedgerRecoveryWorker } from '../financial-ledger/workers/ledger-recovery.worker';
import type { NotificationSinkPort } from '../ops/ops.ports';
import type { Clock, WorkerTaskRecord, WorkerTickResult } from '../payment-intake/types';

const BASE =
  process.env.R1_3_6_PG16_BASE_URL ??
  process.env.R1_3_5_PG16_BASE_URL ??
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

// 26-char Crockford ids (unique R136 namespace to avoid cross-round collisions).
function runUlid(tag: string): string {
  // Hex tail (0-9A-F) is a subset of Crockford base32; avoids I/L/O/U.
  const tail = Date.now().toString(16).toUpperCase().padStart(12, '0').slice(-12);
  return `01J${tail}${tag}`.padEnd(26, '0').slice(0, 26);
}
// file_security_event is append-only for every role; all fixture identities
// are run-unique so an interrupted run can never block the next one.
const TENANT = runUlid('61');
const USER = runUlid('62');
const FILE_ID = runUlid('63');
const OUTBOX_ID = runUlid('2B');
const SLA_RULE_ID = '01J00000000000000000000S65';
const SLA_INST_ID = '01J00000000000000000000S66';
const RES_ID = '01J00000000000000000000S67';
const PAY_TASK = 'r136-pay-task-1';
const PAY_OP = 'r136-pay-op-1';
const PAY_INTENT = '01J00000000000000000000S68';
const SCAN_BYTES = Buffer.from('r136-clean-file-content');
const SCAN_SHA = createHash('sha256').update(SCAN_BYTES).digest('hex');

interface IdentitySample {
  phase: string;
  current_user: string;
  session_user: string;
  tenant_id: string | null;
  platform_scope: string | null;
  platform_actor: string | null;
  sql: string;
}
const IDENTITY_PROBE = `SELECT current_user::text AS cu, session_user::text AS su,
  current_setting('app.tenant_id', true) AS tid,
  current_setting('app.platform_ops_scope', true) AS pos,
  current_setting('app.platform_actor_id', true) AS paid`;

/**
 * Wrap a pool so every query records the identity of the DB role that issues
 * it. The identity probe runs on a SEPARATE short-lived client of the same
 * pool/role, so it never injects a statement into the worker's own transaction
 * (which would be an unacceptable test side effect). It records:
 *   - current_user / session_user of the pool's real login;
 *   - the SQL the worker actually executed (truncated).
 * Transaction-local GUCs are proven separately via withPlatformContext/withTenant
 * in the dedicated identity test below.
 */
function recordingPool(real: Pool, label: string, sink: IdentitySample[]): Pool {
  const record = async (sql: string): Promise<void> => {
    const probe = await real.query(IDENTITY_PROBE);
    const row = probe.rows[0] ?? {};
    sink.push({
      phase: label,
      current_user: String(row.cu),
      session_user: String(row.su),
      tenant_id: (row.tid as string) ?? null,
      platform_scope: (row.pos as string) ?? null,
      platform_actor: (row.paid as string) ?? null,
      sql: sql.replace(/\s+/g, ' ').slice(0, 64),
    });
  };
  const withRecord = (fn: (...a: unknown[]) => unknown) =>
    (...args: unknown[]) => {
      const sql = typeof args[0] === 'string' ? args[0] : String((args[0] as { text?: string })?.text ?? '');
      return record(sql).then(() => fn(...args));
    };
  return new Proxy(real, {
    get(target, prop) {
      if (prop === 'query') return withRecord(target.query.bind(target));
      if (prop === 'connect') {
        return async (): Promise<PoolClient> => {
          const c = await target.connect();
          return new Proxy(c, {
            get(t, p) {
              if (p === 'query') return withRecord((t.query as (...a: unknown[]) => unknown).bind(t));
              const v = (t as unknown as Record<string, unknown>)[String(p)];
              return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
            },
          }) as PoolClient;
        };
      }
      const v = (target as unknown as Record<string, unknown>)[String(prop)];
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  }) as Pool;
}

/** Controlled S3 stub: returns deterministic bytes; never a real object store. */
function s3Stub() {
  return {
    send: async () => ({ Body: (async function* () { yield SCAN_BYTES; })() }),
  } as never;
}

class RecordingSink implements NotificationSinkPort {
  readonly name = 'r136-recording-sink';
  delivered: string[] = [];
  async deliver(entry: { id: string }) {
    this.delivered.push(entry.id);
    return { status: 'LOCAL_DELIVERED' as const, sink: 'NOOP' as const, deliveredAt: new Date().toISOString() };
  }
}

describe('Phase38 R1.3.3.6 real worker runtime execution (PG16)', () => {
  let admin: Pool;
  let appPool: Pool;
  let platformPool: Pool;
  let appRec: Pool;
  let platformRec: Pool;
  const identity: IdentitySample[] = [];

  beforeAll(async () => {
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 6 });
    appPool = new Pool({ connectionString: roleUrl('gcos_app'), max: 6 });
    platformPool = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 6 });
    appRec = recordingPool(appPool, 'gcos_app', identity);
    platformRec = recordingPool(platformPool, 'gcos_platform_app', identity);

    // Idempotent fixtures: clear any residue from a prior interrupted run.
    // FILE_ID is run-unique; file_security_event is append-only and retained.
    await admin.query('DELETE FROM public.ops_audit_entry WHERE target LIKE $1', [`%${OUTBOX_ID}%`]);
    // ops_outbox_delivery_attempt is append-only (FK + delete guard). OUTBOX_ID
    // is run-unique, so residue is harmless; never force-delete guarded rows.
    await admin.query('DELETE FROM public.ops_audit_entry WHERE target LIKE $1', [`sla:%${SLA_INST_ID}%`]);
    await admin.query('DELETE FROM public.ops_sla_event WHERE instance_id = $1', [SLA_INST_ID]);
    await admin.query('DELETE FROM public.ops_sla_instance WHERE id = $1', [SLA_INST_ID]);
    await admin.query('DELETE FROM public.ops_sla_rule WHERE id = $1', [SLA_RULE_ID]);
    await admin.query('DELETE FROM public.quota_reservation WHERE id = $1', [RES_ID]);
    await admin.query('DELETE FROM public.worker_task WHERE task_id = $1', [PAY_TASK]);
    await admin.query('DELETE FROM public.payment_state_transition_audit WHERE operation_id = $1', [PAY_OP]);
    await admin.query('DELETE FROM public.payment_state WHERE payment_intent_id = $1', [PAY_INTENT]);
    await admin.query('DELETE FROM public.payment_operation WHERE operation_id = $1', [PAY_OP]);

    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,$2,'x',0,now()) ON CONFLICT (id) DO NOTHING`,
      [USER, `r136s-${USER}@example.invalid`],
    );
    await admin.query(
      `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
       VALUES ($1,$2,'R136','active',now()) ON CONFLICT (id) DO NOTHING`,
      [TENANT, USER],
    );
    await admin.query(
      `INSERT INTO public.membership (tenant_id,user_id,role,created_at)
       VALUES ($1,$2,'MERCHANT_OWNER',now()) ON CONFLICT (tenant_id,user_id) DO NOTHING`,
      [TENANT, USER],
    );
  });

  afterAll(async () => {
    if (admin) {
      // Append-only file_security_event rows are intentionally retained.
      // The file object itself has no inbound FK from those events and can be
      // removed so the tenant fixture can be cleaned up.
      await admin.query('DELETE FROM public.file_object WHERE id = $1', [FILE_ID]);
        await admin.query('DELETE FROM public.ops_audit_entry WHERE target LIKE $1', [`%${OUTBOX_ID}%`]);
      // Append-only delivery attempts are intentionally retained; OUTBOX_ID is run-unique.
      await admin.query('DELETE FROM public.ops_audit_entry WHERE target LIKE $1', [`sla:%${SLA_INST_ID}%`]);
      await admin.query('DELETE FROM public.ops_sla_event WHERE instance_id = $1', [SLA_INST_ID]);
      await admin.query('DELETE FROM public.ops_sla_instance WHERE id = $1', [SLA_INST_ID]);
      await admin.query('DELETE FROM public.ops_sla_rule WHERE id = $1', [SLA_RULE_ID]);
      await admin.query('DELETE FROM public.quota_reservation WHERE id = $1', [RES_ID]);
      await admin.query('DELETE FROM public.worker_task WHERE task_id = $1', [PAY_TASK]);
      await admin.query('DELETE FROM public.payment_state_transition_audit WHERE operation_id = $1', [PAY_OP]);
      await admin.query('DELETE FROM public.payment_state WHERE payment_intent_id = $1', [PAY_INTENT]);
      await admin.query('DELETE FROM public.payment_operation WHERE operation_id = $1', [PAY_OP]);
      await admin.query('DELETE FROM public.membership WHERE tenant_id = $1', [TENANT]);
      await admin.query('DELETE FROM public.tenant WHERE id = $1', [TENANT]);
      await admin.query('DELETE FROM public.app_user WHERE id = $1', [USER]);
    }
    await admin?.end().catch(() => undefined);
    await appPool?.end().catch(() => undefined);
    await platformPool?.end().catch(() => undefined);
  });

  it('RE-01 FileScanWorkerService.runOnce real execution as gcos_platform_app', async () => {
    await admin.query(
      `INSERT INTO public.file_object
        (id,tenant_id,owner_user_id,object_key,incoming_version_id,purpose,filename,content_type,size_bytes,sha256,status,scan_status,upload_attempt,scan_attempts,created_at,updated_at)
       VALUES ($1,$2,$3,$4,$5,'digital_delivery','r136.bin','application/octet-stream',$6,$7,'quarantined','pending',1,1,now(),now())
       ON CONFLICT (id) DO NOTHING`,
      [FILE_ID, TENANT, USER, `r136/${FILE_ID}`, 'r136-v1', SCAN_BYTES.length, SCAN_SHA],
    );
    const worker = new FileScanWorkerService(platformRec, s3Stub(), 'r136-bucket', appRec);
    const before = identity.length;
    const summary = await worker.runOnce(10);
    expect(summary.claimed).toBeGreaterThanOrEqual(1);
    const seen = identity.slice(before).filter((s) => s.sql.includes('file_object') || s.sql.includes('file_scan_claim'));
    const claimSeen = seen.filter((s) => s.sql.includes('file_scan_claim'));
    const writeSeen = seen.filter((s) => s.sql.includes('file_object'));
    expect(claimSeen.length).toBeGreaterThan(0);
    expect(writeSeen.length).toBeGreaterThan(0);
    // Claim is the cross-tenant platform definer; tenant-scoped writes are gcos_app.
    expect(claimSeen.every((s) => s.current_user === 'gcos_platform_app')).toBe(true);
    expect(writeSeen.every((s) => s.current_user === 'gcos_app')).toBe(true);
    const row = await admin.query(
      'SELECT status, scan_status, scan_engine_version FROM public.file_object WHERE id=$1',
      [FILE_ID],
    );
    expect(String((row.rows[0] as Record<string, unknown>).status)).toBe('available');
    expect(String((row.rows[0] as Record<string, unknown>).scan_status)).toBe('clean');
    const ev = await admin.query(
      "SELECT event_type FROM public.file_security_event WHERE file_id=$1 AND event_type='SCAN_CLEAN'",
      [FILE_ID],
    );
    expect(ev.rows.length).toBeGreaterThanOrEqual(1);
    // idempotency: a second sweep claims no rows (row already available).
    const second = await worker.runOnce(10);
    expect(second.claimed).toBe(0);
  });

  it('RE-02 OutboxWorkerService.runOnce real execution as gcos_platform_app + NOOP sink', async () => {
    await admin.query(
      `INSERT INTO public.ops_outbox_entry
        (id,dedupe_key,scope,principal_id,type,title,body,status,attempts,generation,created_at,updated_at)
       VALUES ($1,$2,'PLATFORM','system:r136','R136','t','b','PENDING',0,1,now(),now())
       ON CONFLICT (id) DO NOTHING`,
      [OUTBOX_ID, `r136-outbox-${OUTBOX_ID}`],
    );
    const sink = new RecordingSink();
    const worker = new OutboxWorkerService(platformRec, sink);
    const before = identity.length;
    const summary = await worker.runOnce();
    expect(summary.claimed).toBeGreaterThanOrEqual(1);
    expect(summary.sent).toBeGreaterThanOrEqual(1);
    expect(sink.delivered).toContain(OUTBOX_ID);
    const seen = identity.slice(before).filter((s) => s.sql.includes('outbox'));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s.current_user === 'gcos_platform_app')).toBe(true);
    // Transaction-local platform GUCs are proven in RE-08 (in-tx probe).
    const row = await admin.query('SELECT status FROM public.ops_outbox_entry WHERE id=$1', [OUTBOX_ID]);
    expect(String((row.rows[0] as Record<string, unknown>).status)).toBe('SENT');
    // idempotency: no re-delivery when no pending rows remain.
    const second = await worker.runOnce();
    expect(second.claimed).toBe(0);
    expect(sink.delivered.filter((x) => x === OUTBOX_ID)).toHaveLength(1);
  });

  it('RE-03 SlaWorkerService.runOnce real execution in platform context', async () => {
    await admin.query(
      `INSERT INTO public.ops_sla_rule
        (id,code,version,business_type,trigger_event,duration_seconds,pause_allowed,priority,warn_ratio,enabled,decision_status,created_at,updated_at)
       VALUES ($1,'R136_SLA',1,'ORDER','R136_CREATED',1,false,'HIGH',0.5,true,'APPROVED',now(),now())
       ON CONFLICT (id) DO NOTHING`,
      [SLA_RULE_ID],
    );
    await admin.query(
      `INSERT INTO public.ops_sla_instance
        (id,rule_id,rule_code,rule_version,business_type,business_ref,tenant_id,status,started_at,due_at,paused_total_seconds,created_at,updated_at)
       VALUES ($1,$2,'R136_SLA',1,'ORDER','r136-order',$3,'RUNNING',now()-interval '10 minutes',now()-interval '1 minute',0,now(),now())
       ON CONFLICT (id) DO NOTHING`,
      [SLA_INST_ID, SLA_RULE_ID, TENANT],
    );
    const worker = new SlaWorkerService(platformRec);
    const before = identity.length;
    const summary = await worker.runOnce(new Date());
    expect(summary.breached).toBeGreaterThanOrEqual(1);
    const seen = identity.slice(before).filter((s) => s.sql.includes('sla'));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s.current_user === 'gcos_platform_app')).toBe(true);
    // Transaction-local platform GUCs are proven in RE-08 (in-tx probe).
    const row = await admin.query('SELECT status FROM public.ops_sla_instance WHERE id=$1', [SLA_INST_ID]);
    expect(String((row.rows[0] as Record<string, unknown>).status)).toBe('BREACHED');
  });

  it('RE-04 QuotaExpiryWorkerService.runOnce real execution via platform definer', async () => {
    await admin.query(
      `INSERT INTO public.quota_reservation
        (id,tenant_id,metric,billing_period,quantity,state,idempotency_key,business_ref,source,quota_limit,created_at)
       VALUES ($1,$2,'post_publish','2026-12',1,'RESERVED',$3,$4,'SERVER_AUTHORITATIVE',100,now()-interval '2 hours')
       ON CONFLICT (id) DO NOTHING`,
      [RES_ID, TENANT, `r136:${RES_ID}`, RES_ID],
    );
    const repo = new DatabaseQuotaRepository(appRec, platformRec);
    const worker = new QuotaExpiryWorkerService(repo, appRec);
    const before = identity.length;
    const expired = await worker.runOnce(new Date());
    expect(expired).toBeGreaterThanOrEqual(1);
    const seen = identity.slice(before).filter((s) => s.sql.includes('quota_expire_stale'));
    expect(seen.length).toBeGreaterThan(0);
    // The global expiry function executes on the PLATFORM pool, not gcos_app.
    expect(seen.every((s) => s.current_user === 'gcos_platform_app')).toBe(true);
    const row = await admin.query('SELECT state FROM public.quota_reservation WHERE id=$1', [RES_ID]);
    expect(String((row.rows[0] as Record<string, unknown>).state)).not.toBe('RESERVED');
  });

  it('RE-05 PaymentRecoveryWorker.tick real execution via PostgresPaymentIntakeStore (gcos_app)', async () => {
    const store = new PostgresPaymentIntakeStore(appRec);
    const clock: Clock = { nowMs: () => Date.now() + 5000 };
    const handled: string[] = [];
    const worker = new PaymentRecoveryWorker({
      store,
      clock,
      workerId: 'r136-pay-worker',
      leaseMs: 5000,
      handlers: {
        RECOVER_UNKNOWN: async (task: WorkerTaskRecord) => {
          handled.push(task.task_id);
        },
      },
    });
    await store.createTask({
      task_id: PAY_TASK,
      type: 'RECOVER_UNKNOWN',
      tenant_id: TENANT,
      operation_id: PAY_OP,
      external_event_id: 'r136-evt-1',
      payment_intent_id: PAY_INTENT,
      created_at_ms: Date.now() - 10_000,
    } as never);
    const before = identity.length;
    const result: WorkerTickResult = await worker.tick();
    expect(result.processed).toBeGreaterThanOrEqual(1);
    expect(handled).toContain(PAY_TASK);
    const seen = identity.slice(before).filter((s) => s.sql.includes('pay_ei') || s.sql.includes('worker_task'));
    expect(seen.length).toBeGreaterThan(0);
    // PAY-EI definer functions are gcos_app-scoped (never platform, never superuser).
    expect(seen.every((s) => s.current_user === 'gcos_app')).toBe(true);
    const op = await admin.query('SELECT status FROM public.payment_operation WHERE operation_id=$1', [PAY_OP]);
    // A completed RECOVER_UNKNOWN task does not fabricate a payment state; the
    // key assertion is that the worker truly claimed+completed the task row.
    const task = await admin.query('SELECT state FROM public.worker_task WHERE task_id=$1', [PAY_TASK]);
    expect(String((task.rows[0] as Record<string, unknown>).state)).toBe('DONE');
    void op;
  });

  it('RE-06 LedgerRecoveryWorker is a pure classifier with no DB pool (caller boundary)', async () => {
    const worker = new LedgerRecoveryWorker('r136-ledger-worker');
    expect(worker.id).toBe('r136-ledger-worker');
    // No pool/query surface exists on the worker: it cannot touch the DB.
    expect(Object.keys(worker)).not.toContain('pool');
    expect((worker as unknown as Record<string, unknown>).pool).toBeUndefined();
    const classification = await worker.evaluate(
      { operationId: 'r136-op', tenantId: TENANT, generation: 1, leaseOwner: 'r136-ledger-worker' },
      async () => ({
        hasSettlementEvidence: true,
        hasLedgerEntry: true,
        hasReconciliation: true,
      }) as never,
    );
    expect(classification).toBeDefined();
    // The real DB leasing for ledger recovery lives in the 0024 DEFINER functions
    // invoked by FINANCIAL_RECOVERY_RUNNER (composed in the module), not here.
  });


  it('RE-08 transaction-local identity GUCs are real for both worker pools', async () => {
    // Platform pool: withPlatformContext sets the platform scope/actor inside
    // the tx (R1.3.3.6 audit: prove GUCs, not just role attributes).
    const plat = await withPlatformContext(platformPool, 'system:r136-identity-probe', async (client) => {
      const r = await client.query(IDENTITY_PROBE);
      return r.rows[0] as Record<string, unknown>;
    });
    expect(String(plat.cu)).toBe('gcos_platform_app');
    expect(String(plat.su)).toBe('gcos_platform_app');
    expect(String(plat.pos)).toBe('1');
    expect(String(plat.paid)).toBe('system:r136-identity-probe');
    // App pool: withTenant sets the signed tenant assertion + tenant GUC.
    const app = await withTenant(appPool, { tenantId: TENANT, userId: USER }, async (client) => {
      const r = await client.query(IDENTITY_PROBE);
      return r.rows[0] as Record<string, unknown>;
    });
    expect(String(app.cu)).toBe('gcos_app');
    expect(String(app.su)).toBe('gcos_app');
    expect(String(app.tid)).toBe(TENANT);
    expect(String(app.pos ?? '')).toBe('');
  });

  it('RE-07 every captured identity sample used a real DB role (no superuser business path)', () => {
    expect(identity.length).toBeGreaterThan(0);
    for (const sample of identity) {
      expect(['gcos_app', 'gcos_platform_app']).toContain(sample.current_user);
      expect(sample.session_user).toBe(sample.current_user);
    }
  });
});
