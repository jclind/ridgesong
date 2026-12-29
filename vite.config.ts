import path from 'node:path';
import { loadEnv } from 'vite';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { firebaseConfig } from './src/account/config.ts';
import { headersFile } from './tools/headers.ts';
import { policy, policyHtml } from './src/privacy.ts';

/** Fills `privacy.html` with the policy's words, so the page is whole with no script. The words are the ones for this build: with accounts, or with none. */
const policyPage = (config: unknown): Plugin => ({
  name: 'ridgesong-policy',
  transformIndexHtml: {
    order: 'pre',
    handler: (html, ctx) => (path.basename(ctx.filename) === 'privacy.html' ? html.replace('<!--policy-->', () => policyHtml(policy(firebaseConfig(config) !== null))) : html),
  },
});

/** Writes `_headers` into the build, with the policy that fits it. `tools/headers.ts` says why the build makes it. */
const siteHeaders = (config: unknown): Plugin => ({
  name: 'ridgesong-site-headers',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(firebaseConfig(config)) });
  },
});

export default defineConfig(({ mode }) => {
  // The same config the page reads: the build's environment, or an env file.
  const config = loadEnv(mode, process.cwd(), 'VITE_')['VITE_FIREBASE_CONFIG'];
  return {
    // Relative asset paths, so the build also runs from an address that is not a domain root.
    base: './',
    // Three pages: the app, and the privacy policy and the help page on their own, for links from outside the app.
    build: { target: 'es2022', rolldownOptions: { input: { index: path.resolve(import.meta.dirname, 'index.html'), privacy: path.resolve(import.meta.dirname, 'privacy.html'), support: path.resolve(import.meta.dirname, 'support.html') } } },
    // The commit a deploy was built from, so a tester can tell which build is on the screen.
    define: { __BUILD__: JSON.stringify((process.env.COMMIT_REF ?? '').slice(0, 7) || 'local') },
    plugins: [policyPage(config), siteHeaders(config)],
    // Some tests build every lesson of a section many times over. One takes two seconds here and took six on a slow run of the checks, past Vitest's five.
    test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 20_000 },
  };
});
