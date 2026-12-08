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

  it('carries the 17 piano samples itself, by relative path', () => {
    const samples = assets.filter((name) => name.endsWith('.mp3'));
    expect(samples).toHaveLength(17);
    const script = assets.filter((name) => name.endsWith('.js')).map((name) => readFileSync(path.join(out, 'assets', name), 'utf8')).join('\n');
    for (const name of samples) expect(script, name).toContain(name);
    // No sample is fetched from another site, and none by a path from the domain root.
    expect(script).not.toMatch(/["'`]\/assets\/[^"'`]+\.mp3/);
    expect(script).not.toMatch(/https?:\/\/[^"'`\s]+\.mp3/);
  });

  it('never serves the piano samples without their credit: the Credits page is in the same script', () => {
    const script = assets.filter((name) => name.endsWith('.js')).map((name) => readFileSync(path.join(out, 'assets', name), 'utf8')).join('\n');
    for (const fact of ['Salamander Grand Piano V3', 'Alexander Holm', 'https://archive.org/details/SalamanderGrandPianoV3', 'Creative Commons Attribution 3.0', 'https://creativecommons.org/licenses/by/3.0/', 'cut to its first 6 seconds', '#credits']) {
      expect(script, fact).toContain(fact);
    }
  });
});

/** Words only the dev folder holds: the hook's name, the sound door's name, its storage key, a seed state, and a line from the remount check. */
const DEV_WORDS = ['ridgesongDev', 'ridgesongSound', 'ridgesong.dev.clockOffset', 'checkpoint-failed', 'no seed state named'];

describe('the dev hook, which replaces saved progress', () => {
  const scripts = (dir: string) => readdirSync(path.join(dir, 'assets')).filter((name) => name.endsWith('.js')).map((name) => readFileSync(path.join(dir, 'assets', name), 'utf8')).join('\n');
  let production = '';
  let checking = '';
  const outs: string[] = [];

  beforeAll(async () => {
    for (const mode of ['production', 'check']) {
      const out = mkdtempSync(path.join(tmpdir(), `ridgesong-${mode}-`));
      outs.push(out);
      await build({ root, mode, logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
      if (mode === 'production') production = scripts(out);
      else checking = scripts(out);
    }
  });

  afterAll(() => {
    for (const out of outs) rmSync(out, { recursive: true, force: true });
  });

  it('is not in the production build, in any script', () => {
    expect(production.length).toBeGreaterThan(0);
    for (const word of DEV_WORDS) expect(production.includes(word), word).toBe(false);
    // Nor is the course data it would need to seed, which the one page doesn't use yet.
    expect(production).not.toMatch(/\?seed=/);
  });

  it('is in a build made with --mode check', () => {
    for (const word of DEV_WORDS) expect(checking.includes(word), word).toBe(true);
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
