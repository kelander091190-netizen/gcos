// DIAGNOSTIC_ONLY — isolated vitest config for DEF-003 response-body capture.
import { defineConfig } from 'vitest/config';
import path from 'node:path';

const API_NM = path.resolve(__dirname, '../../../../../apps/api/node_modules');

// Map every bare specifier used by the diagnostic test to apps/api's installed copy.
const bare = [
  'reflect-metadata', 'cookie-parser', '@nestjs/common', '@nestjs/core',
  '@nestjs/testing', '@nestjs/platform-express', 'pg', 'rxjs',
  'class-validator', 'class-transformer', 'ioredis', 'bullmq',
  '@gcos/shared', '@gcos/contracts', '@gcos/scan-core',
];

export default defineConfig({
  resolve: {
    alias: bare.map((name) => ({
      find: name,
      replacement: path.join(API_NM, name),
    })),
  },
  test: {
    include: ['DIAGNOSTIC_ONLY_buyer-checkout.test.ts'],
    fileParallelism: false,
    env: {
      RATE_LIMIT_KEY_SECRET: 'vitest-only-rate-limit-hmac-key-32bytes',
      NODE_ENV: 'development',
      AUTH_TOKEN_SIMULATION_DELIVERY: 'true',
    },
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
