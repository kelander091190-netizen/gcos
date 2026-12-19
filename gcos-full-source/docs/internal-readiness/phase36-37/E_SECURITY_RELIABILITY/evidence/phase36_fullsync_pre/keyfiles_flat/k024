import { readFileSync } from 'node:fs';
import { APP_DB_PASSWORD_ENV_KEY, isNonEmptyString, mapAppPasswordEnvKey } from './db-env-keys';

/**
 * GCOS test-only database configuration (fail-closed).
 *
 * This is the SINGLE, validated entry point for database integration tests.
 * It is intentionally isolated from the production `DatabaseModule`:
 * production connection helpers (buildConnectionString / DatabaseModule /
 * createDbPool) MUST NOT import this file. Only gated `*.test.ts` files call
 * `loadTestDbConfig()`, and only after their RUN_DB_TESTS gate is open.
 *
 * Security invariants (task GCOS-MVP05-S1-B-TEST-DATABASE-ISOLATION-IMPLEMENTATION-001):
 *  - The only test DB entry point is TEST_DATABASE_URL. No POSTGRES_DB fallback.
 *  - The database name must be in the explicit ALLOWED_TEST_DB_NAMES set.
 *  - App Pool and Admin Pool derive from the SAME TEST_DATABASE_URL.
 *  - App Pool user is fixed to gcos_app; its password comes only from APP_DB_PASSWORD.
 *  - Admin Pool uses the management credentials embedded in TEST_DATABASE_URL.
 *  - Admin user must not be gcos_app.
 *  - Missing / malformed / illegal target => fail closed (throw); never fall back.
 *  - This module never logs a credential or a full connection string.
 */

/** Legacy fail-closed test database name. */
export const TEST_DB_NAME = 'gcos_test';
/** Frozen GCOS MVP-05 S2 isolated database; identity preserved, never renamed. */
export const FROZEN_TEST_DB_NAME = 'gcos_mvp05_s2_test';
/** Isolated runtime-integration database authorized by RT-INTEGRATION-001. */
export const RT_INTEGRATION_TEST_DB_NAME = 'gcos_mvp05_rt_test';
/** Phase 7 MFA real-factor runtime database (isolated PG16, additive allowlist entry). */
export const PHASE7_MFA_TEST_DB_NAME = 'gcos_phase7_mfa_pg16_rt_001';
/**
 * Dedicated clone used to certify the PLATFORM_OWNER lifecycle (DEF-OWNER-REVOKE-GRANT).
 * Additive entry, same rule as PHASE7_MFA_TEST_DB_NAME: it exists so the owner-lifecycle
 * suite can run against a database that is (a) correctly migrated and (b) disposable.
 * gcos_mvp05_s2_test is NOT usable for this suite: it carries two orphan legacy
 * overloads of the lifecycle functions and has no migration registry table.
 */
export const OWNER_LIFECYCLE_AUDIT_TEST_DB_NAME = 'gcos_owner_revoke_audit_003';
/**
 * Dedicated clone used to certify the buyer checkout runtime path (D-7 / B-02..B-03).
 * Additive entry, same rule as the two above. gcos_mvp05_s2_test is NOT usable here:
 * it is a 36-table partial baseline that never received 0016, so it has no
 * buyer_session / buyer_claim_rate / buyer_audit_log. This clone is
 * s2_test + 0016 (an authorised, pre-existing migration) and nothing else.
 */
export const BUYER_CHECKOUT_RT_TEST_DB_NAME = 'gcos_buyer_rt_006';
/**
 * Full-migration isolated verification database (0001..0042 + 0045, minus 0043/0044).
 * Additive entry: it exists because both legacy baselines are partial (36 / 53 tables),
 * which made refund persistence, merchant-team audit and buyer runtime unverifiable.
 * Built on a dedicated PG16 instance so the cluster role graph cannot contaminate
 * migration preconditions. Never a production target.
 */
export const FULL_MIGRATION_VERIFY_DB_NAME = 'gcos_full_mig_verify_008';
/** Explicit allowlist. Any other database target fails closed. */
export const ALLOWED_TEST_DB_NAMES: ReadonlySet<string> = new Set([
  TEST_DB_NAME,
  FROZEN_TEST_DB_NAME,
  RT_INTEGRATION_TEST_DB_NAME,
  PHASE7_MFA_TEST_DB_NAME,
  OWNER_LIFECYCLE_AUDIT_TEST_DB_NAME,
  BUYER_CHECKOUT_RT_TEST_DB_NAME,
  FULL_MIGRATION_VERIFY_DB_NAME,
]);
export const APP_DB_USER = 'gcos_app';

const ALLOWED_PROTOCOLS = new Set(['postgresql:', 'postgres:']);
const DANGEROUS_MARKERS = ['gcos_dev', 'staging', 'production'] as const;

export type TestDbConfigErrorCode =
  | 'TEST_DATABASE_URL_REQUIRED'
  | 'APP_DB_PASSWORD_REQUIRED'
  | 'CONNECTION_STRING_INVALID'
  | 'DANGEROUS_DB_TARGET'
  | 'TEST_DB_NAME_NOT_ALLOWED'
  | 'ADMIN_USER_NOT_ALLOWED'
  | 'POOL_TARGET_MISMATCH'
  | 'TEST_DB_ENV_FILE_UNREADABLE';

/** Stable, code-bearing error. Messages never contain URLs, passwords or credentials. */
export class TestDbConfigError extends Error {
  readonly code: TestDbConfigErrorCode;

  constructor(code: TestDbConfigErrorCode, message: string) {
    super(message);
    this.name = 'TestDbConfigError';
    this.code = code;
    Object.setPrototypeOf(this, TestDbConfigError.prototype);
  }
}

export interface TestDbConfig {
  appConnectionString: string;
  adminConnectionString: string;
  database: string;
  host: string;
  port: string;
}

const TEST_DATABASE_URL_ENV_KEY = 'TEST_DATABASE_URL' as const;
const TEST_DB_ENV_KEYS = [TEST_DATABASE_URL_ENV_KEY, APP_DB_PASSWORD_ENV_KEY] as const;
type TestDbEnvKey = (typeof TEST_DB_ENV_KEYS)[number];

export interface TestDbEnvFileLoadResult {
  loaded: readonly TestDbEnvKey[];
}

/**
 * Parse a test-only env file. CLEANUP-REPAIR-003 constraints:
 *  - only CRLF and lone CR line endings are normalized to LF;
 *  - values are taken byte-for-byte after '=': no trim, no quote stripping,
 *    no alteration of internal or leading/trailing spaces;
 *  - full-line comments and blank lines are skipped; inline '#' is data;
 *  - only the two fail-closed connection keys are recognized;
 *  - nothing is logged, so no credential can reach stdout/stderr.
 */
export function parseTestDbEnvFile(contents: string): Partial<Record<TestDbEnvKey, string>> {
  const normalized = contents.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const canonical: Partial<Record<TestDbEnvKey, string>> = {};
  const aliasFallback: Partial<Record<TestDbEnvKey, string>> = {};

  for (const line of normalized.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1);
    const target: TestDbEnvKey | undefined =
      key === TEST_DATABASE_URL_ENV_KEY ? TEST_DATABASE_URL_ENV_KEY : mapAppPasswordEnvKey(key);
    if (target === undefined) continue;

    if (key === target) {
      canonical[target] = value;
    } else if (aliasFallback[target] === undefined) {
      aliasFallback[target] = value;
    }
  }

  // A canonical key always wins; APP_PASSWORD is only a fallback alias.
  for (const key of TEST_DB_ENV_KEYS) {
    if (canonical[key] === undefined && aliasFallback[key] !== undefined) {
      canonical[key] = aliasFallback[key];
    }
  }
  return canonical;
}

/**
 * Load only TEST_DATABASE_URL / APP_DB_PASSWORD from an explicit env-file path.
 * The caller stays fail-closed: loadTestDbConfig() still validates everything
 * and no POSTGRES_* fallback is introduced. Errors never include file contents.
 */
export function loadTestDbEnvFile(
  filePath: string,
  env: NodeJS.ProcessEnv = process.env,
): TestDbEnvFileLoadResult {
  let contents: string;
  try {
    contents = readFileSync(filePath, 'utf8');
  } catch {
    throw new TestDbConfigError(
      'TEST_DB_ENV_FILE_UNREADABLE',
      'TEST_DB_ENV_FILE could not be read.',
    );
  }

  const parsed = parseTestDbEnvFile(contents);
  const loaded: TestDbEnvKey[] = [];
  for (const key of TEST_DB_ENV_KEYS) {
    const value = parsed[key];
    if (value !== undefined) {
      env[key] = value;
      loaded.push(key);
    }
  }
  return { loaded };
}

/** Extract the database segment from a URL pathname. Query params live in URL.search. */
function dbNameFromPathname(pathname: string): string {
  return pathname.replace(/^\//, '');
}

/** Case-insensitive forbidden-marker check on raw AND percent-decoded forms. */
function hasDangerousMarker(value: string): boolean {
  const candidates = [value.toLowerCase()];
  try {
    candidates.push(decodeURIComponent(value).toLowerCase());
  } catch {
    // Malformed percent sequences are normally rejected by the URL parser.
  }
  return candidates.some((candidate) =>
    DANGEROUS_MARKERS.some((marker) => candidate.includes(marker)),
  );
}

/**
 * Load and validate the test database configuration as a pure function.
 * Only TEST_DATABASE_URL and APP_DB_PASSWORD are read. POSTGRES_DB /
 * POSTGRES_PASSWORD / POSTGRES_USER are deliberately never consulted.
 *
 * Validation order (fail-closed at the first violation):
 *   1. required variables        -> *_REQUIRED
 *   2. URL format / required fields -> CONNECTION_STRING_INVALID
 *   3. forbidden target markers  -> DANGEROUS_DB_TARGET
 *   4. explicit db-name allowlist -> TEST_DB_NAME_NOT_ALLOWED
 *   5. admin user == gcos_app    -> ADMIN_USER_NOT_ALLOWED
 *   6. app/admin target mismatch -> POOL_TARGET_MISMATCH
 */
export function loadTestDbConfig(env: NodeJS.ProcessEnv = process.env): TestDbConfig {
  // 1. Required variables: no defaults, no POSTGRES_* fallback.
  const rawUrl = env[TEST_DATABASE_URL_ENV_KEY];
  if (!isNonEmptyString(rawUrl)) {
    throw new TestDbConfigError(
      'TEST_DATABASE_URL_REQUIRED',
      'TEST_DATABASE_URL must be explicitly set for DB integration tests.',
    );
  }
  const appPassword = env[APP_DB_PASSWORD_ENV_KEY];
  if (!isNonEmptyString(appPassword)) {
    throw new TestDbConfigError(
      'APP_DB_PASSWORD_REQUIRED',
      'APP_DB_PASSWORD must be explicitly set for DB integration tests.',
    );
  }

  // 2. URL format + required fields (URL object, never regex path replacement).
  let base: URL;
  try {
    base = new URL(rawUrl);
  } catch {
    throw new TestDbConfigError(
      'CONNECTION_STRING_INVALID',
      'TEST_DATABASE_URL is not a valid URL.',
    );
  }
  if (!ALLOWED_PROTOCOLS.has(base.protocol)) {
    throw new TestDbConfigError(
      'CONNECTION_STRING_INVALID',
      'TEST_DATABASE_URL must use a PostgreSQL protocol.',
    );
  }
  // The URL parser leaves an absent field as an empty string.
  if (!base.hostname || !base.port || !base.username || !base.password) {
    throw new TestDbConfigError(
      'CONNECTION_STRING_INVALID',
      'TEST_DATABASE_URL must include hostname, port, username and password.',
    );
  }
  const pathDb = dbNameFromPathname(base.pathname);
  if (!pathDb) {
    throw new TestDbConfigError(
      'CONNECTION_STRING_INVALID',
      'TEST_DATABASE_URL must include a database path.',
    );
  }

  // 3. Forbidden target markers, case-insensitive, on protocol/user/host/path.
  const partsToInspect = [base.protocol, base.username, base.hostname, base.pathname];
  if (partsToInspect.some(hasDangerousMarker)) {
    throw new TestDbConfigError(
      'DANGEROUS_DB_TARGET',
      'TEST_DATABASE_URL targets a forbidden database environment.',
    );
  }

  // 4. Explicit database-name allowlist (query params such as sslmode=disable are allowed).
  if (!ALLOWED_TEST_DB_NAMES.has(pathDb)) {
    throw new TestDbConfigError(
      'TEST_DB_NAME_NOT_ALLOWED',
      'TEST database name is not in the explicit allowlist.',
    );
  }

  // 5. Admin user must not be gcos_app.
  const adminUser = decodeURIComponent(base.username);
  if (adminUser.toLowerCase() === APP_DB_USER) {
    throw new TestDbConfigError(
      'ADMIN_USER_NOT_ALLOWED',
      'TEST_DATABASE_URL admin user must not be gcos_app.',
    );
  }

  // 6. Derive App / Admin connection strings from the SAME validated base URL.
  //    App: fixed gcos_app user + APP_DB_PASSWORD only.
  const appUrl = new URL(base.toString());
  appUrl.username = APP_DB_USER;
  appUrl.password = appPassword;
  appUrl.pathname = `/${pathDb}`;

  //    Admin: credentials unchanged from TEST_DATABASE_URL (management role).
  const adminUrl = new URL(base.toString());
  adminUrl.pathname = `/${pathDb}`;

  // 7. Cross-check that App and Admin target the same database, host and port.
  const appTarget = {
    database: dbNameFromPathname(appUrl.pathname),
    host: appUrl.hostname,
    port: appUrl.port,
  };
  const adminTarget = {
    database: dbNameFromPathname(adminUrl.pathname),
    host: adminUrl.hostname,
    port: adminUrl.port,
  };
  if (
    appTarget.database !== adminTarget.database ||
    appTarget.host !== adminTarget.host ||
    appTarget.port !== adminTarget.port
  ) {
    throw new TestDbConfigError(
      'POOL_TARGET_MISMATCH',
      'App and Admin pools must target the same database, host and port.',
    );
  }

  return {
    appConnectionString: appUrl.toString(),
    adminConnectionString: adminUrl.toString(),
    database: appTarget.database,
    host: appTarget.host,
    port: appTarget.port,
  };
}
