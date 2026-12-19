import { describe, expect, it } from 'vitest';
import { loadRuntimeDatabaseConfig } from '../../../../../apps/api/src/db/database.config';
import { parseTestDbEnvFile } from '../../../../../apps/api/src/db/test-db.config';

const CANONICAL = 'UNIT_TEST_CANONICAL_PLACEHOLDER_NOT_A_SECRET';
const LEGACY = 'UNIT_TEST_LEGACY_PLACEHOLDER_NOT_A_SECRET';

function baseEnv() {
  return {
    GCOS_DB_PROFILE: 'production',
    APP_DB_USER: 'gcos_app',
    APP_DB_PASSWORD: CANONICAL,
    APP_PASSWORD: LEGACY,
    POSTGRES_HOST: '127.0.0.1',
    POSTGRES_PORT: '5432',
    POSTGRES_DB: 'gcos_independent_probe',
  };
}

describe('independent fail-closed probes', () => {
  it('P1: conflicting process APP_PASSWORD is ignored rather than rejected', () => {
    const config = loadRuntimeDatabaseConfig(baseEnv());
    expect(config.connectionString.includes(CANONICAL)).toBe(true);
    expect(config.connectionString.includes(LEGACY)).toBe(false);
  });

  it('P2: canonical env-file key silently wins over conflicting legacy alias', () => {
    const parsed = parseTestDbEnvFile(
      `APP_DB_PASSWORD=${CANONICAL}\r\nAPP_PASSWORD=${LEGACY}\r\n`,
    );
    expect(parsed.APP_DB_PASSWORD).toBe(CANONICAL);
  });

  it('P3: malformed env-file lines are ignored while valid keys still load', () => {
    const parsed = parseTestDbEnvFile(
      `THIS_LINE_IS_MALFORMED\r\nAPP_DB_PASSWORD=${CANONICAL}\r\n`,
    );
    expect(parsed.APP_DB_PASSWORD).toBe(CANONICAL);
  });
});
