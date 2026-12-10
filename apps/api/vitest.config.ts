import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    // Database specs create the cluster-wide app_user role while migrating, so run one file at a time.
    fileParallelism: false,
    include: ['src/**/*.spec.ts', 'test/**/*.e2e-spec.ts'],
  },
});
