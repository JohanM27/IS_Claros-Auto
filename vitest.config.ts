import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['frontend/src/**/*.test.ts?(x)', 'backend/src/**/*.test.ts'],
    // PostgreSQL integration files share one isolated CI database and read global totals.
    fileParallelism: process.env.RUN_INVENTORY_PG_TESTS !== '1',
  },
})
