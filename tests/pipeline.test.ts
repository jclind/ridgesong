import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');

describe('the built site', () => {
  let out = '';
  let html = '';
  let assets: string[] = [];

  beforeAll(async () => {
    out = mkdtempSync(path.join(tmpdir(), 'ridgesong-build-'));
    await build({ root, logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
    html = readFileSync(path.join(out, 'index.html'), 'utf8');
    assets = readdirSync(path.join(out, 'assets'));
  });

  afterAll(() => {
    rmSync(out, { recursive: true, force: true });
  });

  it('loads its script and styles by relative path', () => {
    const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1] ?? '');
    const files = refs.filter((ref) => !ref.startsWith('data:'));
    expect(files.length).toBeGreaterThanOrEqual(2);
    for (const ref of files) expect(ref, ref).toMatch(/^\.\/assets\//);
  });

  it('carries the Onest font files itself', () => {
    for (const weight of ['400', '500', '700']) {
      expect(assets.some((name) => name.startsWith(`onest-latin-${weight}-normal`) && name.endsWith('.woff2'))).toBe(true);
    }
    const css = assets.filter((name) => name.endsWith('.css')).map((name) => readFileSync(path.join(out, 'assets', name), 'utf8')).join('\n');
    expect(css).not.toMatch(/https?:\/\//);
  });

  it('ships the font license beside the font', () => {
    expect(readFileSync(path.join(out, 'licenses', 'Onest-OFL.txt'), 'utf8')).toContain('SIL Open Font License');
  });
});

describe('netlify.toml', () => {
  const toml = readFileSync(path.join(root, 'netlify.toml'), 'utf8');

  it('keeps the site out of search engines until release', () => {
    expect(toml).toMatch(/X-Robots-Tag\s*=\s*"noindex"/);
  });

  it('opens the app from any path', () => {
    expect(toml).toMatch(/from\s*=\s*"\/\*"\s+to\s*=\s*"\/index\.html"\s+status\s*=\s*200/);
  });

  it('lets scripts come only from the site', () => {
    expect(toml).toMatch(/script-src 'self';/);
    expect(toml).not.toMatch(/script-src[^;]*unsafe/);
  });
});
