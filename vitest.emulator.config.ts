import { defineConfig } from 'vitest/config';

// The tests that need Firebase's emulator, which `npm run check:sync` starts around them. `npm run check` leaves them out.
export default defineConfig({
  test: { include: ['tests/sync/**/*.emulator.ts'], environment: 'node', testTimeout: 20_000, fileParallelism: false },
});
