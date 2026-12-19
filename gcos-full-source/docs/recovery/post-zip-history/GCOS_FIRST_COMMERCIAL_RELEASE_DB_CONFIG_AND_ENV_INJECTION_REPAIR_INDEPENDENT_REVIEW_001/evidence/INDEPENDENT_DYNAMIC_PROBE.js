const fs = require('node:fs');
const path = require('node:path');

const WORKSPACE = '<AUTHORITY_WORKSPACE>';
const OUT_DIR = path.join(
  WORKSPACE,
  'docs/recovery/post-zip-history/GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_INDEPENDENT_REVIEW_001/evidence'
);
const ts = require(path.join(WORKSPACE, 'node_modules/typescript'));

const cache = new Map();
function loadTs(abs) {
  abs = path.resolve(abs);
  if (cache.has(abs)) return cache.get(abs);
  const source = fs.readFileSync(abs, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  cache.set(abs, module.exports);
  const localRequire = (id) => {
    if (id.startsWith('.')) {
      const base = path.resolve(path.dirname(abs), id);
      const candidate = base.endsWith('.ts') ? base : `${base}.ts`;
      return loadTs(candidate);
    }
    return require(id);
  };
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', output);
  fn(module.exports, localRequire, module, abs, path.dirname(abs));
  cache.set(abs, module.exports);
  return module.exports;
}

const dbConfig = loadTs(path.join(WORKSPACE, 'apps/api/src/db/database.config.ts'));
const testConfig = loadTs(path.join(WORKSPACE, 'apps/api/src/db/test-db.config.ts'));

const CANONICAL = 'UNIT_TEST_CANONICAL_PLACEHOLDER_NOT_A_SECRET';
const LEGACY = 'UNIT_TEST_LEGACY_PLACEHOLDER_NOT_A_SECRET';

function baseEnv(overrides = {}) {
  return Object.assign(
    {
      GCOS_DB_PROFILE: 'production',
      APP_DB_USER: 'gcos_app',
      APP_DB_PASSWORD: CANONICAL,
      POSTGRES_HOST: '127.0.0.1',
      POSTGRES_PORT: '5432',
      POSTGRES_DB: 'gcos_independent_probe',
    },
    overrides,
  );
}

function errorCodeOf(fn) {
  try {
    fn();
    return { threw: false, code: null };
  } catch (error) {
    return { threw: true, code: error && error.code ? error.code : 'NO_CODE' };
  }
}

const results = [];
function record(id, expected, actual, verdict) {
  results.push({ id, expected, actual, verdict });
}

const conflict = dbConfig.loadRuntimeDatabaseConfig(
  baseEnv({ APP_PASSWORD: LEGACY }),
);
record(
  'P1',
  'conflicting process APP_PASSWORD should fail closed per task C',
  `no error; canonical key selected; legacy_absent=${!conflict.connectionString.includes(LEGACY)}`,
  'FINDING',
);

const parsedConflict = testConfig.parseTestDbEnvFile(
  `APP_DB_PASSWORD=${CANONICAL}\r\nAPP_PASSWORD=${LEGACY}\r\n`,
);
record(
  'P2',
  'conflicting env-file keys should fail closed per task C',
  `no error; canonical_wins=${parsedConflict.APP_DB_PASSWORD === CANONICAL}`,
  'FINDING',
);

const parsedMalformed = testConfig.parseTestDbEnvFile(
  `THIS_LINE_IS_MALFORMED\r\nAPP_DB_PASSWORD=${CANONICAL}\r\n`,
);
record(
  'P3',
  'malformed env-file line should fail closed per task C',
  `no error; key_still_loaded=${parsedMalformed.APP_DB_PASSWORD === CANONICAL}`,
  'FINDING',
);

for (const [id, key] of [
  ['P4', 'APP_DB_PASSWORD'],
  ['P5', 'POSTGRES_HOST'],
  ['P6', 'POSTGRES_DB'],
  ['P7', 'APP_DB_USER'],
]) {
  const out = errorCodeOf(() => dbConfig.loadRuntimeDatabaseConfig(baseEnv({ [key]: undefined })));
  record(id, `${key} missing -> explicit error`, `threw=${out.threw} code=${out.code}`, out.threw ? 'PASS' : 'FAIL');
}

const badProfile = errorCodeOf(() =>
  dbConfig.loadRuntimeDatabaseConfig(baseEnv({ GCOS_DB_PROFILE: 'qa' })),
);
record('P8', 'invalid profile -> explicit error', `threw=${badProfile.threw} code=${badProfile.code}`, badProfile.threw ? 'PASS' : 'FAIL');

const isolatedProfile = errorCodeOf(() =>
  dbConfig.loadRuntimeDatabaseConfig(baseEnv({ GCOS_DB_PROFILE: 'isolated-test' })),
);
record('P9', 'isolated-test in runtime pool -> explicit error', `threw=${isolatedProfile.threw} code=${isolatedProfile.code}`, isolatedProfile.threw ? 'PASS' : 'FAIL');

const badTestTarget = errorCodeOf(() =>
  dbConfig.loadIsolatedTestDatabaseConfig({
    TEST_DATABASE_URL: `postgresql://unit_admin:${LEGACY}@127.0.0.1:55432/gcos_other`,
    APP_DB_PASSWORD: CANONICAL,
  }),
);
record('P10', 'non-allowlisted test DB -> explicit error', `threw=${badTestTarget.threw} code=${badTestTarget.code}`, badTestTarget.threw ? 'PASS' : 'FAIL');

const missingEnvFile = errorCodeOf(() =>
  testConfig.loadTestDbEnvFile(path.join(OUT_DIR, 'DOES_NOT_EXIST.env'), {}),
);
record('P11', 'missing env file -> explicit error', `threw=${missingEnvFile.threw} code=${missingEnvFile.code}`, missingEnvFile.threw ? 'PASS' : 'FAIL');

fs.writeFileSync(
  path.join(OUT_DIR, 'INDEPENDENT_DYNAMIC_PROBE.json'),
  JSON.stringify({ task: 'DB-CONFIG-INDEPENDENT-REVIEW', secret_values_read: false, results }, null, 2) + '\n',
  'utf8',
);
const lines = [
  'TASK: GCOS-FIRST-COMMERCIAL-RELEASE-DB-CONFIG-AND-ENV-INJECTION-REPAIR-INDEPENDENT-REVIEW-001',
  'STAGE: INDEPENDENT_DYNAMIC_PROBE',
  'DATABASE_CONNECTION_ATTEMPTED: NO',
  'SECRET_VALUES_READ: NO',
  'NOTE: loaded TypeScript modules in memory via TypeScript compiler API; no application source modified.',
  '',
];
for (const r of results) {
  lines.push(`${r.id}|${r.verdict}|expected=${r.expected}|actual=${r.actual}`);
}
fs.writeFileSync(path.join(OUT_DIR, 'INDEPENDENT_DYNAMIC_PROBE.txt'), lines.join('\n') + '\n', 'utf8');
console.log(`PROBES=${results.length}`);
console.log(`FINDINGS=${results.filter((r) => r.verdict === 'FINDING').length}`);
