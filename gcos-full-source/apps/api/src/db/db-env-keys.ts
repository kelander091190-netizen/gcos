/**
 * Shared database environment-key contract.
 *
 * Security invariants:
 *  - APP_DB_PASSWORD is the only canonical application password key.
 *  - APP_PASSWORD is a historical env-file alias only; it is never read from
 *    process.env as an implicit production/test password.
 *  - Error messages contain key names only, never values or connection strings.
 */

export const APP_DB_PASSWORD_ENV_KEY = 'APP_DB_PASSWORD' as const;
export const APP_PASSWORD_ENV_KEY = 'APP_PASSWORD' as const;
export const APP_DB_USER_ENV_KEY = 'APP_DB_USER' as const;
export const POSTGRES_HOST_ENV_KEY = 'POSTGRES_HOST' as const;
export const POSTGRES_PORT_ENV_KEY = 'POSTGRES_PORT' as const;
export const POSTGRES_DB_ENV_KEY = 'POSTGRES_DB' as const;
export const TEST_DATABASE_URL_ENV_KEY = 'TEST_DATABASE_URL' as const;
export const DB_PROFILE_ENV_KEY = 'GCOS_DB_PROFILE' as const;

export type AppPasswordSource =
  'process:APP_DB_PASSWORD' | 'env-file:APP_DB_PASSWORD' | 'env-file:APP_PASSWORD';

export type DatabaseConfigErrorCode =
  | 'APP_DB_PASSWORD_REQUIRED'
  | 'DB_PROFILE_REQUIRED'
  | 'DB_PROFILE_INVALID'
  | 'DB_ENV_VALUE_REQUIRED'
  | 'DB_ENV_VALUE_INVALID'
  | 'DB_NAME_FORBIDDEN_FOR_PROFILE'
  | 'ISOLATED_TEST_PROFILE_NOT_SUPPORTED_BY_RUNTIME_POOL'
  | 'ISOLATED_TEST_CONFIG_INVALID';

/** Stable, code-bearing error. Messages never contain URLs, passwords or credentials. */
export class DatabaseConfigError extends Error {
  readonly code: DatabaseConfigErrorCode;

  constructor(code: DatabaseConfigErrorCode, message: string) {
    super(message);
    this.name = 'DatabaseConfigError';
    this.code = code;
    Object.setPrototypeOf(this, DatabaseConfigError.prototype);
  }
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Central APP_PASSWORD -> APP_DB_PASSWORD mapping.
 * This is used by controlled env-file parsers only. It returns undefined for
 * every other key, so an unknown key can never become a credential source.
 */
export function mapAppPasswordEnvKey(key: string): typeof APP_DB_PASSWORD_ENV_KEY | undefined {
  if (key === APP_DB_PASSWORD_ENV_KEY || key === APP_PASSWORD_ENV_KEY) {
    return APP_DB_PASSWORD_ENV_KEY;
  }
  return undefined;
}

export interface AppPasswordResolution {
  value: string;
  source: AppPasswordSource;
}

/**
 * Resolve the application password for a runtime process.
 * APP_PASSWORD is deliberately not consulted here: seeing it in process.env
 * must not silently authorize a connection as gcos_app.
 */
export function resolveAppPasswordFromProcessEnv(env: NodeJS.ProcessEnv): AppPasswordResolution {
  const canonical = env[APP_DB_PASSWORD_ENV_KEY];
  if (!isNonEmptyString(canonical)) {
    throw new DatabaseConfigError(
      'APP_DB_PASSWORD_REQUIRED',
      `${APP_DB_PASSWORD_ENV_KEY} must be explicitly set in the process environment.`,
    );
  }
  return { value: canonical, source: 'process:APP_DB_PASSWORD' };
}
