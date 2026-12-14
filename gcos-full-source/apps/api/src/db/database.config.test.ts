import { describe, expect, it } from 'vitest';
import { APP_DB_PASSWORD_ENV_KEY, APP_PASSWORD_ENV_KEY, mapAppPasswordEnvKey } from './db-env-keys';
import { loadIsolatedTestDatabaseConfig, loadRuntimeDatabaseConfig } from './database.config';
import { buildConnectionString } from './database.module';
import { FROZEN_TEST_DB_NAME } from './test-db.config';

const FAKE_APP_PASSWORD = 'UNIT_TEST_APP_PLACEHOLDER_NOT_A_SECRET';
const FAKE_ADMIN_PASSWORD = 'UNIT_TEST_ADMIN_PLACEHOLDER_NOT_A_SECRET';

function runtimeEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    GCOS_DB_PROFILE: 'production',
    APP_DB_USER: 'gcos_app',
    [APP_DB_PASSWORD_ENV_KEY]: FAKE_APP_PASSWORD,
    POSTGRES_HOST: '127.0.0.1',
    POSTGRES_PORT: '5432',
    POSTGRES_DB: 'gcos_prod_unit',
    ...overrides,
  };
}

function isolatedEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    TEST_DATABASE_URL: `postgresql://unit_admin:${FAKE_ADMIN_PASSWORD}@127.0.0.1:55432/${FROZEN_TEST_DB_NAME}`,
    [APP_DB_PASSWORD_ENV_KEY]: FAKE_APP_PASSWORD,
    ...overrides,
  };
}

function expectConfigError(fn: () => unknown, code: string): void {
  let thrown: unknown;
  try {
    fn();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(Error);
  expect((thrown as { code?: string }).code).toBe(code);
}

describe('runtime database configuration', () => {
  it('builds a production connection string with explicit non-secret parameters', () => {
    const config = loadRuntimeDatabaseConfig(runtimeEnv());
    expect(config.profile).toBe('production');
    expect(config.user).toBe('gcos_app');
    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe('5432');
    expect(config.database).toBe('gcos_prod_unit');
    expect(config.passwordSource).toBe('process:APP_DB_PASSWORD');
    expect(config.connectionString.startsWith('postgresql://gcos_app:')).toBe(true);
    expect(config.connectionString.endsWith('/gcos_prod_unit')).toBe(true);
  });

  it('exposes the same fail-closed path through buildConnectionString', () => {
    expect(buildConnectionString(runtimeEnv())).toBe(
      loadRuntimeDatabaseConfig(runtimeEnv()).connectionString,
    );
  });

  it('fails closed when the profile is missing', () => {
    expectConfigError(
      () => loadRuntimeDatabaseConfig(runtimeEnv({ GCOS_DB_PROFILE: undefined })),
      'DB_PROFILE_REQUIRED',
    );
  });

  it('fails closed when the profile is unknown', () => {
    expectConfigError(
      () => loadRuntimeDatabaseConfig(runtimeEnv({ GCOS_DB_PROFILE: 'qa' })),
      'DB_PROFILE_INVALID',
    );
  });

  it('fails closed when the canonical password key is absent', () => {
    expectConfigError(
      () => loadRuntimeDatabaseConfig(runtimeEnv({ [APP_DB_PASSWORD_ENV_KEY]: undefined })),
      'APP_DB_PASSWORD_REQUIRED',
    );
  });

  it('does not treat process APP_PASSWORD as an implicit application password', () => {
    expectConfigError(
      () =>
        loadRuntimeDatabaseConfig(
          runtimeEnv({
            [APP_DB_PASSWORD_ENV_KEY]: undefined,
            [APP_PASSWORD_ENV_KEY]: FAKE_APP_PASSWORD,
          }),
        ),
      'APP_DB_PASSWORD_REQUIRED',
    );
  });

  it('fails closed when a non-secret parameter is absent', () => {
    expectConfigError(
      () => loadRuntimeDatabaseConfig(runtimeEnv({ POSTGRES_DB: undefined })),
      'DB_ENV_VALUE_REQUIRED',
    );
  });

  it('rejects a malformed port', () => {
    expectConfigError(
      () => loadRuntimeDatabaseConfig(runtimeEnv({ POSTGRES_PORT: 'not-a-port' })),
      'DB_ENV_VALUE_INVALID',
    );
  });

  it('rejects an unknown sslmode', () => {
    expectConfigError(
      () => loadRuntimeDatabaseConfig(runtimeEnv({ APP_DB_SSLMODE: 'bogus' })),
      'DB_ENV_VALUE_INVALID',
    );
  });

  it('forbids isolated test databases in the production profile', () => {
    expectConfigError(
      () => loadRuntimeDatabaseConfig(runtimeEnv({ POSTGRES_DB: FROZEN_TEST_DB_NAME })),
      'DB_NAME_FORBIDDEN_FOR_PROFILE',
    );
  });

  it('forbids isolated test databases in the development profile', () => {
    expectConfigError(
      () =>
        loadRuntimeDatabaseConfig(
          runtimeEnv({ GCOS_DB_PROFILE: 'development', POSTGRES_DB: FROZEN_TEST_DB_NAME }),
        ),
      'DB_NAME_FORBIDDEN_FOR_PROFILE',
    );
  });

  it('rejects isolated-test profile in the runtime pool entry point', () => {
    expectConfigError(
      () => loadRuntimeDatabaseConfig(runtimeEnv({ GCOS_DB_PROFILE: 'isolated-test' })),
      'ISOLATED_TEST_PROFILE_NOT_SUPPORTED_BY_RUNTIME_POOL',
    );
  });

  it('never includes a password value in a configuration error message', () => {
    let message = '';
    try {
      loadRuntimeDatabaseConfig(runtimeEnv({ POSTGRES_PORT: 'bad' }));
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).not.toContain(FAKE_APP_PASSWORD);
  });
});

describe('isolated test database configuration', () => {
  it('returns only validated non-secret target facts plus controlled connection strings', () => {
    const config = loadIsolatedTestDatabaseConfig(isolatedEnv());
    expect(config.profile).toBe('isolated-test');
    expect(config.database).toBe(FROZEN_TEST_DB_NAME);
    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe('55432');
    expect(config.appUser).toBe('gcos_app');
    expect(config.appUserIsFixed).toBe(true);
    expect(config.adminUserIsApp).toBe(false);
    expect(config.passwordKey).toBe(APP_DB_PASSWORD_ENV_KEY);
    expect(config.appConnectionString.includes(FAKE_APP_PASSWORD)).toBe(true);
  });

  it('rejects a database outside the explicit test allowlist', () => {
    const env = isolatedEnv({
      TEST_DATABASE_URL: `postgresql://unit_admin:${FAKE_ADMIN_PASSWORD}@127.0.0.1:55432/gcos_other`,
    });
    expectConfigError(() => loadIsolatedTestDatabaseConfig(env), 'TEST_DB_NAME_NOT_ALLOWED');
  });

  it('does not treat process APP_PASSWORD as a test database entry point', () => {
    expectConfigError(
      () =>
        loadIsolatedTestDatabaseConfig({
          [APP_PASSWORD_ENV_KEY]: FAKE_APP_PASSWORD,
        }),
      'TEST_DATABASE_URL_REQUIRED',
    );
  });
});

describe('central password key mapping', () => {
  it('maps only the declared historical alias and canonical key', () => {
    expect(mapAppPasswordEnvKey(APP_PASSWORD_ENV_KEY)).toBe(APP_DB_PASSWORD_ENV_KEY);
    expect(mapAppPasswordEnvKey(APP_DB_PASSWORD_ENV_KEY)).toBe(APP_DB_PASSWORD_ENV_KEY);
    expect(mapAppPasswordEnvKey('POSTGRES_PASSWORD')).toBeUndefined();
  });
});
