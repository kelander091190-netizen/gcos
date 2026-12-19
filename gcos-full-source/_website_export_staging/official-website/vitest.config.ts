import { defineConfig } from 'vitest/config';
import path from 'node:path';

/** P27: align Vitest module resolution with tsconfig's "@/*" -> "./src/*". */
export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  test: {
    environment: 'node',
  },
});
