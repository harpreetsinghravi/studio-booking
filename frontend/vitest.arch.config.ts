import { defineConfig } from 'vitest/config';

// Architecture rules as executable tests (angular-expertise/references/architecture.md).
export default defineConfig({
  test: { environment: 'node', include: ['arch/**/*.spec.ts'] },
});
