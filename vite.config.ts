import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset paths, so the build also runs from an address that is not a domain root.
  base: './',
  build: { target: 'es2022' },
  // The commit a deploy was built from, so a tester can tell which build is on the screen.
  define: { __BUILD__: JSON.stringify((process.env.COMMIT_REF ?? '').slice(0, 7) || 'local') },
  // Some tests build every lesson of a section many times over. One takes two seconds here and took six on a slow run of the checks, past Vitest's five.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 20_000 },
});
