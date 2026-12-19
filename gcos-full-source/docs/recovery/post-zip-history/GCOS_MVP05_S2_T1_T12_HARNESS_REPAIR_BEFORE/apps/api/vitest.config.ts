import { defineConfig } from 'vitest/config';

/**
 * DB integration tests (auth + store) share one `gcos_test` database and reset
 * it in beforeEach. Running test FILES in parallel makes their TRUNCATE calls
 * clobber each other, so file-level parallelism is disabled. Tests within a
 * single file still run sequentially. No production code is affected.
 */
export default defineConfig({
  test: {
    fileParallelism: false,
    // Real integration tests (PG + MinIO + ClamAV + BullMQ) need more than the
    // 5s default: worker enqueue -> async scan -> copy -> state settle.
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
