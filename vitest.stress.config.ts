import { defineConfig } from 'vitest/config';

// The model of sync on many seeds, which `npm run stress:sync` starts in a few processes. `npm run check` leaves it out, and runs a small fixed set in tests/sync/model.test.ts.
export default defineConfig({
  test: { include: ['tests/sync/stress.ts'], environment: 'node', testTimeout: 0 },
});
