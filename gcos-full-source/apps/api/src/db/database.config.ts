import {
  APP_DB_PASSWORD_ENV_KEY,
  APP_DB_USER_ENV_KEY,
  DB_PROFILE_ENV_KEY,
  DatabaseConfigError,
  isNonEmptyString,
  resolveAppPasswordFromProcessEnv,
  type AppPasswordSource,
} from './db-env-keys';
import {
  ALLOWED_TEST_DB_NAMES,
  APP_DB_USER as TEST_APP_DB_USER,
  FROZEN_TEST_DB_NAME,
  TEST_DB_NAME,
  loadTestDbConfig,
} from './test-db.config';

export const POSTGRES_HOST_ENV_KEY = 'POSTGRES_HOST' as const;
export const POSTGRES_PORT_ENV_KEY = 'POSTGRES_PORT' as const;
export const POSTGRES_DB_ENV_KEY = 'POSTGRES_DB' as const;
export const APP_DB_SSLMODE_ENV_KEY = 'APP_DB_SSLMODE' as const;

export const DB_PROFILES = ['production', 'development', 'isolated-test'] as const;
export type DbProfile = (typeof DB_PROFILES)[number];
export type RuntimeDbProfile = Exclude<DbProfile, 'isolated-test'>;

const SSL_MODES: ReadonlySet<string> = new Set([
  'disable',
  'allow',
  'prefer',
  'require',
  'verify-ca',
  'verify-full',
]);

const FORBIDDEN_DB_NAMES: Readonly<Record<RuntimeDbProfile, ReadonlySet<string>>> = {
  production: new Set([TEST_DB_NAME, FROZEN_TEST_DB_NAME, 'gcos_dev']),
  development: new Set([TEST_DB_NAME, FROZEN_TEST_DB_NAME]),
};

export interface RuntimeDbConfig {
  profile: RuntimeDbProfile;
  user: string;
  host: string;
  port: string;
  database: string;
  sslmode: string | undefined;
  passwordSource: AppPasswordSource;
  /** Sensitive: never log or serialize this value. */
  connectionString: string;
}

export interface IsolatedTestDbConfig {
  profile: 'isolated-test';
  database: string;
  host: string;
  port: string;
  appUser: string;
  appUserIsFixed: boolean;
  adminUserIsApp: boolean;
  passwordKey: typeof APP_DB_PASSWORD_ENV_KEY;
  sslmode: string | undefined;
  /** Sensitive: never log or serialize this value. */
  appConnectionString: string;
  /** Sensitive: never log or serialize this value. */
  adminConnectionString: string;
}

function requireValue(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  if (!isNonEmptyString(value)) {
    throw new DatabaseConfigError(
      'DB_ENV_VALUE_REQUIRED',
      `${key} must be explicitly set for the selected database profile.`,
    );
  }
  return value;
}

function validateIdentifier(value: string, key: string): void {
  if (!/^[A-Za-z0-9_.-]+$/.test(value)) {
    throw new DatabaseConfigError(
      'DB_ENV_VALUE_INVALID',
      `${key} contains characters outside the allowed non-secret identifier set.`,
    );
  }
}

function validateHost(value: string): void {
  if (value.startsWith('[') && value.endsWith(']')) {
    const ipv6 = value.slice(1, -1);
    if (ipv6.length > 0 && /^[0-9A-Fa-f:.]+$/.test(ipv6)) return;
    throw new DatabaseConfigError(
      'DB_ENV_VALUE_INVALID',
      `${POSTGRES_HOST_ENV_KEY} is not a valid bracketed IPv6 host.`,
    );
  }
  if (!/^[A-Za-z0-9._-]+$/.test(value)) {
    throw new DatabaseConfigError(
      'DB_ENV_VALUE_INVALID',
      `${POSTGRES_HOST_ENV_KEY} contains characters outside the allowed host set.`,
    );
  }
}

function validatePort(value: string): void {
  if (!/^\d{1,5}$/.test(value)) {
    throw new DatabaseConfigError(
      'DB_ENV_VALUE_INVALID',
      `${POSTGRES_PORT_ENV_KEY} must be a decimal port number.`,
    );
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new DatabaseConfigError(
      'DB_ENV_VALUE_INVALID',
      `${POSTGRES_PORT_ENV_KEY} is outside the valid range.`,
    );
  }
}

function validateSslmode(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (!SSL_MODES.has(value)) {
    throw new DatabaseConfigError(
      'DB_ENV_VALUE_INVALID',
      `${APP_DB_SSLMODE_ENV_KEY} is not an allowed libpq sslmode.`,
    );
  }
  return value;
}

function buildConnectionStringFromValidatedParts(input: {
  user: string;
  password: string;
  host: string;
  port: string;
  database: string;
  sslmode: string | undefined;
}): string {
  const auth = `${encodeURIComponent(input.user)}:${encodeURIComponent(input.password)}`;
  const target = `${input.host}:${input.port}`;
  const database = encodeURIComponent(input.database);
  const query = input.sslmode === undefined ? '' : `?sslmode=${encodeURIComponent(input.sslmode)}`;
  return `postgresql://${auth}@${target}/${database}${query}`;
}

function parseProfile(env: NodeJS.ProcessEnv): RuntimeDbProfile {
  const raw = env[DB_PROFILE_ENV_KEY];
  if (!isNonEmptyString(raw)) {
    throw new DatabaseConfigError(
      'DB_PROFILE_REQUIRED',
      `${DB_PROFILE_ENV_KEY} must explicitly select a database profile.`,
    );
  }
  if (!(DB_PROFILES as readonly string[]).includes(raw)) {
    throw new DatabaseConfigError(
      'DB_PROFILE_INVALID',
      `${DB_PROFILE_ENV_KEY} is not an allowed profile.`,
    );
  }
  const profile = raw as DbProfile;
  if (profile === 'isolated-test') {
    throw new DatabaseConfigError(
      'ISOLATED_TEST_PROFILE_NOT_SUPPORTED_BY_RUNTIME_POOL',
      'Isolated test databases must use loadIsolatedTestDatabaseConfig(), not the runtime pool.',
    );
  }
  return profile;
}

/**
 * Fail-closed runtime configuration for production/development API pools.
 * No host, port, database, user or password defaults are provided.
 */
export function loadRuntimeDatabaseConfig(env: NodeJS.ProcessEnv = process.env): RuntimeDbConfig {
  const profile = parseProfile(env);
  const user = requireValue(env, APP_DB_USER_ENV_KEY);
  const host = requireValue(env, POSTGRES_HOST_ENV_KEY);
  const port = requireValue(env, POSTGRES_PORT_ENV_KEY);
  const database = requireValue(env, POSTGRES_DB_ENV_KEY);
  const password = resolveAppPasswordFromProcessEnv(env);

  validateIdentifier(user, APP_DB_USER_ENV_KEY);
  validateHost(host);
  validatePort(port);
  validateIdentifier(database, POSTGRES_DB_ENV_KEY);
  if (FORBIDDEN_DB_NAMES[profile].has(database)) {
    throw new DatabaseConfigError(
      'DB_NAME_FORBIDDEN_FOR_PROFILE',
      'The selected database name is forbidden for this profile.',
    );
  }
  const sslmode = validateSslmode(env[APP_DB_SSLMODE_ENV_KEY]);

  return {
    profile,
    user,
    host,
    port,
    database,
    sslmode,
    passwordSource: password.source,
    connectionString: buildConnectionStringFromValidatedParts({
      user,
      password: password.value,
      host,
      port,
      database,
      sslmode,
    }),
  };
}

/**
 * Explicit isolated-test entry point. It reuses the existing fail-closed test
 * config and reasserts only non-secret target parameters. It never reads
 * APP_PASSWORD from process.env.
 */
export function loadIsolatedTestDatabaseConfig(
  env: NodeJS.ProcessEnv = process.env,
): IsolatedTestDbConfig {
  const config = loadTestDbConfig(env);
  const appUrl = new URL(config.appConnectionString);
  const adminUrl = new URL(config.adminConnectionString);

  const appUser = decodeURIComponent(appUrl.username);
  const adminUser = decodeURIComponent(adminUrl.username);
  if (appUser.toLowerCase() !== TEST_APP_DB_USER.toLowerCase()) {
    throw new DatabaseConfigError(
      'ISOLATED_TEST_CONFIG_INVALID',
      'The isolated test application user is not the fixed application role.',
    );
  }
  if (adminUser.toLowerCase() === appUser.toLowerCase()) {
    throw new DatabaseConfigError(
      'ISOLATED_TEST_CONFIG_INVALID',
      'The isolated test admin user must differ from the application role.',
    );
  }
  if (!ALLOWED_TEST_DB_NAMES.has(config.database)) {
    throw new DatabaseConfigError(
      'ISOLATED_TEST_CONFIG_INVALID',
      'The isolated test database is outside the explicit allowlist.',
    );
  }
  const sslmode = validateSslmode(appUrl.searchParams.get('sslmode') ?? undefined);

  return {
    profile: 'isolated-test',
    database: config.database,
    host: config.host,
    port: config.port,
    appUser,
    appUserIsFixed: true,
    adminUserIsApp: false,
    passwordKey: APP_DB_PASSWORD_ENV_KEY,
    sslmode,
    appConnectionString: config.appConnectionString,
    adminConnectionString: config.adminConnectionString,
  };
}
