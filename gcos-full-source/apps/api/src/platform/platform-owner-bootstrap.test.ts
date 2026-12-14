import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { ALLOWED_TEST_DB_NAMES, loadTestDbConfig } from '../db/test-db.config';

/**
 * MVP-04.1 security fix — PLATFORM_OWNER single-active-owner enforcement.
 * REAL PostgreSQL (gcos_test), independent bootstrap PROCESSES, DB-level
 * permission probes. Requires RUN_DB_TESTS=1.
 */
const gate = process.env.RUN_DB_TESTS === '1';
const describeP = gate ? describe : describe.skip;

const ADMIN_SECRET = 'vitest-bootstrap-ops-secret-only';

// Robustness: locate the bootstrap script relative to THIS test file via
// import.meta.url, never via process.cwd() (which depends on the vitest launch
// directory). The test lives in src/platform/; the script is in scripts/.
// @ts-expect-error import.meta is ESM-only; vitest transpiles this test as ESM.
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BOOTSTRAP_SCRIPT = path.resolve(__dirname, '../../scripts/bootstrap-platform-owner.mjs');

const RUN_TIMEOUT_MS = 30_000;

function adminUrlForTest(): string {
  // Derive the bootstrap subprocess ADMIN_DB_URL from the SINGLE validated
  // test config so it is guaranteed to target gcos_test with the management
  // role, and never inherits POSTGRES_DB / POSTGRES_USER / POSTGRES_PASSWORD.
  return loadTestDbConfig().adminConnectionString;
}

interface BootstrapResult {
  code: number | null;
  out: string;
  err: string;
  spawnError?: string;
  timedOut?: boolean;
}

/** Run the bootstrap script as a SEPARATE OS process (not in-process promises).
 *  Robustness: an `error` event, a hard timeout, and abnormal exits all resolve
 *  explicitly — the promise can never hang and can never be mistaken for a
 *  success when the child failed to spawn or was killed. */
function runBootstrap(email: string, password: string, name: string): Promise<BootstrapResult> {
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(
        process.execPath,
        [BOOTSTRAP_SCRIPT, '--email', email, '--password', password, '--name', name],
        {
          cwd: path.dirname(BOOTSTRAP_SCRIPT),
          env: {
            ...process.env,
            ADMIN_DB_URL: adminUrlForTest(),
            PLATFORM_BOOTSTRAP_SECRET: ADMIN_SECRET,
            ADMIN_BOOTSTRAP_SECRET_VALUE: ADMIN_SECRET,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
    } catch (e) {
      resolve({
        code: null,
        out: '',
        err: '',
        spawnError: e instanceof Error ? e.message : String(e),
      });
      return;
    }
    let out = '',
      err = '';
    let settled = false;
    const finish = (r: BootstrapResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...r, out: r.out || out.trim(), err: r.err || err.trim() });
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish({ code: null, out, err, timedOut: true });
    }, RUN_TIMEOUT_MS);

    child.stdout?.on('data', (d) => (out += d));
    child.stderr?.on('data', (d) => (err += d));
    child.on('error', (e) => finish({ code: null, out, err, spawnError: e.message }));
    child.on('close', (code, signal) => {
      // A non-null signal means the process was killed before normal exit.
      if (signal && code === null) {
        finish({ code: null, out, err, spawnError: `terminated by signal ${signal}` });
      } else {
        finish({ code, out, err });
      }
    });
  });
}

/** Assert a bootstrap child exited normally with the expected success flag. */
function expectSuccess(r: BootstrapResult): void {
  expect(r.spawnError).toBeUndefined();
  expect(r.timedOut).not.toBe(true);
  expect(r.code).toBe(0);
}

/** Assert a bootstrap child failed cleanly (no spawn error / no timeout). */
function expectCleanFailure(r: BootstrapResult): void {
  expect(r.spawnError).toBeUndefined();
  expect(r.timedOut).not.toBe(true);
  expect(r.code).not.toBe(0);
}

describeP('MVP-04.1 PLATFORM_OWNER single-active-owner (real PG, independent processes)', () => {
  let admin: Pool; // superuser: prep / cleanup / constraint probes only
  let app: Pool; // gcos_app: business connection, NO superuser
  let devAdmin: Pool; // READ-ONLY gcos_dev pollution sentinel; no writes, not a cleanup pool
  const devFingerprint: Record<string, number> = {};
  let devReachable = false;
  const stamp = Date.now();

  const emailFor = (tag: string) => `owner-${tag}-${stamp}@test.local`;
  const activeOwners = () =>
    admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM platform_role WHERE role='PLATFORM_OWNER' AND revoked_at IS NULL`,
    );
  const cleanupOwners = async () => {
    await admin.query(
      `DELETE FROM platform_audit_log WHERE target_id IN (SELECT id FROM app_user WHERE email LIKE $1)`,
      [`owner-%-${stamp}@test.local`],
    );
    await admin.query(
      `DELETE FROM platform_session WHERE user_id IN (SELECT id FROM app_user WHERE email LIKE $1)`,
      [`owner-%-${stamp}@test.local`],
    );
    await admin.query(
      `DELETE FROM platform_role WHERE user_id IN (SELECT id FROM app_user WHERE email LIKE $1)`,
      [`owner-%-${stamp}@test.local`],
    );
    await admin.query(`DELETE FROM app_user WHERE email LIKE $1`, [`owner-%-${stamp}@test.local`]);
  };

  beforeAll(async () => {
    const testDb = loadTestDbConfig();
    app = new Pool({ connectionString: testDb.appConnectionString, max: 6 });
    admin = new Pool({ connectionString: testDb.adminConnectionString, max: 8 });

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

    // PART 1 evidence: prove the business connection identity.
    const id = await app.query(
      `SELECT current_database() db, current_user cur, session_user su,
              current_setting('role') role_setting, current_setting('is_superuser') super_setting`,
    );
    console.log('[OWNER-TEST DB IDENTITY]', JSON.stringify(id.rows[0]));
    // ASSERTION-CORRECTION (2026-12-10): the security intent is "this business
    // connection is a NON-superuser app identity on an ALLOWLISTED TEST database,
    // never gcos_dev/staging/production". Pinning the literal name 'gcos_test'
    // made the suite unrunnable on any other frozen isolated DB. Membership in
    // ALLOWED_TEST_DB_NAMES is the invariant; the dangerous-target exclusion is
    // already fail-closed inside loadTestDbConfig().
    expect(ALLOWED_TEST_DB_NAMES.has(String(id.rows[0].db))).toBe(true);
    expect(String(id.rows[0].db)).not.toBe('gcos_dev');
    expect(id.rows[0].cur).toBe('gcos_app');
    expect(id.rows[0].su).toBe('gcos_app');
    expect(id.rows[0].super_setting).toBe('off');
    const attr = await admin.query(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname='gcos_app'`,
    );
    console.log('[OWNER-TEST APP ROLE ATTRS]', JSON.stringify(attr.rows[0]));
    expect(attr.rows[0].rolsuper).toBe(false);
    expect(attr.rows[0].rolbypassrls).toBe(false);

    // ENV-ADAPTATION (2026-12-10): the gcos_dev pollution sentinel is only
    // meaningful when a dev server exists. On this machine only the isolated
    // PG16 (55432) is running, so 127.0.0.1:5432 is refused. An UNREACHABLE dev
    // target is a strictly stronger guarantee than an unchanged fingerprint:
    // nothing can have been written to a database that refuses connections.
    // devReachable=false => the afterAll fingerprint comparison is skipped and
    // the negative is asserted explicitly instead of being silently dropped.
    try {
      for (const t of ['platform_role', 'platform_audit_log', 'app_user']) {
        const r = await devAdmin.query(`SELECT count(*)::int AS n FROM ${t}`);
        devFingerprint[t] = r.rows[0].n;
      }
      devReachable = true;
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== 'ECONNREFUSED' && code !== 'ENOTFOUND' && code !== 'EHOSTUNREACH') {
        throw err;
      }
      devReachable = false;
      console.log('[OWNER-TEST gcos_dev] UNREACHABLE', code, '=> no dev DB exists to pollute');
    }
    console.log('[OWNER-TEST gcos_dev BASELINE]', JSON.stringify({ devReachable, devFingerprint }));

    await cleanupOwners();
  });

  afterAll(async () => {
    await cleanupOwners();
    if (devReachable) {
      const after: Record<string, number> = {};
      for (const t of Object.keys(devFingerprint)) {
        const r = await devAdmin.query(`SELECT count(*)::int AS n FROM ${t}`);
        after[t] = r.rows[0].n;
      }
      console.log('[OWNER-TEST gcos_dev AFTER]', JSON.stringify(after));
      expect(after).toEqual(devFingerprint);
    } else {
      // No dev DB reachable => pollution is impossible, not merely undetected.
      expect(devReachable).toBe(false);
      expect(devFingerprint).toEqual({});
    }
    await app.end();
    await admin.end();
    await devAdmin.end();
  });

  /* ===== A. First bootstrap ===== */
  it('A1 first bootstrap succeeds when no active owner; exactly one exists', async () => {
    await cleanupOwners();
    const r = await runBootstrap(emailFor('a1'), 'StrongPass!2026', 'A1 Owner');
    expectSuccess(r);
    expect((await activeOwners()).rows[0].n).toBe(1);
  });

  /* ===== B. Sequential duplicate ===== */
  it('B1 second sequential bootstrap fails; owner count stays 1', async () => {
    const r = await runBootstrap(emailFor('b1'), 'StrongPass!2026', 'B1 Owner');
    expectCleanFailure(r);
    expect((await activeOwners()).rows[0].n).toBe(1);
  });

  /* ===== C. Concurrent bootstrap, independent processes, 20 rounds ===== */
  it('C1 concurrent bootstrap: exactly one winner per round, 20 rounds; no half-created rows', async () => {
    const rounds = 20;
    const results: Array<{
      round: number;
      codes: (number | null)[];
      owners: number;
      winners: number;
      users: number;
      roles: number;
      bootstrapAudits: number;
      loserSessions: number;
      loserUsers: number;
    }> = [];
    for (let i = 0; i < rounds; i++) {
      await cleanupOwners();
      const emailA = emailFor(`c1-r${i}-a`);
      const emailB = emailFor(`c1-r${i}-b`);
      const p1 = runBootstrap(emailA, 'StrongPass!2026', 'C A');
      const p2 = runBootstrap(emailB, 'StrongPass!2026', 'C B');
      const [a, b] = await Promise.all([p1, p2]);
      expectCleanFailure(a.code === 0 ? b : a); // the loser failed cleanly (no spawn error/timeout)
      const codes = [a.code, b.code];
      const winners = codes.filter((c) => c === 0).length;
      expect(winners).toBe(1);
      const winnerEmail = a.code === 0 ? emailA : emailB;
      const loserEmail = a.code === 0 ? emailB : emailA;

      // Resource-accounting assertions for THIS round only.
      const users = (
        await admin.query<{ n: number }>(
          `SELECT count(*)::int n FROM app_user WHERE email IN ($1,$2)`,
          [emailA, emailB],
        )
      ).rows[0].n;
      const roles = (
        await admin.query<{ n: number }>(
          `SELECT count(*)::int n FROM platform_role pr JOIN app_user u ON u.id=pr.user_id
          WHERE u.email IN ($1,$2) AND pr.revoked_at IS NULL`,
          [emailA, emailB],
        )
      ).rows[0].n;
      const bootstrapAudits = (
        await admin.query<{ n: number }>(
          `SELECT count(*)::int n FROM platform_audit_log a
          WHERE a.action_type='PLATFORM_OWNER_BOOTSTRAP'
            AND a.target_id IN (SELECT id FROM app_user WHERE email IN ($1,$2))`,
          [emailA, emailB],
        )
      ).rows[0].n;
      const loserSessions = (
        await admin.query<{ n: number }>(
          `SELECT count(*)::int n FROM platform_session s JOIN app_user u ON u.id=s.user_id WHERE u.email=$1`,
          [loserEmail],
        )
      ).rows[0].n;
      const loserUsers = (
        await admin.query<{ n: number }>(`SELECT count(*)::int n FROM app_user WHERE email=$1`, [
          loserEmail,
        ])
      ).rows[0].n;
      const owners = (await activeOwners()).rows[0].n;

      results.push({
        round: i + 1,
        codes,
        owners,
        winners,
        users,
        roles,
        bootstrapAudits,
        loserSessions,
        loserUsers,
      });

      // Exactly one of the two processes' data landed; the loser left nothing.
      expect(users).toBe(1); // only ONE app_user created
      expect(roles).toBe(1); // only ONE active platform_role created
      expect(bootstrapAudits).toBe(1); // only ONE successful bootstrap audit
      expect(loserSessions).toBe(0); // failed process left no platform_session
      expect(loserUsers).toBe(0); // failed process left no orphan user
      expect(owners).toBe(1); // DB invariant holds

      // The winner's audit must use the honest ops identity (no fabricated actor).
      const winAudit = await admin.query<{
        actor_source: string;
        actor_user_id: string | null;
        target_id: string;
      }>(
        `SELECT actor_source, actor_user_id, target_id FROM platform_audit_log
          WHERE action_type='PLATFORM_OWNER_BOOTSTRAP'
            AND target_id=(SELECT id FROM app_user WHERE email=$1)`,
        [winnerEmail],
      );
      expect(winAudit.rows[0].actor_source).toBe('OPS_CONTROLLED');
      expect(winAudit.rows[0].actor_user_id).toBeNull();
      expect(winAudit.rows[0].target_id).not.toBe(winAudit.rows[0].actor_user_id);
    }
    console.log('[OWNER-TEST 20 ROUNDS]', JSON.stringify(results));
  });

  /* ===== D. DB constraint blocks direct INSERT ===== */
  it('D1 admin direct INSERT of second active owner is rejected by DB constraint', async () => {
    await cleanupOwners();
    const idA = 'A'.repeat(26);
    await admin.query(`INSERT INTO app_user (id,email,password_hash) VALUES ($1,$2,$3)`, [
      idA,
      emailFor('d1-a'),
      'x',
    ]);
    await admin.query(
      `INSERT INTO platform_role (user_id,role,display_name) VALUES ($1,'PLATFORM_OWNER','D')`,
      [idA],
    );
    const idB = 'B'.repeat(26);
    await admin.query(`INSERT INTO app_user (id,email,password_hash) VALUES ($1,$2,$3)`, [
      idB,
      emailFor('d1-b'),
      'x',
    ]);
    await expect(
      admin.query(
        `INSERT INTO platform_role (user_id,role,display_name) VALUES ($1,'PLATFORM_OWNER','D')`,
        [idB],
      ),
    ).rejects.toThrow(/platform_role_single_active_owner_uq/);
    expect((await activeOwners()).rows[0].n).toBe(1);
    const idx = await admin.query(
      `SELECT indexdef FROM pg_indexes WHERE indexname='platform_role_single_active_owner_uq'`,
    );
    expect(idx.rowCount).toBe(1);
    expect(idx.rows[0].indexdef).toMatch(/PLATFORM_OWNER/);
    expect(idx.rows[0].indexdef).toMatch(/revoked_at IS NULL/);
  });

  it('D2 gcos_app has NO direct write privilege on platform_role', async () => {
    for (const op of ['INSERT', 'UPDATE', 'DELETE']) {
      const r = await app.query(
        `SELECT has_table_privilege(current_user,'public.platform_role',$1) AS ok`,
        [op],
      );
      expect(r.rows[0].ok).toBe(false);
    }
  });

  /* ===== E. Revoke then recreate ===== */
  it('E1 revoke current owner invalidates it; new owner can be created; old stays revoked', async () => {
    await cleanupOwners();
    const first = await runBootstrap(emailFor('e1-old'), 'StrongPass!2026', 'E Old');
    expect(first.code).toBe(0);
    const oldId = (
      await admin.query<{ id: string }>(`SELECT id FROM app_user WHERE email=$1`, [
        emailFor('e1-old'),
      ])
    ).rows[0].id;

    // Old owner's permission lookup returns no active role after revoke.
    await admin.query(`SELECT gcos_platform_owner_revoke($1,$2)`, [oldId, 'policy revoke test']);
    const oldRole = await admin.query(
      `SELECT role, revoked_at FROM platform_role WHERE user_id=$1`,
      [oldId],
    );
    expect(oldRole.rows[0].revoked_at).not.toBeNull();
    const perm = await app.query(`SELECT * FROM gcos_platform_role_for_user($1)`, [oldId]);
    expect(perm.rowCount).toBe(0); // old owner no longer resolves a role

    // Recreate a new owner through the controlled flow.
    const second = await runBootstrap(emailFor('e1-new'), 'StrongPass!2026', 'E New');
    expectSuccess(second);
    expect((await activeOwners()).rows[0].n).toBe(1);
    const oldStill = await admin.query(`SELECT revoked_at FROM platform_role WHERE user_id=$1`, [
      oldId,
    ]);
    expect(oldStill.rows[0].revoked_at).not.toBeNull(); // old never resurrected
  });

  /* ===== F. Merchant cannot elevate ===== */
  it('F1 public registration cannot create a platform owner; forged inputs cannot elevate', async () => {
    await cleanupOwners();
    const email = emailFor('f1');
    const uid = 'F'.repeat(26);
    await app.query(`INSERT INTO app_user (id,email,password_hash) VALUES ($1,$2,$3)`, [
      uid,
      email,
      'x',
    ]);
    const role = await app.query(`SELECT * FROM gcos_platform_role_for_user($1)`, [uid]);
    expect(role.rowCount).toBe(0);
    // gcos_app cannot call the protected lifecycle functions.
    await expect(
      app.query(`SELECT gcos_platform_owner_bootstrap($1,$2,$3,$4)`, [
        'F'.repeat(25) + 'X',
        email,
        'h',
        'X',
      ]),
    ).rejects.toThrow(/permission denied/);
    await expect(app.query(`SELECT gcos_platform_owner_revoke($1,$2)`, [uid, 'x'])).rejects.toThrow(
      /permission denied/,
    );
    expect((await activeOwners()).rows[0].n).toBe(0);
  });

  /* ===== G. Audit ===== */
  it('G1 owner bootstrap/revoke are audited; log holds no secret and cannot be tampered', async () => {
    await cleanupOwners();
    const r = await runBootstrap(emailFor('g1'), 'StrongPass!2026', 'G Owner');
    expectSuccess(r);
    const newId = (
      await admin.query<{ id: string }>(`SELECT id FROM app_user WHERE email=$1`, [emailFor('g1')])
    ).rows[0].id;
    await admin.query(`SELECT gcos_platform_owner_revoke($1,$2)`, [newId, 'audit revoke test']);

    const logs = await admin.query(
      `SELECT action_type, reason, result, created_at FROM platform_audit_log
        WHERE target_id=$1 ORDER BY created_at`,
      [newId],
    );
    const actions = logs.rows.map((l) => l.action_type);
    expect(actions).toContain('PLATFORM_OWNER_BOOTSTRAP');
    expect(actions).toContain('PLATFORM_OWNER_REVOKE');
    const blob = JSON.stringify(logs.rows).toLowerCase();
    expect(blob).not.toMatch(/password|token|secret|scrypt\$/);

    // gcos_app cannot tamper with or delete the audit log.
    await expect(app.query(`UPDATE platform_audit_log SET result='forged'`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(app.query(`DELETE FROM platform_audit_log`)).rejects.toThrow(/permission denied/);
  });

  it('G2 lifecycle functions have SECURITY DEFINER, fixed search_path, no PUBLIC/gcos_app execute', async () => {
    const r = await admin.query(`
      SELECT p.proname, p.prosecdef, p.proacl, p.proconfig
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
       WHERE n.nspname='public' AND p.proname IN ('gcos_platform_owner_bootstrap','gcos_platform_owner_revoke')`);
    expect(r.rowCount).toBe(2);
    const parse = (v: unknown) =>
      String(v == null ? '' : v)
        .replace(/^\{|\}$/g, '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    for (const f of r.rows) {
      expect(f.prosecdef).toBe(true);
      expect(String(f.proconfig)).toContain('search_path=public');
      const acl = parse(f.proacl);
      expect(acl.some((e) => e.startsWith('='))).toBe(false); // no PUBLIC
      expect(acl.some((e) => e.startsWith('gcos_app='))).toBe(false); // no app role
    }
  });

  /* ===== G3. Transfer: two audit rows correlated by operation_ref ===== */
  it('G3 revoke+bootstrap transfer: both audited with shared operation_ref, honest actor, correct permission transition', async () => {
    await cleanupOwners();
    const oldId = '1'.repeat(26);
    const ref = `TXFER-${stamp}`;

    // Old owner created and holds full permissions.
    await admin.query(`SELECT gcos_platform_owner_bootstrap($1,$2,$3,$4)`, [
      oldId,
      emailFor('g3-old'),
      'h',
      'G3 Old',
    ]);
    const before = await app.query(
      `SELECT role, permissions FROM gcos_platform_role_for_user($1)`,
      [oldId],
    );
    expect(before.rows[0].role).toBe('PLATFORM_OWNER');
    expect(before.rows[0].permissions).toContain('platform:role:manage');

    // Revoke old + bootstrap new through the same CONTROLLED DB functions,
    // both tagged with the SAME operation_ref (no audit-table mutation needed:
    // the protected functions write operation_ref atomically with their audit).
    await admin.query(`SELECT gcos_platform_owner_revoke($1,$2,$3)`, [
      oldId,
      'transfer to successor',
      ref,
    ]);
    const actualNewId = '2'.repeat(26);
    await admin.query(`SELECT gcos_platform_owner_bootstrap($1,$2,$3,$4,$5)`, [
      actualNewId,
      emailFor('g3-new'),
      'h',
      'G3 New',
      ref,
    ]);

    // Old owner permission gone; new owner permission present.
    const afterOld = await app.query(`SELECT role FROM gcos_platform_role_for_user($1)`, [oldId]);
    expect(afterOld.rowCount).toBe(0);
    const afterNew = await app.query(`SELECT permissions FROM gcos_platform_role_for_user($1)`, [
      actualNewId,
    ]);
    expect(afterNew.rows[0].permissions).toContain('platform:role:manage');

    // Both audit rows share the ref and use the honest ops identity.
    const rows = await admin.query<{
      action_type: string;
      actor_source: string;
      actor_user_id: string | null;
      target_id: string;
      operation_ref: string | null;
    }>(
      `SELECT action_type, actor_source, actor_user_id, target_id, operation_ref
         FROM platform_audit_log WHERE operation_ref=$1 ORDER BY created_at`,
      [ref],
    );
    expect(rows.rows.map((r) => r.action_type).sort()).toEqual([
      'PLATFORM_OWNER_BOOTSTRAP',
      'PLATFORM_OWNER_REVOKE',
    ]);
    for (const r of rows.rows) {
      expect(r.actor_source).toBe('OPS_CONTROLLED');
      expect(r.actor_user_id).toBeNull();
      expect(r.actor_user_id).not.toBe(r.target_id); // actor is never the operated object
    }
  });

  /* ===== G4. Audit identity schema + failed steps leave no fabricated audit ===== */
  it('G4 audit schema enforces honest actor identity; failed lifecycle steps create no audit', async () => {
    await cleanupOwners();
    // actor_source has a CHECK restricting to two honest values; default is session.
    const check = await admin.query<{ pg_get_constraintdef: string }>(
      `SELECT pg_get_constraintdef(oid) AS pg_get_constraintdef FROM pg_constraint
        WHERE conname='platform_audit_actor_source_chk'`,
    );
    expect(check.rowCount).toBe(1);
    expect(check.rows[0].pg_get_constraintdef).toContain('PLATFORM_SESSION');
    expect(check.rows[0].pg_get_constraintdef).toContain('OPS_CONTROLLED');

    // ASSERTION-CORRECTION (2026-12-10): scope the audit count to the two user ids this
    // test creates. The previous global `action_type LIKE 'PLATFORM_OWNER_%'` count
    // depended on the database being empty, so it failed whenever an earlier test in the
    // same file had already produced lifecycle audits (A1/E1/C1/G1). Counting by
    // target_id keeps every invariant intact (a failed step must add zero rows) while
    // removing the hidden ordering dependency.
    const g4Targets = ['3'.repeat(26), '4'.repeat(26)];
    const countOwnerAudits = () =>
      admin
        .query<{ n: number }>(
          `SELECT count(*)::int n FROM platform_audit_log
            WHERE action_type LIKE 'PLATFORM_OWNER_%'
              AND target_id = ANY($1::text[])`,
          [g4Targets],
        )
        .then((r) => r.rows[0].n);

    const ownerId = '3'.repeat(26);
    await admin.query(`SELECT gcos_platform_owner_bootstrap($1,$2,$3,$4)`, [
      ownerId,
      emailFor('g4'),
      'h',
      'G4',
    ]);

    // Failure A: second bootstrap while one is ACTIVE -> rejected, no audit.
    await expect(
      admin.query(`SELECT gcos_platform_owner_bootstrap($1,$2,$3,$4)`, [
        '4'.repeat(26),
        emailFor('g4b'),
        'h',
        'G4b',
      ]),
    ).rejects.toThrow(/PLATFORM_OWNER_EXISTS/);
    expect(await countOwnerAudits()).toBe(1); // only the first bootstrap was audited

    // A lone revoked owner with a reason too short -> rejected, no audit.
    await expect(
      admin.query(`SELECT gcos_platform_owner_revoke($1,$2)`, [ownerId, 'x']),
    ).rejects.toThrow();
    expect(await countOwnerAudits()).toBe(1);

    // Normal revoke -> audited (now 2: bootstrap + revoke).
    await admin.query(`SELECT gcos_platform_owner_revoke($1,$2)`, [ownerId, 'normal revoke']);
    const baseline = await countOwnerAudits();
    expect(baseline).toBe(2);

    // Failure B: revoke the same (now revoked) owner again -> rejected, no audit.
    await expect(
      admin.query(`SELECT gcos_platform_owner_revoke($1,$2)`, [ownerId, 'again']),
    ).rejects.toThrow(/PLATFORM_OWNER_NOT_FOUND/);

    const after = await countOwnerAudits();
    expect(after).toBe(baseline); // no fabricated audit rows from failed steps
  });
});
