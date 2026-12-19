'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '../../../..');
const BUILD = process.env.GCOS_E2E_BUILD || 'I:/.gcos_api_nest_build_pg16_e2e_fix';
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const OUT = path.join(HERE, 'FINANCIAL_LEDGER_PG16_TEST_RESULTS.json');
const DB = 'gcos_fl_pg16_rt_001';
const HOST = '127.0.0.1';
const PORT = 55432;

function envValues() {
  const values = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('=');
    values[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  if (!values.POSTGRES_PASSWORD || !values.APP_PASSWORD) throw new Error('PG16_PASSWORDS_MISSING');
  return values;
}

let seq = 0;
function uid(prefix) {
  seq += 1;
  const core = `${Date.now().toString(36)}${seq.toString(36)}${crypto.randomBytes(3).toString('hex')}`;
  return `${prefix}${core}`.padEnd(26, '0').slice(0, 26);
}
function digest(value) { return crypto.createHash('sha256').update(String(value)).digest('hex'); }
function assert(cond, msg) { if (!cond) throw new Error(msg); }

async function expectError(fn, expected) {
  try {
    await fn();
  } catch (error) {
    const text = `${error && error.code ? error.code : ''} ${error && error.message ? error.message : String(error)}`;
    if (typeof expected === 'string') assert(text.includes(expected), `EXPECTED_ERROR_MISMATCH:${expected}:${text}`);
    else if (expected && expected.code) assert(text.includes(expected.code), `EXPECTED_SQLSTATE_MISMATCH:${expected.code}:${text}`);
    return error;
  }
  throw new Error(`EXPECTED_ERROR_NOT_THROWN:${expected}`);
}

async function main() {
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  require(path.join(ROOT, 'apps/api/node_modules/reflect-metadata'));
  const { computeRefundTargets, decideReversalAccount } = require(path.join(BUILD, 'financial-ledger/domain/refund-policy.js'));
  const { LedgerRecoveryService } = require(path.join(BUILD, 'financial-ledger/services/ledger-recovery.service.js'));
  const { roundHalfUp } = require(path.join(BUILD, 'financial-ledger/domain/money.js'));
  const env = envValues();

  const admin = new Pool({
    host: HOST, port: PORT, user: 'gcos_test_admin', password: env.POSTGRES_PASSWORD,
    database: DB, ssl: false, max: 5, connectionTimeoutMillis: 10000,
    application_name: 'gcos_fl_pg16_core_admin',
  });
  const app = new Pool({
    host: HOST, port: PORT, user: 'gcos_app', password: env.APP_PASSWORD,
    database: DB, ssl: false, max: 5, connectionTimeoutMillis: 10000,
    application_name: 'gcos_fl_pg16_core_app',
  });

  const result = { started_at: new Date().toISOString(), database: DB, checks: [] };
  async function check(name, fn) {
    const started = new Date().toISOString();
    try {
      const detail = await fn();
      result.checks.push({ name, status: 'PASS', started_at: started, finished_at: new Date().toISOString(), detail: detail ?? null });
    } catch (error) {
      result.checks.push({
        name, status: 'FAIL', started_at: started, finished_at: new Date().toISOString(),
        error: { message: error && error.message ? error.message : String(error), code: error && error.code ? error.code : null },
      });
    }
  }

  async function withAppTenant(tenantId, fn, rollback = false) {
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1,$2,true)', ['app.tenant_id', tenantId]);
      const value = await fn(client);
      if (rollback) await client.query('ROLLBACK'); else await client.query('COMMIT');
      return value;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) { /* preserve original */ }
      throw error;
    } finally {
      client.release();
    }
  }

  async function withPlatform(fn) {
    const client = await admin.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET SESSION AUTHORIZATION gcos_financial_platform_app');
      await client.query("SELECT set_config('app.financial_platform','1',true)");
      const value = await fn(client);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) { /* preserve */ }
      throw error;
    } finally {
      try { await client.query('RESET SESSION AUTHORIZATION'); } catch (_) { /* session ends */ }
      client.release();
    }
  }

  function eventPayload(tenantId, scope, key, digestHex, amountMinor = '1000', eventId = null) {
    const payloadSha = digest(`${scope}:${key}:${digestHex}`);
    return {
      eventId, ownerScope: 'TENANT', tenantId, eventType: 'PAYMENT_CAPTURED', sourceDomain: 'PAYMENT',
      externalReference: key, idempotencyScope: scope, idempotencyKey: key,
      digest: digestHex, amountMinor, currency: 'USD',
      effectiveAt: '2026-12-03T00:00:00Z', policyVersion: 1, payloadSha256: payloadSha,
    };
  }
  function journalPayload(tenantId, sourceEventId, scope, key, digestHex, lines) {
    return {
      ownerScope: 'TENANT', tenantId, journalId: uid('J'), journalType: 'PG16_TEST', currency: 'USD',
      businessDate: '2026-12-03', sourceEventId, idempotencyScope: scope, idempotencyKey: key,
      digest: digestHex, lines,
    };
  }
  function balancedLines(amount = '100') {
    return [
      { lineNo: 1, accountCode: '1200-BUYER-FEE-AR', direction: 'DEBIT', amountMinor: amount, currency: 'USD', feeType: 'BUYER_FEE' },
      { lineNo: 2, accountCode: '4000-BUYER-FEE-REV', direction: 'CREDIT', amountMinor: amount, currency: 'USD', feeType: 'BUYER_FEE' },
    ];
  }

  try {
    await check('B01_database_identity', async () => {
      const q = await admin.query(
        `SELECT current_database() db, current_user db_user, current_setting('server_version') version`,
      );
      assert(q.rows[0].db === DB, 'DB_MISMATCH');
      assert(String(q.rows[0].version).startsWith('16.6'), 'VERSION_MISMATCH');
      return q.rows[0];
    });

    await check('B02_expected_tables_present', async () => {
      const tables = [
        'financial_account','account_mapping_policy','financial_idempotency','financial_event',
        'financial_event_state_transition','journal','journal_line','financial_observation',
        'financial_operation','financial_reversal_state','ledger_recovery_task',
        'settlement_report_batch','reconciliation_case','financial_audit_log',
      ];
      const q = await admin.query('SELECT tablename FROM pg_tables WHERE schemaname=$1', ['public']);
      const present = new Set(q.rows.map((r) => r.tablename));
      const missing = tables.filter((t) => !present.has(t));
      assert(missing.length === 0, `MISSING_TABLES:${missing.join(',')}`);
      return { expected: tables.length, present: tables.length };
    });

    await check('B03_chart_of_accounts_and_mapping', async () => {
      const accounts = await admin.query('SELECT count(*)::int n FROM public.financial_account');
      const mappings = await admin.query('SELECT count(*)::int n FROM public.account_mapping_policy');
      const memo = await admin.query(
        `SELECT count(*)::int n FROM public.financial_account
          WHERE account_type='MEMO_OBSERVATION' AND posting_enabled=true`,
      );
      const obs = await admin.query(
        `SELECT count(*)::int n FROM public.account_mapping_policy WHERE status='OBSERVATION_ONLY'`,
      );
      assert(accounts.rows[0].n === 15, 'ACCOUNT_COUNT_INVALID');
      assert(mappings.rows[0].n === 6, 'MAPPING_COUNT_INVALID');
      assert(memo.rows[0].n === 0, 'MEMO_ACCOUNT_POSTING_ENABLED');
      assert(obs.rows[0].n === 5, 'OBSERVATION_ONLY_MAPPING_COUNT_INVALID');
      return { accounts: accounts.rows[0].n, mappings: mappings.rows[0].n, observation_only: obs.rows[0].n };
    });

    await check('B04_rls_enable_force', async () => {
      const tables = [
        'financial_idempotency','financial_event','financial_event_state_transition','journal',
        'journal_line','financial_observation','financial_operation','financial_reversal_state',
        'ledger_recovery_task','reconciliation_case','financial_audit_log',
      ];
      const q = await admin.query(
        `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
           FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='public' AND c.relname = ANY($1::text[])`,
        [tables],
      );
      assert(q.rows.length === tables.length, 'RLS_TABLE_COUNT_MISMATCH');
      const bad = q.rows.filter((r) => !r.relrowsecurity || !r.relforcerowsecurity);
      assert(bad.length === 0, `RLS_NOT_ENFORCED:${JSON.stringify(bad)}`);
      return { tables: tables.length, enable_force: tables.length };
    });

    await check('B05_definer_functions_acl_and_search_path', async () => {
      const q = await admin.query(
        `SELECT p.proname, p.prosecdef, pg_get_userbyid(p.proowner) owner,
                COALESCE(array_to_string(p.proconfig, ','),'') config,
                COALESCE(array_agg(a.privilege_type) FILTER (WHERE a.grantee = 0), '{}'::text[]) AS public_privs
           FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
           LEFT JOIN aclexplode(p.proacl) a ON TRUE
          WHERE n.nspname='public' AND p.proname LIKE 'gcos_financial_%'
            AND p.proname <> 'gcos_financial_immutable_guard'
          GROUP BY p.oid, p.proname, p.prosecdef, p.proowner, p.proconfig
          ORDER BY p.proname`,
      );
      assert(q.rows.length === 17, `DEFINER_FUNCTION_COUNT_INVALID:${q.rows.length}`);
      const bad = q.rows.filter((r) => !r.prosecdef || r.owner !== 'gcos_financial_owner'
        || !r.config.includes('search_path=pg_catalog, public, pg_temp')
        || (r.public_privs || []).includes('EXECUTE'));
      assert(bad.length === 0, `DEFINER_FUNCTION_SECURITY_INVALID:${JSON.stringify(bad)}`);
      const guard = await admin.query(
        `SELECT prosecdef, pg_get_userbyid(proowner) owner FROM pg_proc
          WHERE proname='gcos_financial_immutable_guard' AND pronamespace='public'::regnamespace`,
      );
      assert(guard.rows.length === 1 && guard.rows[0].owner === 'gcos_financial_owner', 'IMMUTABLE_GUARD_OWNER_INVALID');
      return { secdef_functions: q.rows.length, all_secdef: true, fixed_search_path: true, public_execute: false, trigger_guard_owner: guard.rows[0].owner };
    });

    await check('B06_append_only_triggers', async () => {
      const expected = [
        'trg_financial_event_immutable','trg_financial_event_state_transition_immutable',
        'trg_journal_immutable','trg_journal_line_immutable','trg_financial_observation_immutable',
        'trg_financial_audit_immutable','trg_account_mapping_policy_immutable',
      ];
      const q = await admin.query(
        `SELECT t.tgname, c.relname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
          WHERE NOT t.tgisinternal AND t.tgname = ANY($1::text[]) ORDER BY t.tgname`,
        [expected],
      );
      assert(q.rows.length === expected.length, `IMMUTABLE_TRIGGER_COUNT_INVALID:${q.rows.length}`);
      return { triggers: q.rows.map((r) => `${r.relname}:${r.tgname}`) };
    });

    await check('B07_identity_probe_secdef', async () => {
      await admin.query(`
        CREATE OR REPLACE FUNCTION public.gcos_fl_identity_probe()
        RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = pg_catalog, public, pg_temp
        AS $fn$ BEGIN
          RETURN jsonb_build_object('session_user', session_user, 'current_user', current_user);
        END $fn$`);
      await admin.query('ALTER FUNCTION public.gcos_fl_identity_probe() OWNER TO gcos_financial_owner');
      await admin.query('REVOKE ALL ON FUNCTION public.gcos_fl_identity_probe() FROM PUBLIC');
      await admin.query('GRANT EXECUTE ON FUNCTION public.gcos_fl_identity_probe() TO gcos_app');
      const q = await app.query('SELECT public.gcos_fl_identity_probe() AS ids');
      const ids = q.rows[0].ids;
      assert(ids.session_user === 'gcos_app', 'SESSION_USER_MISMATCH');
      assert(ids.current_user === 'gcos_financial_owner', 'DEFINER_CURRENT_USER_MISMATCH');
      return ids;
    });

    const tenantA = uid('T');
    const tenantB = uid('U');
    const scope = 'pg16-core';
    const idemKey = uid('K');
    const digestA = digest('event-A');
    const digestB = digest('event-B');
    const eventAId = uid('E');
    let eventA = null;

    await check('C01_event_insert_duplicate_conflict', async () => {
      eventA = await withAppTenant(tenantA, async (client) => {
        const q = await client.query('SELECT public.gcos_financial_record_event($1::jsonb) p', [JSON.stringify(eventPayload(tenantA, scope, idemKey, digestA, '1000', eventAId))]);
        return q.rows[0].p;
      });
      assert(eventA.eventId, 'EVENT_NOT_RETURNED');
      const duplicate = await withAppTenant(tenantA, async (client) => {
        const q = await client.query('SELECT public.gcos_financial_record_event($1::jsonb) p', [JSON.stringify(eventPayload(tenantA, scope, idemKey, digestA, '1000', eventAId))]);
        return q.rows[0].p;
      });
      assert(duplicate.eventId === eventA.eventId, 'DUPLICATE_EVENT_ID_CHANGED');
      await expectError(
        () => withAppTenant(tenantA, async (client) => {
          await client.query('SELECT public.gcos_financial_record_event($1::jsonb)', [JSON.stringify(eventPayload(tenantA, scope, idemKey, digestB, '1000', eventAId))]);
        }),
        'FINANCIAL_EVENT_DIGEST_CONFLICT',
      );
      const retained = await withAppTenant(tenantA, async (client) => {
        const q = await client.query('SELECT public.gcos_financial_get_event($1,$2,$3) p', [tenantA, scope, idemKey]);
        return q.rows[0].p;
      });
      assert(retained.firstDigest === digestA, 'FIRST_DIGEST_CHANGED');
      const count = await admin.query(
        `SELECT count(*)::int n FROM public.financial_event WHERE idempotency_scope=$1 AND idempotency_key=$2`,
        [scope, idemKey],
      );
      assert(count.rows[0].n === 1, 'DUPLICATE_EVENT_ROW_CREATED');
      return { eventId: eventA.eventId, duplicate_noop: true, first_digest_retained: true, rows: 1 };
    });

    await check('C02_tenant_isolation_and_context_cleanup', async () => {
      const wrongTenant = await withAppTenant(tenantB, async (client) => {
        const q = await client.query('SELECT public.gcos_financial_get_event($1,$2,$3) p', [tenantB, scope, idemKey]);
        return q.rows[0].p;
      });
      assert(wrongTenant === null, 'CROSS_TENANT_EVENT_VISIBLE');
      await expectError(
        () => withAppTenant(tenantA, async (client) => {
          await client.query('SELECT public.gcos_financial_assert_tenant($1)', [tenantB]);
        }),
        'FINANCIAL_TENANT_MISMATCH',
      );
      const client = await app.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT set_config($1,$2,true)', ['app.tenant_id', tenantA]);
        const inside = await client.query('SELECT public.gcos_financial_get_event($1,$2,$3) p', [tenantA, scope, idemKey]);
        assert(inside.rows[0].p !== null, 'TENANT_CONTEXT_INSIDE_MISSING');
        await client.query('COMMIT');
        await expectError(
          () => client.query('SELECT public.gcos_financial_get_event($1,$2,$3) p', [tenantA, scope, idemKey]),
          'FINANCIAL_TENANT_MISMATCH',
        );
      } finally {
        client.release();
      }
      return { cross_tenant_read: 'DENIED', context_after_commit: 'CLEARED' };
    });

    await check('C03_platform_event_idempotency', async () => {
      const pScope = 'pg16-platform';
      const pKey = uid('P');
      const pd = digest('platform-event');
      const platformEventId = uid('E');
      const payload = {
        eventId: platformEventId, ownerScope: 'PLATFORM', eventType: 'RECONCILIATION', sourceDomain: 'RECONCILIATION',
        externalReference: pKey, idempotencyScope: pScope, idempotencyKey: pKey,
        digest: pd, amountMinor: '0', currency: 'USD',
        effectiveAt: '2026-12-03T00:00:00Z', policyVersion: 1, payloadSha256: digest(pKey),
      };
      const first = await withPlatform(async (client) => {
        const q = await client.query('SELECT public.gcos_financial_record_event($1::jsonb) p', [JSON.stringify(payload)]);
        return q.rows[0].p;
      });
      assert(first && first.ownerScope === 'PLATFORM', 'PLATFORM_EVENT_NOT_CREATED');
      const dup = await withPlatform(async (client) => {
        const q = await client.query('SELECT public.gcos_financial_record_event($1::jsonb) p', [JSON.stringify(payload)]);
        return q.rows[0].p;
      });
      assert(dup.eventId === first.eventId, 'PLATFORM_DUPLICATE_CHANGED');
      await expectError(
        () => withPlatform(async (client) => {
          await client.query('SELECT public.gcos_financial_record_event($1::jsonb)', [JSON.stringify({ ...payload, digest: digest('platform-conflict') })]);
        }),
        'FINANCIAL_EVENT_DIGEST_CONFLICT',
      );
      return { eventId: first.eventId, owner_scope: 'PLATFORM', duplicate_noop: true };
    });

    await check('C05_platform_guc_forgery_denied', async () => {
      const visible = await withAppTenant(tenantA, async (client) => {
        await client.query("SELECT set_config('app.financial_platform','1',true)");
        const q = await client.query('SELECT public.gcos_financial_platform_visible() v');
        return q.rows[0].v;
      });
      assert(visible === false, 'APP_ROLE_PLATFORM_GUC_FORGERY_ACCEPTED');
      await expectError(
        () => withAppTenant(tenantA, async (client) => {
          await client.query("SELECT set_config('app.financial_platform','1',true)");
          await client.query('SELECT public.gcos_financial_idempotency_insert($1::jsonb)', [JSON.stringify({
            idempotencyKey: { scope: 'pg16-platform-forge', tenantId: '', key: uid('X') },
            requestHash: digest('forged'), firstEventId: uid('E'), outcome: 'INSERTED',
          })]);
        }),
        'FINANCIAL_PLATFORM_CONTEXT_REQUIRED',
      );
      return { guc_forgery: 'DENIED', session_user_checked: true };
    });

    let journal = null;
    const jScope = 'pg16-journal';
    const jKey = uid('J');
    const jDigest = digest('journal-balanced');
    await check('C04_journal_balanced_post_and_duplicate', async () => {
      journal = await withAppTenant(tenantA, async (client) => {
        const payload = journalPayload(tenantA, eventA.eventId, jScope, jKey, jDigest, balancedLines('100'));
        const q = await client.query('SELECT public.gcos_financial_post_journal($1::jsonb) p', [JSON.stringify(payload)]);
        return q.rows[0].p;
      });
      assert(journal.journalId, 'JOURNAL_NOT_RETURNED');
      assert(journal.draft.lines.length === 2, 'JOURNAL_LINE_COUNT_INVALID');
      const dup = await withAppTenant(tenantA, async (client) => {
        const payload = journalPayload(tenantA, eventA.eventId, jScope, jKey, jDigest, balancedLines('100'));
        payload.journalId = uid('J');
        const q = await client.query('SELECT public.gcos_financial_post_journal($1::jsonb) p', [JSON.stringify(payload)]);
        return q.rows[0].p;
      });
      assert(dup.journalId === journal.journalId, 'JOURNAL_DUPLICATE_CHANGED');
      await expectError(
        () => withAppTenant(tenantA, async (client) => {
          const payload = journalPayload(tenantA, eventA.eventId, jScope, jKey, digest('journal-conflict'), balancedLines('100'));
          payload.journalId = uid('J');
          await client.query('SELECT public.gcos_financial_post_journal($1::jsonb)', [JSON.stringify(payload)]);
        }),
        'FINANCIAL_JOURNAL_DIGEST_CONFLICT',
      );
      return { journalId: journal.journalId, lines: 2, duplicate_noop: true, digest_conflict: true };
    });

    await check('C06_journal_negative_constraints', async () => {
      async function postWith(key, lines, currency = 'USD', digestHex = null) {
        return withAppTenant(tenantA, async (client) => {
          const payload = journalPayload(tenantA, eventA.eventId, jScope, key, digestHex ?? digest(key), lines);
          payload.currency = currency;
          await client.query('SELECT public.gcos_financial_post_journal($1::jsonb)', [JSON.stringify(payload)]);
        });
      }
      await expectError(() => postWith(uid('J'), [
        { lineNo: 1, accountCode: '1200-BUYER-FEE-AR', direction: 'DEBIT', amountMinor: '100', currency: 'USD' },
        { lineNo: 2, accountCode: '4000-BUYER-FEE-REV', direction: 'CREDIT', amountMinor: '90', currency: 'USD' },
      ]), 'FINANCIAL_JOURNAL_NOT_BALANCED');
      await expectError(() => postWith(uid('J'), [
        { lineNo: 1, accountCode: '1200-BUYER-FEE-AR', direction: 'DEBIT', amountMinor: '100', currency: 'EUR' },
        { lineNo: 2, accountCode: '4000-BUYER-FEE-REV', direction: 'CREDIT', amountMinor: '100', currency: 'USD' },
      ]), 'FINANCIAL_JOURNAL_CURRENCY_MISMATCH');
      await expectError(() => postWith(uid('J'), [
        { lineNo: 1, accountCode: '9000-MERCHANT-PROCEEDS-OBS', direction: 'DEBIT', amountMinor: '100', currency: 'USD' },
        { lineNo: 2, accountCode: '4000-BUYER-FEE-REV', direction: 'CREDIT', amountMinor: '100', currency: 'USD' },
      ]), 'FINANCIAL_ACCOUNT_NOT_POSTABLE');
      await expectError(() => postWith(uid('J'), [
        { lineNo: 1, accountCode: '1200-BUYER-FEE-AR', direction: 'DEBIT', amountMinor: '100', currency: 'USD' },
        { lineNo: 1, accountCode: '4000-BUYER-FEE-REV', direction: 'CREDIT', amountMinor: '100', currency: 'USD' },
      ]), 'FINANCIAL_JOURNAL_LINES_INVALID');
      return { unbalanced: 'REJECTED', mixed_currency: 'REJECTED', memo_account: 'REJECTED', duplicate_line_no: 'REJECTED' };
    });

    await check('C07_journal_append_only', async () => {
      await expectError(
        () => admin.query(`UPDATE public.journal SET journal_type='CHANGED' WHERE journal_id=$1`, [journal.journalId]),
        'FINANCIAL_ROW_IMMUTABLE',
      );
      await expectError(
        () => admin.query(`DELETE FROM public.journal WHERE journal_id=$1`, [journal.journalId]),
        'FINANCIAL_ROW_IMMUTABLE',
      );
      return { update: 'DENIED', delete: 'DENIED' };
    });

    await check('C08_reversal_state_generation_fencing', async () => {
      const state = {
        originalJournalId: journal.journalId, currency: 'USD', feeType: 'BUYER_FEE',
        Rcum: '40', rBPrev: '20', rMPrev: '20',
        providerEvidenceDigest: digest('refund-evidence-1'), generation: 1,
        roundingDeltaScaledB: '0', roundingDeltaScaledM: '0',
      };
      await withAppTenant(tenantA, async (client) => {
        await client.query('SELECT public.gcos_financial_upsert_reversal_state($1::jsonb)', [JSON.stringify(state)]);
      });
      const stale = { ...state, Rcum: '60', providerEvidenceDigest: digest('refund-stale'), generation: 1 };
      await withAppTenant(tenantA, async (client) => {
        await client.query('SELECT public.gcos_financial_upsert_reversal_state($1::jsonb)', [JSON.stringify(stale)]);
      });
      const current = await withAppTenant(tenantA, async (client) => {
        const q = await client.query('SELECT public.gcos_financial_get_reversal_state($1,$2,$3,$4) p', [journal.journalId, 'USD', 'BUYER_FEE', false]);
        return q.rows[0].p;
      });
      assert(current.Rcum === '40', 'STALE_GENERATION_OVERWROTE_STATE');
      const newer = { ...state, Rcum: '80', providerEvidenceDigest: digest('refund-newer'), generation: 2 };
      await withAppTenant(tenantA, async (client) => {
        await client.query('SELECT public.gcos_financial_upsert_reversal_state($1::jsonb)', [JSON.stringify(newer)]);
      });
      const after = await withAppTenant(tenantA, async (client) => {
        const q = await client.query('SELECT public.gcos_financial_get_reversal_state($1,$2,$3,$4) p', [journal.journalId, 'USD', 'BUYER_FEE', false]);
        return q.rows[0].p;
      });
      assert(after.Rcum === '80' && after.generation === 2, 'NEWER_GENERATION_NOT_APPLIED');
      return { stale_generation: 'IGNORED', newer_generation: 'APPLIED', generation: 2 };
    });

    await check('C09_refund_account_direction', async () => {
      const base = {
        originalJournalId: journal.journalId, arOutstandingMinor: '100', providerRefundConfirmed: true,
        providerFundSource: 'GCOS_SETTLEMENT_RECEIVABLE', gcosFeePortionMinor: '100', delta: '100',
        originalArCode: '1200-BUYER-FEE-AR', contraRevenueCode: '4100-BUYER-FEE-CONTRA',
        settlementReceivableCode: '1300-GCOS-CASH-CLEARING',
      };
      const unconfirmed = await withAppTenant(tenantA, async (client) => {
        const q = await client.query('SELECT debit, credit FROM public.gcos_financial_resolve_reversal_accounts($1::jsonb)', [JSON.stringify({ ...base, providerRefundConfirmed: false })]);
        return q.rows[0];
      });
      assert(unconfirmed.debit === 'NO_JOURNAL' && unconfirmed.credit === 'NO_JOURNAL', 'UNCONFIRMED_REFUND_POSTED');
      const outstanding = await withAppTenant(tenantA, async (client) => {
        const q = await client.query('SELECT debit, credit FROM public.gcos_financial_resolve_reversal_accounts($1::jsonb)', [JSON.stringify(base)]);
        return q.rows[0];
      });
      assert(outstanding.debit === '4100-BUYER-FEE-CONTRA' && outstanding.credit === '1200-BUYER-FEE-AR', 'AR_DIRECTION_INVALID');
      const settled = await withAppTenant(tenantA, async (client) => {
        const q = await client.query('SELECT debit, credit FROM public.gcos_financial_resolve_reversal_accounts($1::jsonb)', [JSON.stringify({ ...base, arOutstandingMinor: '10' })]);
        return q.rows[0];
      });
      assert(settled.credit === '1300-GCOS-CASH-CLEARING', 'SETTLED_AR_WRONGLY_CREDITED');
      await expectError(
        () => withAppTenant(tenantA, async (client) => {
          await client.query('SELECT * FROM public.gcos_financial_resolve_reversal_accounts($1::jsonb)', [JSON.stringify({ ...base, providerFundSource: 'UNKNOWN' })]);
        }),
        'PROVIDER_FUND_SOURCE_UNKNOWN',
      );
      await expectError(
        () => withAppTenant(tenantA, async (client) => {
          await client.query('SELECT * FROM public.gcos_financial_resolve_reversal_accounts($1::jsonb)', [JSON.stringify({ ...base, providerFundSource: 'MERCHANT_PROCEEDS' })]);
        }),
        'GCOS_FEE_FROM_MERCHANT_PROCEEDS_NEEDS_POLICY',
      );
      return { unconfirmed: 'NO_JOURNAL', ar_outstanding_credit: outstanding.credit, ar_settled_credit: settled.credit };
    });

    await check('C10_refund_math_domain_regression', async () => {
      assert(roundHalfUp(5n, 2n) === 3n, 'ROUND_HALF_UP_INVALID');
      const targets = computeRefundTargets({ P0: 1000n, B0: 100n, M0: 60n, Rcum: 500n, rBPrev: 0n, rMPrev: 0n });
      assert(targets.rBTarget === 50n && targets.rMTarget === 30n, 'REFUND_TARGETS_INVALID');
      let over = false;
      try { computeRefundTargets({ P0: 1000n, B0: 100n, M0: 60n, Rcum: 1001n, rBPrev: 0n, rMPrev: 0n }); } catch (e) { over = String(e.message).includes('REVERSAL_LIMIT_EXCEEDED'); }
      assert(over, 'OVER_REFUND_NOT_REJECTED');
      let negative = false;
      try { decideReversalAccount({ originalJournalId: journal.journalId, arOutstandingMinor: '0', providerRefundConfirmed: true, providerFundSource: 'GCOS_CASH_CLEARING', gcosFeePortionMinor: '1', delta: '-1', originalArCode: '1200-BUYER-FEE-AR', contraRevenueCode: '4100-BUYER-FEE-CONTRA' }); } catch (e) { negative = true; }
      const d = decideReversalAccount({ originalJournalId: journal.journalId, arOutstandingMinor: '0', providerRefundConfirmed: true, providerFundSource: 'GCOS_CASH_CLEARING', gcosFeePortionMinor: '1', delta: '0', originalArCode: '1200-BUYER-FEE-AR', contraRevenueCode: '4100-BUYER-FEE-CONTRA' });
      assert(d.kind === 'NO_JOURNAL', 'NONPOSITIVE_DELTA_NOT_NO_JOURNAL');
      return { round_half_up: 'PASS', scaled_targets: { rB: targets.rBTarget.toString(), rM: targets.rMTarget.toString() }, over_refund: 'REJECTED', nonpositive_delta: 'NO_JOURNAL' };
    });

    await check('C11_same_transaction_commit_and_rollback', async () => {
      const committedKey = uid('C');
      const committedEventId = uid('E');
      await withAppTenant(tenantA, async (client) => {
        await client.query('BEGIN');
        await client.query('SELECT set_config($1,$2,true)', ['app.tenant_id', tenantA]);
        await client.query('SELECT public.gcos_financial_record_event($1::jsonb)', [JSON.stringify({ ...eventPayload(tenantA, 'pg16-tx', committedKey, digest(committedKey)), eventId: committedEventId })]);
        await client.query('COMMIT');
      });
      const rolledKey = uid('R');
      const rolledEventId = uid('E');
      await withAppTenant(tenantA, async (client) => {
        await client.query('BEGIN');
        await client.query('SELECT set_config($1,$2,true)', ['app.tenant_id', tenantA]);
        await client.query('SELECT public.gcos_financial_record_event($1::jsonb)', [JSON.stringify({ ...eventPayload(tenantA, 'pg16-tx', rolledKey, digest(rolledKey)), eventId: rolledEventId })]);
        await client.query('ROLLBACK');
      });
      const committed = await withAppTenant(tenantA, async (client) => {
        const q = await client.query('SELECT public.gcos_financial_get_event($1,$2,$3) p', [tenantA, 'pg16-tx', committedKey]);
        return q.rows[0].p;
      });
      const rolled = await withAppTenant(tenantA, async (client) => {
        const q = await client.query('SELECT public.gcos_financial_get_event($1,$2,$3) p', [tenantA, 'pg16-tx', rolledKey]);
        return q.rows[0].p;
      });
      assert(committed && committed.eventId === committedEventId, 'COMMITTED_EVENT_MISSING');
      assert(rolled === null, 'ROLLED_BACK_EVENT_VISIBLE');
      return { committed: true, rolled_back: true };
    });

    await check('C12_unknown_recovery_classification', async () => {
      const svc = new LedgerRecoveryService();
      const allTrue = {
        financialEvent: true, orderPaid: true, entitlement: true, bridge: true, journal: true,
        journalLines: true, stateTransition: true, idempotency: true, audit: true,
      };
      const allFalse = Object.fromEntries(Object.keys(allTrue).map((k) => [k, false]));
      const partial = { ...allTrue, audit: false };
      assert(svc.classify(allTrue).kind === 'CONFIRMED_COMMITTED', 'ALL_PRESENT_CLASSIFICATION_INVALID');
      assert(svc.classify(allFalse).kind === 'RETRY_ALLOWED', 'ALL_ABSENT_CLASSIFICATION_INVALID');
      assert(svc.classify(partial).kind === 'FAIL_CLOSED', 'PARTIAL_CLASSIFICATION_INVALID');
      return { all_present: 'CONFIRMED_COMMITTED', all_absent: 'RETRY_ALLOWED', partial: 'FAIL_CLOSED' };
    });

    // C13/C14 directly exercise the two DEFINER functions whose unparenthesized
    // JSONB concatenation caused the earlier P0 SQLSTATE 42883 defect. They are
    // intentionally not reached indirectly through posting services.
    await check('C13_direct_write_audit_definer', async () => {
      const auditId = uid('AU');
      const afterDigest = digest('pg16-direct-audit-probe');
      const targetTable = 'financial_event';
      const targetId = eventA.eventId;
      const payload = {
        auditId, ownerScope: 'TENANT', tenantId: tenantA, actorId: uid('AC'),
        action: 'PG16_DIRECT_AUDIT_PROBE', targetTable, targetId,
        afterDigest, reasonCode: 'PG16_RUNTIME_PROBE', policyVersion: 1, requestId: uid('RQ'),
      };
      const sql = 'SELECT public.gcos_financial_write_audit($1::jsonb)';
      await withAppTenant(tenantA, (client) => client.query(sql, [JSON.stringify(payload)]));
      await withAppTenant(tenantA, (client) => client.query(sql, [JSON.stringify(payload)]));
      const expectedAuditId = crypto.createHash('md5')
        .update(`financial-audit:${auditId}:${targetTable}:${targetId}:${afterDigest}`)
        .digest('hex').slice(0, 26);
      const q = await admin.query(
        `SELECT audit_id::text AS audit_id, action, after_digest::text AS after_digest
           FROM public.financial_audit_log WHERE tenant_id=$1 AND audit_id=$2`,
        [tenantA, expectedAuditId],
      );
      assert(q.rowCount === 1, `AUDIT_ROW_COUNT_INVALID:${q.rowCount}:${expectedAuditId}`);
      assert(q.rows[0].action === 'PG16_DIRECT_AUDIT_PROBE', 'AUDIT_ACTION_INVALID');
      assert(q.rows[0].after_digest === afterDigest, 'AUDIT_DIGEST_INVALID');
      return { audit_id: expectedAuditId, action: q.rows[0].action, duplicate_noop: true };
    });

    await check('C14_direct_record_observation_definer', async () => {
      const payloadSha256 = digest('pg16-direct-observation-probe');
      const accountCode = '9000-MERCHANT-PROCEEDS-OBS';
      const payload = {
        tenantId: tenantA, accountCode, sourceEventId: eventA.eventId,
        amountMinor: '1000', currency: 'USD', providerReference: 'pg16-direct-observation',
        payloadSha256,
      };
      const sql = 'SELECT public.gcos_financial_record_observation($1::jsonb)';
      await withAppTenant(tenantA, (client) => client.query(sql, [JSON.stringify(payload)]));
      await withAppTenant(tenantA, (client) => client.query(sql, [JSON.stringify(payload)]));
      const expectedObservationId = crypto.createHash('md5')
        .update(`financial-observation:${eventA.eventId}:${accountCode}:${payloadSha256}`)
        .digest('hex').slice(0, 26);
      const q = await admin.query(
        `SELECT observation_id::text AS observation_id, account_code, amount_minor::text AS amount_minor
           FROM public.financial_observation WHERE tenant_id=$1 AND observation_id=$2`,
        [tenantA, expectedObservationId],
      );
      assert(q.rowCount === 1, `OBSERVATION_ROW_COUNT_INVALID:${q.rowCount}`);
      assert(q.rows[0].account_code === accountCode, 'OBSERVATION_ACCOUNT_INVALID');
      assert(q.rows[0].amount_minor === '1000', 'OBSERVATION_AMOUNT_INVALID');
      await expectError(
        () => withAppTenant(tenantA, (client) => client.query(sql,
          [JSON.stringify({ ...payload, accountCode: '1200-BUYER-FEE-AR' })])),
        'FINANCIAL_OBSERVATION_ACCOUNT_INVALID',
      );
      return { observation_id: expectedObservationId, account_code: accountCode, duplicate_noop: true, postable_account_rejected: true };
    });
  } catch (error) {
    result.top_level_failure = { message: error && error.message ? error.message : String(error), code: error && error.code ? error.code : null };
  } finally {
    result.finished_at = new Date().toISOString();
    const passed = result.checks.filter((c) => c.status === 'PASS').length;
    const failed = result.checks.filter((c) => c.status === 'FAIL').length;
    result.summary = { total: result.checks.length, passed, failed };
    result.status = failed === 0 && !result.top_level_failure ? 'PASS' : 'FAIL';
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n', 'utf8');
    process.stdout.write(JSON.stringify({ status: result.status, summary: result.summary, out: OUT, failure: result.top_level_failure ?? null }, null, 2) + '\n');
    await admin.end();
    await app.end();
    if (result.status !== 'PASS') process.exitCode = 1;
  }
}

main();
