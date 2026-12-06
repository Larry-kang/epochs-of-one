import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tools/rental-balance.test.ts'],
    setupFiles: ['tests/setup.ts'],
    testTimeout: 120_000,
  },
});
