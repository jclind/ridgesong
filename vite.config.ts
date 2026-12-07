import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset paths, so the build also runs from an address that is not a domain root.
  base: './',
  build: { target: 'es2022' },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
