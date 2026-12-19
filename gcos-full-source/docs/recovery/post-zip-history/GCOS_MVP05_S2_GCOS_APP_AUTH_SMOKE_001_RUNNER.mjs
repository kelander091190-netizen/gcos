/**
 * GCOS-MVP05-S2-GCOS-APP-AUTH-SMOKE-001 — 单次认证探测执行器
 *
 * 安全契约：
 *  - 口令仅由既有 test-db.config.ts 的 loadTestDbEnvFile() 从 db.env 读入，
 *    并写入一个**专用的独立对象**（不写 process.env），全程仅存于进程内存。
 *  - 口令不出现在 argv、stdout、stderr、日志、报告或证据文件。
 *  - 单次 pg.Client，单次 connect()，无重试、无连接池。
 *  - 认证成功后仅执行 BEGIN READ ONLY / 三条查询 / ROLLBACK / end()。
 *
 * 用法：
 *   node GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_RUNNER.mjs --preflight
 *   node GCOS_MVP05_S2_GCOS_APP_AUTH_SMOKE_001_RUNNER.mjs --execute
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const API_DIR = '<AUTHORITY_WORKSPACE>/apps/api';
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const CONFIG_TS = path.join(API_DIR, 'src', 'db', 'test-db.config.ts');

// 任务书固定项
const FIXED = {
  host: '127.0.0.1',
  port: 55432,
  user: 'gcos_app',
  database: 'gcos_mvp05_s2_test',
};

const MODE_PREFLIGHT = process.argv.includes('--preflight');
const MODE_EXECUTE = process.argv.includes('--execute');

let SECRET = '';
let CONNECT_CALLS = 0;
let RETRY_COUNT = 0;

/** 把任何可能的口令痕迹替换为占位符。 */
function redact(text) {
  if (typeof text !== 'string') return String(text);
  let out = text;
  if (SECRET.length > 0) {
    out = out.split(SECRET).join('<REDACTED>');
    try {
      out = out.split(encodeURIComponent(SECRET)).join('<REDACTED>');
    } catch {
      /* ignore */
    }
  }
  // 兜底：抹掉任何 postgres URI 的凭证段
  out = out.replace(/(postgres(?:ql)?:\/\/)[^@\s]*@/gi, '$1<REDACTED>@');
  return out;
}

function log(line) {
  process.stdout.write(redact(line) + '\n');
}

function fail(code, message) {
  log(`RESULT=ERROR`);
  log(`FAULT_CODE=${code}`);
  log(`FAULT_MESSAGE=${message}`);
  process.exitCode = 2;
}

async function main() {
  if (!MODE_PREFLIGHT && !MODE_EXECUTE) {
    fail('MODE_REQUIRED', 'Specify --preflight or --execute.');
    return;
  }

  // ---- 1. 用既有解析逻辑读取 db.env，写入专用对象（不触碰 process.env） ----
  let loadTestDbEnvFile;
  try {
    ({ loadTestDbEnvFile } = await import(pathToFileURL(CONFIG_TS).href));
  } catch (e) {
    fail('CONFIG_IMPORT_FAILED', `${e && e.name}: ${e && e.message}`);
    return;
  }
  if (typeof loadTestDbEnvFile !== 'function') {
    fail('CONFIG_EXPORT_MISSING', 'loadTestDbEnvFile is not exported.');
    return;
  }

  const isolatedEnv = {};
  let loadedKeys;
  try {
    const r = loadTestDbEnvFile(ENV_FILE, isolatedEnv);
    loadedKeys = r.loaded;
  } catch (e) {
    fail('ENV_LOAD_FAILED', `${e && (e.code || e.name)}: ${e && e.message}`);
    return;
  }

  const secret = isolatedEnv.APP_DB_PASSWORD;
  if (typeof secret !== 'string' || secret.length === 0) {
    fail('APP_PASSWORD_MISSING', 'APP_DB_PASSWORD was not provided by db.env.');
    return;
  }
  SECRET = secret;

  log('=== CONFIG ===');
  log(`MODE=${MODE_PREFLIGHT ? 'PREFLIGHT' : 'EXECUTE'}`);
  log(`ENV_FILE_KEYS_LOADED=${loadedKeys.join(',')}`);
  log(`APP_DB_PASSWORD_PRESENT=yes`);
  log(`ENV_WRITTEN_TO_PROCESS_ENV=no`);
  log(`HOST=${FIXED.host}`);
  log(`PORT=${FIXED.port}`);
  log(`USER=${FIXED.user}`);
  log(`DATABASE=${FIXED.database}`);

  // ---- 2. 构造唯一 pg.Client（不连接） ----
  const req = createRequire(path.join(API_DIR, 'package.json'));
  let Client;
  try {
    ({ Client } = req('pg'));
  } catch (e) {
    fail('PG_IMPORT_FAILED', `${e && e.code}: ${e && e.message}`);
    return;
  }

  const client = new Client({
    host: FIXED.host,
    port: FIXED.port,
    user: FIXED.user,
    database: FIXED.database,
    password: secret,
    connectionTimeoutMillis: 10000,
  });

  // 防止连接断开后的未捕获 'error' 事件导致进程崩溃并输出内部状态
  client.on('error', (e) => {
    log(`CLIENT_ERROR_EVENT=${redact(`${e && e.code}: ${e && e.message}`)}`);
  });

  log(`PG_VERSION=${req('pg/package.json').version}`);
  log(`PG_CLIENT_INSTANCES=1`);
  log(`PG_POOL_CREATED=no`);

  if (MODE_PREFLIGHT) {
    log('');
    log('=== PREFLIGHT ===');
    log(`CLIENT_CONSTRUCTED=yes`);
    log(`CONNECT_CALLS=0`);
    log(`RESULT=PREFLIGHT_OK`);
    log('NOTE=No network connection attempted; no authentication performed.');
    await client.end().catch(() => {});
    return;
  }

  // ---- 3. 唯一一次 connect() ----
  log('');
  log('=== AUTH ATTEMPT (SINGLE) ===');
  const t0 = Date.now();
  CONNECT_CALLS += 1;
  try {
    await client.connect();
  } catch (e) {
    const ms = Date.now() - t0;
    log(`CONNECT_CALLS=1`);
    log(`RETRY_COUNT=0`);
    log(`ELAPSED_MS=${ms}`);
    log(`AUTH_RESULT=FAILED`);
    log(`SQLSTATE=${(e && (e.code || e.sqlState)) || '<none>'}`);
    log(`SEVERITY=${(e && e.severity) || '<none>'}`);
    log(`ERROR_MESSAGE=${redact((e && e.message) || '<none>')}`);
    log(`RESULT=FAIL`);
    log('NOTE=28P01 only indicates this authentication attempt failed; it does not by itself prove the stored verifier differs from APP_PASSWORD.');
    await client.end().catch(() => {});
    process.exitCode = 1;
    return;
  }
  const connectMs = Date.now() - t0;

  log(`CONNECT_CALLS=1`);
  log(`RETRY_COUNT=0`);
  log(`AUTH_RESULT=SUCCESS`);
  log(`CONNECT_ELAPSED_MS=${connectMs}`);

  // ---- 4. 只读三查询，BEGIN READ ONLY ... ROLLBACK ----
  log('');
  log('=== READ-ONLY IDENTITY ===');
  let ok = true;
  let currentUser = null;
  let currentDatabase = null;
  let readOnly = null;
  try {
    await client.query('BEGIN READ ONLY');

    const r1 = await client.query('SELECT current_user AS v');
    currentUser = r1.rows[0].v;
    log(`current_user=${currentUser}`);

    const r2 = await client.query('SELECT current_database() AS v');
    currentDatabase = r2.rows[0].v;
    log(`current_database=${currentDatabase}`);

    const r3 = await client.query('SHOW transaction_read_only');
    readOnly = r3.rows[0].transaction_read_only;
    log(`transaction_read_only=${readOnly}`);

    await client.query('ROLLBACK');
    log('TX_END=ROLLBACK');
  } catch (e) {
    ok = false;
    log(`QUERY_ERROR=${redact(`${e && e.code}: ${e && e.message}`)}`);
    await client.query('ROLLBACK').catch(() => {});
  } finally {
    await client.end().catch(() => {});
    log('CONNECTION=closed');
  }

  // ---- 5. 断言 ----
  log('');
  log('=== ASSERTIONS ===');
  const a1 = currentUser === 'gcos_app';
  const a2 = currentDatabase === 'gcos_mvp05_s2_test';
  const a3 = readOnly === 'on';
  log(`ASSERT_current_user_is_gcos_app=${a1}`);
  log(`ASSERT_current_database_is_gcos_mvp05_s2_test=${a2}`);
  log(`ASSERT_transaction_read_only_is_on=${a3}`);

  const pass = ok && a1 && a2 && a3;
  log(`RESULT=${pass ? 'PASS' : 'FAIL'}`);
  process.exitCode = pass ? 0 : 1;
}

main().catch((e) => {
  fail('UNEXPECTED', `${e && (e.code || e.name)}: ${e && e.message}`);
});
