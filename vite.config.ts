import { loadEnv } from 'vite';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { firebaseConfig } from './src/account/config.ts';
import { headersFile } from './tools/headers.ts';

/** Writes `_headers` into the build, with the policy that fits it. `tools/headers.ts` says why the build makes it. */
const siteHeaders = (config: unknown): Plugin => ({
  name: 'ridgesong-site-headers',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(firebaseConfig(config)) });
  },
});

export default defineConfig(({ mode }) => ({
  // Relative asset paths, so the build also runs from an address that is not a domain root.
  base: './',
  build: { target: 'es2022' },
  // The commit a deploy was built from, so a tester can tell which build is on the screen.
  define: { __BUILD__: JSON.stringify((process.env.COMMIT_REF ?? '').slice(0, 7) || 'local') },
  // The same config the page reads: the build's environment, or an env file.
  plugins: [siteHeaders(loadEnv(mode, process.cwd(), 'VITE_')['VITE_FIREBASE_CONFIG'])],
  // Some tests build every lesson of a section many times over. One takes two seconds here and took six on a slow run of the checks, past Vitest's five.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 20_000 },
}));
