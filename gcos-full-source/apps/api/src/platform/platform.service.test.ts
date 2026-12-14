import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  ListObjectVersionsCommand,
} from '@aws-sdk/client-s3';
import { Job, Worker as BullWorker } from 'bullmq';
import { PlatformService } from './platform.service';
import { AuthService } from '../auth/auth.service';
import { StoreService } from '../store/store.service';
import { ProductService } from '../product/product.service';
import { FileService } from '../files/file.service';
import { ScanQueueService } from '../files/scan-queue';
import { OrderService } from '../order/order.service';
import { SessionGuard, SESSION_COOKIE } from '../auth/session.guard';
import { loadTestDbConfig } from '../db/test-db.config';
import { hashPassword } from '../auth/crypto';
import { FILE_SCAN_QUEUE, type FileScanJobData, newUlid } from '@gcos/shared';
import { processScanJob, type ScanContext } from '@gcos/scan-core';
import type { CreateStoreDto } from '../store/store.dto';
import type { CreateProductDto } from '../product/product.dto';

/**
 * MVP-04.1 platform admin — REAL PostgreSQL permission & isolation tests.
 * Requires RUN_DB_TESTS=1 RUN_S3_TESTS=1 RUN_SCAN_TESTS=1.
 * Uses gcos_test with the real gcos_app role (NOSUPERUSER NOBYPASSRLS).
 */
const gate =
  process.env.RUN_DB_TESTS === '1' &&
  process.env.RUN_S3_TESTS === '1' &&
  process.env.RUN_SCAN_TESTS === '1';
const describeP = gate ? describe : describe.skip;

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const CLEAN = Buffer.from('GCOS MVP04 platform clean deliverable payload.');

interface DashData {
  payment_mode: string;
  merchant_total: number;
  [k: string]: unknown;
}
interface StatusResult {
  to: string;
  audit_id: string;
  [k: string]: unknown;
}
interface AuditEntry {
  action_type: string;
  actor_user_id: string;
  actor_role: string;
  reason: string | null;
  result: string;
  target_id: string | null;
  created_at: string;
  [k: string]: unknown;
}
interface MerchantEntry {
  [k: string]: unknown;
}

interface PlatformUser {
  userId: string;
  email: string;
  role: 'PLATFORM_OWNER' | 'PLATFORM_ADMIN' | 'PLATFORM_SUPPORT' | 'PLATFORM_VIEWER';
  token: string;
  tokenHash: string;
}

describeP('Platform admin permission & isolation (real PG, RLS gcos_app)', () => {
  let pool: Pool;
  let admin: Pool;
  let s3: S3Client;
  let bucket: string;
  let platform: PlatformService;
  let auth: AuthService;
  let stores: StoreService;
  let products: ProductService;
  let files: FileService;
  let orders: OrderService;
  let worker: BullWorker<FileScanJobData, Record<string, unknown>>;
  let ctx: ScanContext;
  let devAdmin: Pool; // READ-ONLY gcos_dev pollution sentinel; no writes, not a cleanup pool
  const devFingerprint: Record<string, number> = {};
  const createdKeys: string[] = [];
  const users: PlatformUser[] = [];

  beforeAll(async () => {
    const testDb = loadTestDbConfig();
    pool = new Pool({ connectionString: testDb.appConnectionString, max: 8 });
    admin = new Pool({ connectionString: testDb.adminConnectionString, max: 4 });

    // devAdmin: READ-ONLY gcos_dev pollution sentinel. Used ONLY for SELECT
    // fingerprint comparisons in beforeAll/afterAll. It is NOT a cleanup pool,
    // is NOT part of App/Admin same-target validation, and is NEVER used for
    // INSERT/UPDATE/DELETE/TRUNCATE or any other write operation.
    const devUser = encodeURIComponent(process.env.POSTGRES_USER ?? 'gcos');
    const devPass = encodeURIComponent(process.env.POSTGRES_PASSWORD ?? 'gcos_dev_only');
    const devHost = process.env.POSTGRES_HOST ?? '127.0.0.1';
    const devPort = process.env.POSTGRES_PORT ?? '5432';
    devAdmin = new Pool({
      connectionString: `postgresql://${devUser}:${devPass}@${devHost}:${devPort}/gcos_dev`,
      max: 2,
    });
    bucket = process.env.MINIO_BUCKET ?? 'gcos-private';
    s3 = new S3Client({
      endpoint: `http://${process.env.MINIO_ENDPOINT ?? '127.0.0.1'}:${process.env.MINIO_PORT ?? '9000'}`,
      region: 'us-east-1',
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.MINIO_ROOT_USER ?? 'gcosminio',
        secretAccessKey: process.env.MINIO_ROOT_PASSWORD ?? 'gcos_minio_dev_only',
      },
    });
    platform = new PlatformService(pool);
    auth = new AuthService(pool);
    stores = new StoreService(pool);
    files = new FileService(pool, s3, bucket, new ScanQueueService());
    products = new ProductService(pool, files, {
      check: async () => ({ category: null, status: 'allowed', policyVersion: 'test' }),
    } as never);
    orders = new OrderService(pool, s3, bucket);
    ctx = { pool, s3, bucket };
    worker = new BullWorker<FileScanJobData, Record<string, unknown>>(
      FILE_SCAN_QUEUE,
      async (job: Job<FileScanJobData>) =>
        ({ jobId: job.id, ...(await processScanJob(ctx, job.data)) }) as Record<string, unknown>,
      {
        connection: {
          host: process.env.REDIS_HOST ?? 'localhost',
          port: Number(process.env.REDIS_PORT ?? '6379'),
          maxRetriesPerRequest: null,
        },
        concurrency: 2,
      },
    );

    // Create one platform user per role. app_user + platform_role via admin.
    for (const role of [
      'PLATFORM_VIEWER',
      'PLATFORM_SUPPORT',
      'PLATFORM_ADMIN',
      'PLATFORM_OWNER',
    ] as const) {
      const email = `plat-${role.toLowerCase()}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;
      const userId = newUlid();
      await admin.query(`INSERT INTO app_user (id, email, password_hash) VALUES ($1,$2,$3)`, [
        userId,
        email,
        await hashPassword('PlatPass!2026'),
      ]);
      await admin.query(
        `INSERT INTO platform_role (user_id, role, display_name) VALUES ($1,$2,$3)`,
        [userId, role, role],
      );
      const login = await platform.login(email, 'PlatPass!2026');
      users.push({
        userId,
        email,
        role,
        token: login.token,
        tokenHash: PlatformService.tokenHashFromCookie(login.token),
      });
    }

    // ---- PART 1 evidence: prove which DB / role the business pool really uses.
    const id = await pool.query(
      `SELECT current_database() AS db, current_user AS cur, session_user AS su,
              current_setting('role') AS role_setting,
              current_setting('is_superuser') AS super_setting`,
    );
    console.log('[MVP04.1 DB IDENTITY]', JSON.stringify(id.rows[0]));
    expect(id.rows[0].db).toBe('gcos_test');
    expect(id.rows[0].cur).toBe('gcos_app');
    expect(id.rows[0].su).toBe('gcos_app');
    expect(id.rows[0].super_setting).toBe('off');
    const roleAttr = await admin.query(
      `SELECT rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname='gcos_app'`,
    );
    console.log('[MVP04.1 APP ROLE ATTRS]', JSON.stringify(roleAttr.rows[0]));
    expect(roleAttr.rows[0].rolsuper).toBe(false);
    expect(roleAttr.rows[0].rolbypassrls).toBe(false);

    // Baseline fingerprint of gcos_dev so afterAll can prove no pollution.
    for (const t of [
      'platform_role',
      'platform_session',
      'platform_audit_log',
      'app_user',
      'tenant',
    ]) {
      const r = await devAdmin.query(`SELECT count(*)::int AS n FROM ${t}`);
      devFingerprint[t] = r.rows[0].n;
    }
    console.log('[MVP04.1 gcos_dev BASELINE]', JSON.stringify(devFingerprint));
  });

  afterAll(async () => {
    await worker.close();
    for (const key of createdKeys) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
    }
    for (const prefix of ['tenants/', 'gcos-verify/']) {
      const listed = await s3
        .send(new ListObjectVersionsCommand({ Bucket: bucket, Prefix: prefix }))
        .catch(() => null);
      for (const v of listed?.Versions ?? []) {
        await s3
          .send(new DeleteObjectCommand({ Bucket: bucket, Key: v.Key!, VersionId: v.VersionId }))
          .catch(() => undefined);
      }
    }
    await admin.query(
      'TRUNCATE platform_session, platform_audit_log, platform_role, delivery_entitlement, order_access, order_item, customer_order, scan_result, product, file_object, store, merchant_profile, membership, tenant, app_session, app_user RESTART IDENTITY CASCADE',
    );

    // ---- PART 1 evidence: gcos_dev must remain untouched by these tests.
    const after: Record<string, number> = {};
    for (const t of Object.keys(devFingerprint)) {
      const r = await devAdmin.query(`SELECT count(*)::int AS n FROM ${t}`);
      after[t] = r.rows[0].n;
    }
    console.log('[MVP04.1 gcos_dev AFTER]', JSON.stringify(after));
    expect(after).toEqual(devFingerprint);

    await pool.end();
    await admin.end();
    await devAdmin.end();
  });

  const byRole = (r: PlatformUser['role']) => users.find((u) => u.role === r)!;

  /* ============ AUTHENTICATION / IDENTITY ISOLATION ============ */

  it('01 a normal merchant cannot log in to the platform (no platform role)', async () => {
    const email = `merchant-only-${Date.now()}@test.local`;
    await auth.register(email, 'MerchantPass!1', 'Merchant Only');
    await expect(platform.login(email, 'MerchantPass!1')).rejects.toMatchObject({ status: 401 });
  });

  it('02 platform role is independent from merchant membership', async () => {
    const owner = byRole('PLATFORM_OWNER');
    const row = await admin.query(`SELECT 1 FROM membership WHERE user_id=$1`, [owner.userId]);
    expect(row.rowCount).toBe(0); // platform owner has NO merchant membership
    const me = await admin.query(`SELECT role FROM platform_role WHERE user_id=$1`, [owner.userId]);
    expect(me.rows[0].role).toBe('PLATFORM_OWNER');
  });

  it('03 forged role/email in login body cannot elevate (DTO rejects extras at HTTP layer)', async () => {
    // Service only accepts (email, password); there is no role parameter to inject.
    const viewer = byRole('PLATFORM_VIEWER');
    const login = await platform.login(viewer.email, 'PlatPass!2026');
    expect(login.view.role).toBe('PLATFORM_VIEWER');
    expect(login.view.permissions).not.toContain('platform:merchant:suspend');
    expect(login.view.permissions).not.toContain('platform:audit:read');
  });

  it('04 invalid / forged token_hash resolves no session', async () => {
    const forged = 'f'.repeat(64);
    const r = await pool.query(`SELECT * FROM gcos_platform_resolve_session($1)`, [forged]);
    expect(r.rowCount).toBe(0);
    await expect(
      pool.query(`SELECT gcos_platform_require($1,'platform:dashboard:read')`, [forged]),
    ).rejects.toThrow();
  });

  /* ============ RBAC PERMISSION MATRIX ============ */

  it('05 every role can read dashboard (least base permission)', async () => {
    for (const u of users) {
      const d: DashData = (await platform.dashboard(u.tokenHash)) as DashData;
      expect(d.payment_mode).toBe('MOCK_PAYMENT');
      expect(typeof d.merchant_total).toBe('number');
    }
  });

  it('06 VIEWER cannot suspend a merchant (DB function raises)', async () => {
    const viewer = byRole('PLATFORM_VIEWER');
    const tenantId = newUlid();
    await admin.query(`INSERT INTO tenant (id, owner_user_id, name) VALUES ($1,$2,$3)`, [
      tenantId,
      byRole('PLATFORM_OWNER').userId,
      'T',
    ]);
    await expect(
      platform.setTenantStatus(viewer.tokenHash, tenantId, 'suspended', 'reason forbidden test'),
    ).rejects.toThrow();
  });

  it('07 SUPPORT can suspend but CANNOT read audit log', async () => {
    const support = byRole('PLATFORM_SUPPORT');
    const tenantId = newUlid();
    await admin.query(`INSERT INTO tenant (id, owner_user_id, name) VALUES ($1,$2,$3)`, [
      tenantId,
      byRole('PLATFORM_OWNER').userId,
      'T',
    ]);
    const res = (await platform.setTenantStatus(
      support.tokenHash,
      tenantId,
      'suspended',
      'support suspend test',
    )) as StatusResult;
    expect(res.to).toBe('suspended');
    expect(res.audit_id).toBeTruthy();
    await expect(platform.audit(support.tokenHash, 50)).rejects.toThrow();
  });

  it('08 OWNER can read audit log and sees the recorded operation', async () => {
    const owner = byRole('PLATFORM_OWNER');
    const list = (await platform.audit(owner.tokenHash, 100)) as AuditEntry[];
    expect(Array.isArray(list)).toBe(true);
    expect(list.some((a) => a.action_type === 'MERCHANT_STATUS_CHANGE')).toBe(true);
  });

  it('09 ADMIN can read audit log; status change requires a reason', async () => {
    const adminUser = byRole('PLATFORM_ADMIN');
    expect(Array.isArray(await platform.audit(adminUser.tokenHash, 50))).toBe(true);
    const tenantId = newUlid();
    await admin.query(`INSERT INTO tenant (id, owner_user_id, name) VALUES ($1,$2,$3)`, [
      tenantId,
      adminUser.userId,
      'T',
    ]);
    await expect(
      platform.setTenantStatus(adminUser.tokenHash, tenantId, 'suspended', 'x'),
    ).rejects.toThrow();
  });

  /* ============ AUDIT IMMUTABILITY / TABLE PRIVILEGES ============ */

  it('10 gcos_app has NO direct read/write on platform base tables', async () => {
    await expect(pool.query(`SELECT * FROM platform_role`)).rejects.toThrow(/permission denied/);
    await expect(pool.query(`SELECT * FROM platform_session`)).rejects.toThrow(/permission denied/);
    await expect(pool.query(`DELETE FROM platform_audit_log`)).rejects.toThrow(/permission denied/);
    await expect(pool.query(`UPDATE platform_audit_log SET result='forged'`)).rejects.toThrow(
      /permission denied/,
    );
  });

  it('11 audit records never contain password/token/credential fields', async () => {
    const owner = byRole('PLATFORM_OWNER');
    const list = (await platform.audit(owner.tokenHash, 100)) as AuditEntry[];
    const blob = JSON.stringify(list).toLowerCase();
    expect(blob).not.toMatch(/password|token_hash|access_token|scrypt\$/);
  });

  /* ============ CROSS-TENANT READ ============ */

  it('12 platform sees ALL tenants (cross-tenant), merchants list is global', async () => {
    const owner = byRole('PLATFORM_OWNER');
    const d = (await platform.dashboard(owner.tokenHash)) as DashData;
    expect(d.merchant_total).toBeGreaterThanOrEqual(4); // 3 test tenants + pre-existing
    const list = (await platform.merchants(owner.tokenHash, '')) as MerchantEntry[];
    expect(Array.isArray(list)).toBe(true);
    expect(list.length).toBeGreaterThanOrEqual(3);
  });

  /* ============ SUSPEND SEMANTICS ============ */

  let shop: {
    tenantId: string;
    userId: string;
    slug: string;
    productId: string;
    orderNo: string;
    buyerToken: string;
    fileId: string;
  } | null = null;

  it('13 setup: build a paid order with clean deliverable', async () => {
    const email = `paid-shop-${Date.now()}@test.local`;
    const reg = await auth.register(email, 'Passw0rd!1', 'Paid Shop');
    const store = await stores.create(reg.view.user_id, reg.view.tenant_id, {
      name: 'Paid Store',
      slug: `paid-${Date.now()}`,
      isPublic: true,
    } as CreateStoreDto);
    const intent = await files.createUploadIntent(reg.view.user_id, reg.view.tenant_id, {
      filename: 'd.txt',
      contentType: 'text/plain',
      sizeBytes: CLEAN.length,
      purpose: 'digital_delivery',
    });
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: intent.file.object_key,
        Body: CLEAN,
        ContentType: 'text/plain',
      }),
    );
    createdKeys.push(intent.file.object_key);
    await files.confirmUpload(reg.view.user_id, reg.view.tenant_id, intent.file.id, {
      sizeBytes: CLEAN.length,
      contentType: 'text/plain',
    });
    const start = Date.now();
    while (Date.now() - start < 20000) {
      const r = await admin.query(`SELECT status, scan_status FROM file_object WHERE id=$1`, [
        intent.file.id,
      ]);
      if (r.rows[0]?.status === 'available' && r.rows[0]?.scan_status === 'clean') break;
      await new Promise((r) => setTimeout(r, 150));
    }
    const p = await products.create(reg.view.user_id, reg.view.tenant_id, {
      storeId: store.id,
      name: 'Paid Product',
      amountMinor: 500,
      pricingCurrency: 'USD',
      type: 'digital',
      digitalFileId: intent.file.id,
      status: 'active',
    } as CreateProductDto);
    const order = await orders.createOrder({
      storeSlug: store.slug,
      productId: p.id,
      buyerEmail: 'buyer@example.com',
    });
    await orders.mockPay(order.order_no, { accessToken: order.access_token });
    shop = {
      tenantId: reg.view.tenant_id,
      userId: reg.view.user_id,
      slug: store.slug,
      productId: p.id,
      orderNo: order.order_no,
      buyerToken: order.access_token,
      fileId: intent.file.id,
    };
    expect(shop.orderNo).toBeTruthy();
  });

  it('14 after suspend: merchant session/API is rejected', async () => {
    const owner = byRole('PLATFORM_OWNER');
    await platform.setTenantStatus(
      owner.tokenHash,
      shop!.tenantId,
      'suspended',
      'policy violation suspend test',
    );
    // Merchant login is blocked for suspended tenants.
    const emailRow = await admin.query(`SELECT email FROM app_user WHERE id=$1`, [shop!.userId]);
    await expect(auth.login(emailRow.rows[0].email, 'Passw0rd!1')).rejects.toMatchObject({
      status: 401,
    });
  });

  it('15 after suspend: public storefront and new orders are blocked', async () => {
    await expect(orders.getPublicStore(shop!.slug)).rejects.toThrow();
    await expect(
      orders.createOrder({
        storeSlug: shop!.slug,
        productId: shop!.productId,
        buyerEmail: 'x@example.com',
      }),
    ).rejects.toThrow();
  });

  it('16 after suspend: PAID buyer can STILL download (delivery right preserved)', async () => {
    const dl = await orders.getBuyerDownload(shop!.orderNo, { accessToken: shop!.buyerToken });
    expect(dl.sha256).toBe(sha(CLEAN));
    expect(dl.download_url).toContain('versionId=');
  });

  it('17 after restore: merchant can log in again', async () => {
    const owner = byRole('PLATFORM_OWNER');
    await platform.setTenantStatus(
      owner.tokenHash,
      shop!.tenantId,
      'active',
      'appeal approved restore test',
    );
    const emailRow = await admin.query(`SELECT email FROM app_user WHERE id=$1`, [shop!.userId]);
    const login = await auth.login(emailRow.rows[0].email, 'Passw0rd!1');
    expect(login.view.tenant_id).toBe(shop!.tenantId);
  });

  it('18 status changes are audited with actor + reason + result', async () => {
    const owner = byRole('PLATFORM_OWNER');
    const list = (await platform.audit(owner.tokenHash, 100)) as AuditEntry[];
    const entries = list.filter((a) => a.target_id === shop!.tenantId);
    expect(entries.length).toBeGreaterThanOrEqual(2);
    for (const e of entries) {
      expect(e.actor_user_id).toBe(owner.userId);
      expect(e.actor_role).toBe('PLATFORM_OWNER');
      expect(e.action_type).toBe('MERCHANT_STATUS_CHANGE');
      expect(e.reason).toBeTruthy();
      const result = JSON.parse(e.result);
      expect(result).toHaveProperty('from');
      expect(result).toHaveProperty('to');
    }
  });

  /* ===== PART 2: FULL RBAC MATRIX — every role gets allow AND deny asserts ===== */

  it('19 VIEWER: read allowed, audit / suspend / role-manage all denied', async () => {
    const v = byRole('PLATFORM_VIEWER');
    // allow: platform read
    expect(Array.isArray(await platform.merchants(v.tokenHash, ''))).toBe(true);
    expect(((await platform.dashboard(v.tokenHash)) as DashData).payment_mode).toBe('MOCK_PAYMENT');
    // deny: audit
    await expect(platform.audit(v.tokenHash, 50)).rejects.toThrow();
    // deny: suspend (direct DB function)
    const tid = newUlid();
    await admin.query(`INSERT INTO tenant (id, owner_user_id, name) VALUES ($1,$2,$3)`, [
      tid,
      v.userId,
      'V',
    ]);
    await expect(
      platform.setTenantStatus(v.tokenHash, tid, 'suspended', 'viewer deny test'),
    ).rejects.toThrow();
    // deny: no role-management permission bit
    const login = await platform.login(v.email, 'PlatPass!2026');
    expect(login.view.permissions).not.toContain('platform:role:manage');
  });

  it('20 SUPPORT: read + suspend/restore allowed, audit / role-manage denied', async () => {
    const s = byRole('PLATFORM_SUPPORT');
    expect(Array.isArray(await platform.merchants(s.tokenHash, ''))).toBe(true);
    const tid = newUlid();
    await admin.query(`INSERT INTO tenant (id, owner_user_id, name) VALUES ($1,$2,$3)`, [
      tid,
      s.userId,
      'S',
    ]);
    const sus = (await platform.setTenantStatus(
      s.tokenHash,
      tid,
      'suspended',
      'support matrix suspend',
    )) as StatusResult;
    expect(sus.to).toBe('suspended');
    const res = (await platform.setTenantStatus(
      s.tokenHash,
      tid,
      'active',
      'support matrix restore',
    )) as StatusResult;
    expect(res.to).toBe('active');
    await expect(platform.audit(s.tokenHash, 50)).rejects.toThrow();
    const login = await platform.login(s.email, 'PlatPass!2026');
    expect(login.view.permissions).not.toContain('platform:role:manage');
  });

  it('21 ADMIN: read + suspend/restore + audit allowed, role-manage denied', async () => {
    const a = byRole('PLATFORM_ADMIN');
    expect(Array.isArray(await platform.merchants(a.tokenHash, ''))).toBe(true);
    expect(Array.isArray(await platform.audit(a.tokenHash, 50))).toBe(true);
    const tid = newUlid();
    await admin.query(`INSERT INTO tenant (id, owner_user_id, name) VALUES ($1,$2,$3)`, [
      tid,
      a.userId,
      'A',
    ]);
    const sus = (await platform.setTenantStatus(
      a.tokenHash,
      tid,
      'suspended',
      'admin matrix suspend',
    )) as StatusResult;
    expect(sus.to).toBe('suspended');
    const res = (await platform.setTenantStatus(
      a.tokenHash,
      tid,
      'active',
      'admin matrix restore',
    )) as StatusResult;
    expect(res.to).toBe('active');
    const login = await platform.login(a.email, 'PlatPass!2026');
    expect(login.view.permissions).not.toContain('platform:role:manage');
  });

  it('22 OWNER: all allowed incl. audit + role-manage permission bit', async () => {
    const o = byRole('PLATFORM_OWNER');
    expect(Array.isArray(await platform.merchants(o.tokenHash, ''))).toBe(true);
    expect(Array.isArray(await platform.audit(o.tokenHash, 50))).toBe(true);
    const login = await platform.login(o.email, 'PlatPass!2026');
    expect(login.view.permissions).toContain('platform:role:manage');
    expect(login.view.permissions).toContain('platform:merchant:suspend');
    expect(login.view.permissions).toContain('platform:audit:read');
  });

  it('23 audit log is restricted to OWNER/ADMIN (VIEWER + SUPPORT denied)', async () => {
    await expect(platform.audit(byRole('PLATFORM_VIEWER').tokenHash, 50)).rejects.toThrow();
    await expect(platform.audit(byRole('PLATFORM_SUPPORT').tokenHash, 50)).rejects.toThrow();
    expect(Array.isArray(await platform.audit(byRole('PLATFORM_ADMIN').tokenHash, 50))).toBe(true);
    expect(Array.isArray(await platform.audit(byRole('PLATFORM_OWNER').tokenHash, 50))).toBe(true);
  });

  /* ===== PART 3: DEFENSE-IN-DEPTH / SECURITY DEFINER ===== */

  it('24 gcos_app has ZERO direct table privilege on all platform base tables', async () => {
    for (const table of ['platform_role', 'platform_session', 'platform_audit_log']) {
      for (const op of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        const r = await pool.query(`SELECT has_table_privilege(current_user, $1, $2) AS allowed`, [
          `public.${table}`,
          op,
        ]);
        expect(r.rows[0].allowed).toBe(false);
      }
    }
  });

  it('25 DEFiner functions: fixed search_path, SECURITY DEFINER, no PUBLIC execute', async () => {
    // The owner lifecycle functions (0009) are intentionally NOT executable by
    // gcos_app — they are ops-only and verified separately in the bootstrap
    // suite (G2). Exclude them from the app-facing function surface here.
    const r = await admin.query(`
      SELECT p.proname, p.prosecdef, p.proconfig, p.proacl
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname='public' AND p.proname LIKE 'gcos_platform_%'
         AND p.proname NOT LIKE 'gcos_platform_owner_%'`);
    expect(r.rowCount).toBeGreaterThan(5);
    for (const f of r.rows) {
      expect(String(f.proconfig)).toContain('search_path=public');
      const acl = toAcl(f.proacl);
      expect(acl.some((e) => e.startsWith('=') && e.includes('X'))).toBe(false);
      expect(acl.some((e) => e.startsWith('gcos_app=') && e.includes('X'))).toBe(true);
      // Only the pure IMMUTABLE permission mapper is not SECURITY DEFINER.
      if (f.proname !== 'gcos_platform_role_permissions') expect(f.prosecdef).toBe(true);
    }
  });

  it('26 revoked / forged / expired sessions cannot call SECURITY DEFINER functions', async () => {
    // forged
    await expect(
      pool.query(`SELECT * FROM gcos_platform_resolve_session($1)`, ['f'.repeat(64)]),
    ).resolves.toMatchObject({ rowCount: 0 });
    await expect(
      pool.query(`SELECT gcos_platform_require($1,'platform:dashboard:read')`, ['f'.repeat(64)]),
    ).rejects.toThrow();
    // revoked
    const email = `revoked-${Date.now()}@test.local`;
    const uid = newUlid();
    await admin.query(`INSERT INTO app_user (id,email,password_hash) VALUES ($1,$2,$3)`, [
      uid,
      email,
      await hashPassword('PlatPass!2026'),
    ]);
    await admin.query(
      `INSERT INTO platform_role (user_id,role,display_name) VALUES ($1,'PLATFORM_VIEWER','R')`,
      [uid],
    );
    const login = await platform.login(email, 'PlatPass!2026');
    const th = PlatformService.tokenHashFromCookie(login.token);
    await platform.logout(th);
    await expect(platform.dashboard(th)).rejects.toThrow();
    // expired
    const email2 = `expired-${Date.now()}@test.local`;
    const uid2 = newUlid();
    await admin.query(`INSERT INTO app_user (id,email,password_hash) VALUES ($1,$2,$3)`, [
      uid2,
      email2,
      await hashPassword('PlatPass!2026'),
    ]);
    await admin.query(
      `INSERT INTO platform_role (user_id,role,display_name) VALUES ($1,'PLATFORM_VIEWER','E')`,
      [uid2],
    );
    const login2 = await platform.login(email2, 'PlatPass!2026');
    const th2 = PlatformService.tokenHashFromCookie(login2.token);
    await admin.query(
      `UPDATE platform_session SET expires_at = now() - interval '1 hour' WHERE token_hash=$1`,
      [th2],
    );
    await expect(platform.dashboard(th2)).rejects.toThrow();
  });

  it('27 no-permission role cannot call audit function directly via gcos_app', async () => {
    const viewer = byRole('PLATFORM_VIEWER');
    await expect(
      pool.query(`SELECT gcos_platform_audit_list($1,50)`, [viewer.tokenHash]),
    ).rejects.toThrow();
    const support = byRole('PLATFORM_SUPPORT');
    await expect(
      pool.query(`SELECT gcos_platform_audit_list($1,50)`, [support.tokenHash]),
    ).rejects.toThrow();
  });

  /* ===== PART 5: SUSPEND SEMANTICS — pre-existing merchant session ===== */

  it('28 pre-suspended merchant session is rejected by SessionGuard (not just re-login)', async () => {
    const owner = byRole('PLATFORM_OWNER');
    const emailRow = await admin.query(`SELECT email FROM app_user WHERE id=$1`, [shop!.userId]);
    // Issue a merchant session while the tenant is ACTIVE (restored by test 17).
    const merchantLogin = await auth.login(emailRow.rows[0].email, 'Passw0rd!1');
    const ctx = {
      switchToHttp: () => ({
        getRequest: () => ({
          cookies: { [SESSION_COOKIE]: merchantLogin.token },
          requestId: 'mvp041-verify',
        }),
      }),
    } as unknown as ExecutionContext;
    const guard = new SessionGuard(pool);
    // Guard passes while active.
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    // Suspend; the ALREADY-ISSUED session must now be rejected on the next request.
    await platform.setTenantStatus(
      owner.tokenHash,
      shop!.tenantId,
      'suspended',
      'pre-session suspend verify',
    );
    await expect(guard.canActivate(ctx)).rejects.toMatchObject({ status: 401 });
    // MerchantService.overview itself is RLS-scoped but does not read status; the
    // HTTP route is guarded by SessionGuard, which is the authoritative denial.
    await platform.setTenantStatus(
      owner.tokenHash,
      shop!.tenantId,
      'active',
      'pre-session restore verify',
    );
  });

  it('29 buyer download still binds the immutable MinIO VersionId + SHA-256 after suspend/restore', async () => {
    const dl = await orders.getBuyerDownload(shop!.orderNo, { accessToken: shop!.buyerToken });
    const r = await admin.query(
      `SELECT final_version_id, final_object_key, final_sha256 FROM file_object WHERE id=$1`,
      [shop!.fileId],
    );
    const url = new URL(dl.download_url);
    expect(url.searchParams.get('versionId')).toBe(r.rows[0].final_version_id);
    expect(dl.sha256).toBe(r.rows[0].final_sha256);
    expect(dl.sha256).toBe(sha(CLEAN));
  });

  it('30 restored merchant can manage again (merchant orders visible)', async () => {
    const list = await orders.listMerchantOrders(shop!.userId, shop!.tenantId);
    expect(Array.isArray(list)).toBe(true);
    expect(list.some((o) => o.order_no === shop!.orderNo)).toBe(true);
  });

  /* ===== PART 6: AUDIT IMMUTABILITY + TIMESTAMP ===== */

  it('31 every status change audit record carries actor, target, reason, timestamp', async () => {
    const owner = byRole('PLATFORM_OWNER');
    const list = (await platform.audit(owner.tokenHash, 200)) as AuditEntry[];
    const entries = list.filter((a) => a.target_id === shop!.tenantId);
    expect(entries.length).toBeGreaterThanOrEqual(4);
    for (const e of entries) {
      expect(e.actor_user_id).toBe(owner.userId);
      expect(e.actor_role).toBe('PLATFORM_OWNER');
      expect(e.action_type).toBe('MERCHANT_STATUS_CHANGE');
      expect(e.reason && e.reason.length >= 3).toBe(true);
      expect(Number.isNaN(Date.parse(e.created_at))).toBe(false);
      const result = JSON.parse(e.result);
      expect(result).toHaveProperty('from');
      expect(result).toHaveProperty('to');
    }
  });
});

/** Parse a PostgreSQL aclitem[] value returned as text/array by node-postgres. */
function toAcl(v: unknown): string[] {
  return String(v == null ? '' : v)
    .replace(/^\{|\}$/g, '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
