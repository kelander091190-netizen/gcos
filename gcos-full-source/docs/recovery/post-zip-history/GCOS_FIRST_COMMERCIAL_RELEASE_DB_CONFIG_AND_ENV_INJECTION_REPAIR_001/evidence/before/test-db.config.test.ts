import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it, expect } from 'vitest';
import {
  loadTestDbConfig,
  loadTestDbEnvFile,
  parseTestDbEnvFile,
  TestDbConfigError,
  type TestDbConfigErrorCode,
  APP_DB_USER,
  TEST_DB_NAME,
  FROZEN_TEST_DB_NAME,
} from './test-db.config';

/**
 * PURE configuration tests. These NEVER open a PostgreSQL connection: they
 * call loadTestDbConfig() with injected env objects and assert on the returned
 * strings / thrown error codes. No URL below is contacted.
 */

const ADMIN_USER = 'gcos_owner';
const ADMIN_PASSWORD = 'owner-secret-not-a-real-credential';
const APP_PASSWORD = 'app-secret-not-a-real-credential';
const HOST = '127.0.0.1';
const PORT = '5432';

function baseEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    TEST_DATABASE_URL: `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/${TEST_DB_NAME}`,
    APP_DB_PASSWORD: APP_PASSWORD,
    ...overrides,
  };
}

function expectErrorCode(build: () => unknown, expected: TestDbConfigErrorCode): void {
  try {
    build();
    throw new Error(`EXPECTED_THROW:${expected}`);
  } catch (err) {
    expect(err).toBeInstanceOf(TestDbConfigError);
    expect((err as TestDbConfigError).code).toBe(expected);
  }
}

describe('loadTestDbConfig — happy path', () => {
  it('returns valid App/Admin config for a correct TEST_DATABASE_URL', () => {
    const cfg = loadTestDbConfig(baseEnv());
    const app = new URL(cfg.appConnectionString);
    const admin = new URL(cfg.adminConnectionString);

    expect(cfg.database).toBe(TEST_DB_NAME);
    expect(cfg.host).toBe(HOST);
    expect(cfg.port).toBe(PORT);
    expect(app.protocol).toBe('postgresql:');
    expect(app.username).toBe(APP_DB_USER);
    expect(app.password).toBe(APP_PASSWORD);
    expect(app.pathname).toBe(`/${TEST_DB_NAME}`);
    expect(admin.username).toBe(ADMIN_USER);
    expect(admin.password).toBe(ADMIN_PASSWORD);
    expect(admin.pathname).toBe(`/${TEST_DB_NAME}`);
    // Admin user must differ from the fixed App user.
    expect(admin.username).not.toBe(APP_DB_USER);
  });

  it('keeps a legal query parameter (sslmode=disable) without breaking db-name matching', () => {
    const cfg = loadTestDbConfig(
      baseEnv({
        TEST_DATABASE_URL: `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/${TEST_DB_NAME}?sslmode=disable`,
      }),
    );
    expect(new URL(cfg.appConnectionString).searchParams.get('sslmode')).toBe('disable');
    expect(new URL(cfg.adminConnectionString).searchParams.get('sslmode')).toBe('disable');
    expect(cfg.database).toBe(TEST_DB_NAME);
  });

  it('accepts the postgres: scheme alias', () => {
    const cfg = loadTestDbConfig(
      baseEnv({
        TEST_DATABASE_URL: `postgres://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/${TEST_DB_NAME}`,
      }),
    );
    expect(cfg.database).toBe(TEST_DB_NAME);
  });

  it('accepts the frozen isolated database gcos_mvp05_s2_test without renaming it', () => {
    const cfg = loadTestDbConfig(
      baseEnv({
        TEST_DATABASE_URL: `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/${FROZEN_TEST_DB_NAME}`,
      }),
    );
    const app = new URL(cfg.appConnectionString);
    const admin = new URL(cfg.adminConnectionString);
    expect(cfg.database).toBe(FROZEN_TEST_DB_NAME);
    expect(app.pathname).toBe(`/${FROZEN_TEST_DB_NAME}`);
    expect(admin.pathname).toBe(`/${FROZEN_TEST_DB_NAME}`);
    expect(app.username).toBe(APP_DB_USER);
    expect(admin.username).toBe(ADMIN_USER);
  });
});

describe('loadTestDbConfig — required variables', () => {
  it('rejects a missing TEST_DATABASE_URL', () => {
    expectErrorCode(
      () => loadTestDbConfig({ APP_DB_PASSWORD: APP_PASSWORD }),
      'TEST_DATABASE_URL_REQUIRED',
    );
  });

  it('rejects an empty TEST_DATABASE_URL', () => {
    expectErrorCode(
      () => loadTestDbConfig(baseEnv({ TEST_DATABASE_URL: '' })),
      'TEST_DATABASE_URL_REQUIRED',
    );
  });

  it('rejects a whitespace-only TEST_DATABASE_URL', () => {
    expectErrorCode(
      () => loadTestDbConfig(baseEnv({ TEST_DATABASE_URL: '   ' })),
      'TEST_DATABASE_URL_REQUIRED',
    );
  });

  it('rejects a missing APP_DB_PASSWORD', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig({
          TEST_DATABASE_URL: `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/${TEST_DB_NAME}`,
        }),
      'APP_DB_PASSWORD_REQUIRED',
    );
  });

  it('rejects an empty APP_DB_PASSWORD', () => {
    expectErrorCode(
      () => loadTestDbConfig(baseEnv({ APP_DB_PASSWORD: '' })),
      'APP_DB_PASSWORD_REQUIRED',
    );
  });

  it('rejects when only POSTGRES_DB=gcos_test is set but TEST_DATABASE_URL is absent', () => {
    expectErrorCode(
      () => loadTestDbConfig({ POSTGRES_DB: TEST_DB_NAME, APP_DB_PASSWORD: APP_PASSWORD }),
      'TEST_DATABASE_URL_REQUIRED',
    );
  });

  it('rejects when POSTGRES_PASSWORD exists but APP_DB_PASSWORD is absent (no fallback)', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig({
          TEST_DATABASE_URL: `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/${TEST_DB_NAME}`,
          POSTGRES_PASSWORD: ADMIN_PASSWORD,
        }),
      'APP_DB_PASSWORD_REQUIRED',
    );
  });
});

describe('loadTestDbConfig — connection string validity', () => {
  it('rejects a malformed URL', () => {
    expectErrorCode(
      () => loadTestDbConfig(baseEnv({ TEST_DATABASE_URL: 'not-a-url' })),
      'CONNECTION_STRING_INVALID',
    );
  });

  it('rejects a URL missing hostname', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig(
          baseEnv({
            TEST_DATABASE_URL: `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@:5432/${TEST_DB_NAME}`,
          }),
        ),
      'CONNECTION_STRING_INVALID',
    );
  });

  it('rejects a URL missing port', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig(
          baseEnv({
            TEST_DATABASE_URL: `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}/${TEST_DB_NAME}`,
          }),
        ),
      'CONNECTION_STRING_INVALID',
    );
  });

  it('rejects a URL missing username', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig(
          baseEnv({
            TEST_DATABASE_URL: `postgresql://:${ADMIN_PASSWORD}@${HOST}:${PORT}/${TEST_DB_NAME}`,
          }),
        ),
      'CONNECTION_STRING_INVALID',
    );
  });

  it('rejects a URL missing password', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig(
          baseEnv({
            TEST_DATABASE_URL: `postgresql://${ADMIN_USER}@${HOST}:${PORT}/${TEST_DB_NAME}`,
          }),
        ),
      'CONNECTION_STRING_INVALID',
    );
  });

  it('rejects a URL with a non-PostgreSQL protocol', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig(
          baseEnv({
            TEST_DATABASE_URL: `mysql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/${TEST_DB_NAME}`,
          }),
        ),
      'CONNECTION_STRING_INVALID',
    );
  });
});

describe('loadTestDbConfig — dangerous targets (case-insensitive, decoded)', () => {
  it('rejects database name gcos_dev', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig(
          baseEnv({
            TEST_DATABASE_URL: `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/gcos_dev`,
          }),
        ),
      'DANGEROUS_DB_TARGET',
    );
  });

  it('rejects database name staging', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig(
          baseEnv({
            TEST_DATABASE_URL: `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/staging`,
          }),
        ),
      'DANGEROUS_DB_TARGET',
    );
  });

  it('rejects database name production', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig(
          baseEnv({
            TEST_DATABASE_URL: `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/production`,
          }),
        ),
      'DANGEROUS_DB_TARGET',
    );
  });

  it('rejects uppercase dangerous marker in hostname', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig(
          baseEnv({
            TEST_DATABASE_URL: `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@db.STAGING.example.com:${PORT}/${TEST_DB_NAME}`,
          }),
        ),
      'DANGEROUS_DB_TARGET',
    );
  });

  it('rejects a percent-encoded dangerous marker (gcos%5Fdev)', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig(
          baseEnv({
            TEST_DATABASE_URL: `postgresql://gcos%5Fdev:${ADMIN_PASSWORD}@${HOST}:${PORT}/${TEST_DB_NAME}`,
          }),
        ),
      'DANGEROUS_DB_TARGET',
    );
  });

  it('rejects any other non-allowed database name via TEST_DB_NAME_NOT_ALLOWED', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig(
          baseEnv({
            TEST_DATABASE_URL: `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/gcos_other`,
          }),
        ),
      'TEST_DB_NAME_NOT_ALLOWED',
    );
  });
});

describe('loadTestDbConfig — role boundary', () => {
  it('rejects an Admin user equal to gcos_app', () => {
    expectErrorCode(
      () =>
        loadTestDbConfig(
          baseEnv({
            TEST_DATABASE_URL: `postgresql://${APP_DB_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/${TEST_DB_NAME}`,
          }),
        ),
      'ADMIN_USER_NOT_ALLOWED',
    );
  });

  it('never lets the App pool inherit the Admin password', () => {
    const cfg = loadTestDbConfig(baseEnv());
    const app = new URL(cfg.appConnectionString);
    expect(app.password).toBe(APP_PASSWORD);
    expect(app.password).not.toBe(ADMIN_PASSWORD);
    expect(app.username).toBe(APP_DB_USER);
  });
});

describe('loadTestDbConfig — App/Admin target consistency', () => {
  it('derives App and Admin from one URL so database/host/port always match', () => {
    const cfg = loadTestDbConfig(baseEnv());
    const app = new URL(cfg.appConnectionString);
    const admin = new URL(cfg.adminConnectionString);

    // POOL_TARGET_MISMATCH is structurally unreachable: both strings are cloned
    // from the same validated URL with only username/password changed, and
    // pathname is derived from the validated TEST_DATABASE_URL and never
    // rewritten to another database. We prove it by inspection, not by a
    // synthetic config knob.
    expect(app.pathname).toBe(admin.pathname);
    expect(app.hostname).toBe(admin.hostname);
    expect(app.port).toBe(admin.port);
    expect(cfg.database).toBe(TEST_DB_NAME);
  });
});

describe('loadTestDbConfig — error hygiene', () => {
  it('does not leak the password or connection URL in any error message', () => {
    const url = `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/gcos_dev`;
    let message = '';
    try {
      loadTestDbConfig(baseEnv({ TEST_DATABASE_URL: url }));
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).not.toContain(ADMIN_PASSWORD);
    expect(message).not.toContain(APP_PASSWORD);
    expect(message).not.toContain('postgresql://');
    expect(message).not.toContain(HOST);
  });
});

describe('loadTestDbConfig — gate decoupling', () => {
  it('is a pure function: RUN_DB_TESTS does not affect configuration values', () => {
    const open = loadTestDbConfig(baseEnv({ RUN_DB_TESTS: '1' }));
    const closed = loadTestDbConfig(baseEnv({ RUN_DB_TESTS: '0' }));
    const absent = loadTestDbConfig(baseEnv({ RUN_DB_TESTS: undefined }));
    expect(closed).toEqual(open);
    expect(absent).toEqual(open);
  });

  it('does not mutate the injected env object', () => {
    const env = baseEnv();
    const snapshot = { ...env };
    loadTestDbConfig(env);
    expect(env).toEqual(snapshot);
  });
});

describe('test db env-file loader — CRLF/LF safety', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
    }
  });

  function writeEnv(contents: string): string {
    const dir = mkdtempSync(join(tmpdir(), 'gcos-test-env-'));
    tempDirs.push(dir);
    const file = join(dir, 'db.env');
    writeFileSync(file, contents, 'utf8');
    return file;
  }

  it('treats LF and CRLF files identically without trimming password characters', () => {
    // Fake test-secret only. Leading/trailing/internal spaces and '#' are data.
    const secret = '  spa#ce pass  ';
    const url = `postgresql://${ADMIN_USER}:${ADMIN_PASSWORD}@${HOST}:${PORT}/${TEST_DB_NAME}`;
    const lf = writeEnv(`TEST_DATABASE_URL=${url}\nAPP_DB_PASSWORD=${secret}\n`);
    const crlf = writeEnv(`TEST_DATABASE_URL=${url}\r\nAPP_DB_PASSWORD=${secret}\r\n`);

    const lfEnv: NodeJS.ProcessEnv = {};
    const crlfEnv: NodeJS.ProcessEnv = {};
    expect(loadTestDbEnvFile(lf, lfEnv).loaded).toEqual([
      'TEST_DATABASE_URL',
      'APP_DB_PASSWORD',
    ]);
    expect(loadTestDbEnvFile(crlf, crlfEnv).loaded).toEqual([
      'TEST_DATABASE_URL',
      'APP_DB_PASSWORD',
    ]);

    expect(lfEnv.APP_DB_PASSWORD).toBe(secret);
    expect(crlfEnv.APP_DB_PASSWORD).toBe(secret);
    expect(crlfEnv).toEqual(lfEnv);

    const cfg = loadTestDbConfig(crlfEnv);
    // URL.password stays percent-encoded; decode before asserting the exact
    // caller-supplied characters survived CRLF normalization unchanged.
    expect(decodeURIComponent(new URL(cfg.appConnectionString).password)).toBe(secret);
  });

  it('maps historical APP_PASSWORD but lets canonical APP_DB_PASSWORD win', () => {
    const file = writeEnv(
      '# historical isolated db.env\r\n' +
        'APP_PASSWORD=fallback-secret\r\n' +
        'APP_DB_PASSWORD=canonical-secret\r\n' +
        'POSTGRES_PASSWORD=must-be-ignored\r\n',
    );
    const parsed = parseTestDbEnvFile('APP_PASSWORD=fallback-secret\r\n');
    expect(parsed.APP_DB_PASSWORD).toBe('fallback-secret');

    const env: NodeJS.ProcessEnv = {};
    loadTestDbEnvFile(file, env);
    expect(env.APP_DB_PASSWORD).toBe('canonical-secret');
    expect('POSTGRES_PASSWORD' in env).toBe(false);
  });

  it('fails closed with a secret-free error when the env file is unreadable', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gcos-test-env-'));
    tempDirs.push(dir);
    const missing = join(dir, 'missing.env');
    const secret = 'must-not-appear';
    const env: NodeJS.ProcessEnv = { APP_DB_PASSWORD: secret };
    expectErrorCode(() => loadTestDbEnvFile(missing, env), 'TEST_DB_ENV_FILE_UNREADABLE');
    expect(env.APP_DB_PASSWORD).toBe(secret);

    let message = '';
    try {
      loadTestDbEnvFile(missing, env);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).not.toContain(secret);
    expect(message).not.toContain(missing);
  });
});
