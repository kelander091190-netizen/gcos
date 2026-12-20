import { defineConfig } from 'vitest/config';

/**
 * DB integration tests (auth + store) share one `gcos_test` database and reset
 * it in beforeEach. Running test FILES in parallel makes their TRUNCATE calls
 * clobber each other, so file-level parallelism is disabled. Tests within a
 * single file still run sequentially. No production code is affected.
 */
export default defineConfig({
  test: {
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/dist_*/**',
      '**/cypress/**',
      '**/.{idea,git,cache,output,temp}/**',
      '**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build,eslint,prettier}.config.*',
    ],
    fileParallelism: false,
    // Offline tests use a deterministic non-secret HMAC key. Production must
    // supply RATE_LIMIT_KEY_SECRET through the real environment.
    env: {
      RATE_LIMIT_KEY_SECRET: 'vitest-only-rate-limit-hmac-key-32bytes',
      // Phase 17 P0-01: token simulation delivery is fail-closed by default.
      // Isolated unit/integration tests explicitly opt in here. Production,
      // preproduction and QA deployments must NOT set this flag.
      NODE_ENV: 'development',
      AUTH_TOKEN_SIMULATION_DELIVERY: 'true',
      // R1.3.3 (F-05): 0076 makes tenant RLS depend on the server-signed
      // assertion. Offline tests must have a deterministic key so withTenant()
      // issues one; without it every merchant query fails closed. Production
      // must supply the real GCOS_TENANT_ASSERTION_SECRET via the environment.
      GCOS_TENANT_ASSERTION_SECRET:
        process.env.GCOS_TENANT_ASSERTION_SECRET ??
        'f81f460681c30c08b4c645e70b3f36a5998827f6d78dae8e7bd34046fa18ea21',
      // R1.3.3.2: 0077 makes buyer-owned RLS depend on a separate signed
      // assertion. Offline tests use a deterministic test key; production must
      // supply the real GCOS_BUYER_ASSERTION_SECRET via the environment.
      GCOS_BUYER_ASSERTION_SECRET:
        process.env.GCOS_BUYER_ASSERTION_SECRET ??
        '9c2f1d4e7a6b8035c1e9f7a2b4d608ef3a5c7d91e2b4f806a3c5d7e9f1b2a4c6',
    },
    // Real integration tests (PG + MinIO + ClamAV + BullMQ) need more than the
    // 5s default: worker enqueue -> async scan -> copy -> state settle.
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
