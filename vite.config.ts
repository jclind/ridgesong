import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { policyHtml } from './src/privacy.ts';

/** Fills `privacy.html` with the policy's words, so the page is whole with no script. */
const policyPage = (): Plugin => ({
  name: 'ridgesong-policy',
  transformIndexHtml: {
    order: 'pre',
    handler: (html, ctx) => (path.basename(ctx.filename) === 'privacy.html' ? html.replace('<!--policy-->', () => policyHtml()) : html),
  },
});

export default defineConfig({
  // Relative asset paths, so the build also runs from an address that is not a domain root.
  base: './',
  plugins: [policyPage()],
  // Two pages: the app, and the privacy policy on its own for a link from outside the app.
  build: { target: 'es2022', rolldownOptions: { input: { index: path.resolve(import.meta.dirname, 'index.html'), privacy: path.resolve(import.meta.dirname, 'privacy.html') } } },
  // The commit a deploy was built from, so a tester can tell which build is on the screen.
  define: { __BUILD__: JSON.stringify((process.env.COMMIT_REF ?? '').slice(0, 7) || 'local') },
  // Some tests build every lesson of a section many times over. One takes two seconds here and took six on a slow run of the checks, past Vitest's five.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 20_000 },
});
