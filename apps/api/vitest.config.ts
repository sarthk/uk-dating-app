import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    // Database specs create the cluster-wide app_user role while migrating, so run one file at a time.
    fileParallelism: false,
    // The public local-development key from .env.example, so the API's modules can start in tests.
    env: {
      FIELD_ENCRYPTION_KEY: 'ZGV2LW9ubHkta2V5LWRvLW5vdC11c2UtaW4tcHJvZCE=',
      VERIFICATION_VENDOR_SECRET: 'ZGV2LW9ubHktdmVuZG9yLXNlY3JldC1sb2NhbCEhISE=',
    },
    include: ['src/**/*.spec.ts', 'test/**/*.e2e-spec.ts'],
  },
});
