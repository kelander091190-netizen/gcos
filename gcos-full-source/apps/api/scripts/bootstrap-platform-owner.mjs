#!/usr/bin/env node
/**
 * bootstrap-platform-owner — OPERATIONS-ONLY bootstrap for the platform owner.
 * This is the ONLY sanctioned way to obtain a platform role; the public
 * register endpoint can never elevate a user to platform staff.
 *
 * SECURITY MODEL (MVP-04.1 concurrency fix):
 *   1. Requires PLATFORM_BOOTSTRAP_SECRET env var to equal the operator-configured
 *      ADMIN_BOOTSTRAP_SECRET_VALUE (never a hardcoded/default value).
 *   2. Connects as the DB owner (superuser) via ADMIN_DB_URL — NOT gcos_app.
 *   3. ALL state changes go through the SECURITY DEFINER function
 *      gcos_platform_owner_bootstrap() (migration 0009). That function, under a
 *      fixed advisory xact lock plus the 0008 partial unique index, guarantees
 *      at most one ACTIVE PLATFORM_OWNER and writes the audit row in the SAME
 *      transaction. The database is the security boundary — not this script.
 *   4. Concurrent processes: exactly one succeeds; losers get 23514/23505 and
 *      exit non-zero with NOTHING created. No retry loop, no silent re-elevation.
 *   5. Any failure rolls back the whole transaction — no half-created user/role/
 *      session/audit rows.
 *   6. To replace an owner, an operator first REVOKES it via
 *      gcos_platform_owner_revoke() (controlled, audited); only then may a new
 *      bootstrap succeed. This script never stacks a second active owner.
 *   7. Stores only scrypt password hash; never logs the password or any secret.
 *
 * Usage:
 *   ADMIN_DB_URL=postgres://gcos:.../gcos_dev \
 *   PLATFORM_BOOTSTRAP_SECRET=<operator secret> \
 *   ADMIN_BOOTSTRAP_SECRET_VALUE=<same operator secret> \
 *   node scripts/bootstrap-platform-owner.mjs \
 *     --email owner@example.com --password '<strong password>' --name 'Platform Owner'
 */
import { scrypt as scryptCallback, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import pg from 'pg';

const scrypt = promisify(scryptCallback);

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${Buffer.from(derived).toString('hex')}`;
}

function ulidLike() {
  // 26-char Crockford-ish id; uniqueness is what matters here (not sort order).
  const t = Date.now().toString(36).toUpperCase().padStart(10, '0');
  const r = randomBytes(10).toString('hex').toUpperCase().slice(0, 16);
  return (t + r).slice(0, 26);
}

async function main() {
  const emailRaw = arg('email');
  const password = arg('password');
  const name = arg('name');
  if (!emailRaw || !password || !name) {
    console.error('[bootstrap] --email, --password and --name are required');
    process.exit(2);
  }
  const secret = process.env.PLATFORM_BOOTSTRAP_SECRET;
  const expected = process.env.ADMIN_BOOTSTRAP_SECRET_VALUE;
  if (!secret || !expected || secret !== expected) {
    console.error('[bootstrap] PLATFORM_BOOTSTRAP_SECRET is missing or invalid');
    process.exit(3);
  }
  const adminUrl = process.env.ADMIN_DB_URL;
  if (!adminUrl) {
    console.error('[bootstrap] ADMIN_DB_URL is required (DB owner connection, never gcos_app)');
    process.exit(4);
  }
  const email = emailRaw.trim().toLowerCase();
  if (password.length < 12) {
    console.error('[bootstrap] password must be at least 12 characters');
    process.exit(5);
  }

  const userId = ulidLike();
  const passwordHash = await hashPassword(password);

  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT gcos_platform_owner_bootstrap($1, $2, $3, $4) AS user_id`,
      [userId, email, passwordHash, name],
    );
    await client.query('COMMIT');
    console.log(`[bootstrap] PLATFORM_OWNER created for ${email}`);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    const code = e && e.code;
    if (code === '23514' || code === '23505' || /PLATFORM_OWNER_EXISTS|PLATFORM_ROLE_EXISTS/.test(e.message || '')) {
      console.error('[bootstrap] an active PLATFORM_OWNER already exists; aborting (no re-elevation)');
      process.exit(6);
    }
    throw e;
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error('[bootstrap] failed:', e instanceof Error ? e.message : String(e));
  process.exit(1);
});
