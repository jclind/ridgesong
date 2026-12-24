import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { policyText } from '../src/privacy';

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
    // Built files sit in assets; the manifest and the icons are copied as they are.
    for (const ref of files) expect(ref, ref).toMatch(/^\.\/(assets\/|icons\/|manifest\.json$)/);
  });

  it('carries the Onest font files itself', () => {
    for (const weight of ['400', '500', '700']) {
      expect(assets.some((name) => name.startsWith(`onest-latin-${weight}-normal`) && name.endsWith('.woff2'))).toBe(true);
    }
    const css = assets.filter((name) => name.endsWith('.css')).map((name) => readFileSync(path.join(out, 'assets', name), 'utf8')).join('\n');
    // A drawing written into the sheet as a data: address names the SVG namespace, which is not a place anything is fetched from.
    expect(css.replace(/url\((['"])data:.*?\1\)/g, '')).not.toMatch(/https?:\/\//);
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
    for (const fact of ['Salamander Grand Piano V3', 'Alexander Holm', 'https://archive.org/details/SalamanderGrandPianoV3', 'Creative Commons Attribution 3.0', 'https://creativecommons.org/licenses/by/3.0/', 'cut to its first 6 seconds']) {
      expect(script, fact).toContain(fact);
    }
    // And the page has a route: the browser check follows home's link to it.
    expect(script).toMatch(/name:\s*["'`]credits["'`]/);
  });

  it('has the privacy policy on a page of its own, whole with no script, every path relative', () => {
    const page = readFileSync(path.join(out, 'privacy.html'), 'utf8');
    expect(page).not.toContain('<!--policy-->');
    expect(page).not.toMatch(/<script/);
    for (const line of policyText().split('\n')) expect(page.replace(/<[^>]+>/g, ''), line).toContain(line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
    const refs = [...page.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1] ?? '').filter((ref) => !ref.startsWith('mailto:') && !ref.startsWith('https://'));
    // Every link off the site is one a person follows. The page loads nothing from any of them.
    expect(page).not.toMatch(/<(?:link|img|script|iframe)[^>]+(?:src|href)="https?:/);
    // Its sheet, the icon, and the way back to the app, which is the folder the page is in.
    expect(refs.length).toBe(3);
    for (const ref of refs) expect(ref, ref).toMatch(/^\.\/(assets\/[\w-]+\.css|icons\/icon\.svg)?$/);
    const sheet = refs.find((ref) => ref.endsWith('.css')) ?? '';
    const css = readFileSync(path.join(out, sheet), 'utf8');
    // The sheet carries the typeface by relative path and asks no other site for anything.
    expect(css).toMatch(/url\(\.\/onest-latin-400-normal-[\w-]+\.woff2\)/);
    expect(css.replace(/url\((['"])data:.*?\1\)/g, '')).not.toMatch(/https?:\/\//);
    // The app has the same page, for inside the iOS app and for About's row.
    const script = assets.filter((name) => name.endsWith('.js')).map((name) => readFileSync(path.join(out, 'assets', name), 'utf8')).join('\n');
    expect(script).toMatch(/name:\s*["'`]privacy["'`]/);
    expect(script).toContain('What leaves your device');
  });

  it('asks no other site for anything: the only outside addresses in the build are links a person follows', () => {
    const built = assets.filter((name) => /\.(js|css)$/.test(name)).map((name) => readFileSync(path.join(out, 'assets', name), 'utf8')).join('\n') + html;
    const outside = new Set((built.match(/https?:\/\/[\w.-]+/g) ?? []).filter((address) => address !== 'http://www.w3.org'));
    // The credits' sources, the policies of the companies the privacy policy names, and the site itself, which the app posts a report to.
    expect([...outside].sort()).toEqual(['https://akismet.com', 'https://archive.org', 'https://creativecommons.org', 'https://firebase.google.com', 'https://github.com', 'https://ridgesong.jesselind.com', 'https://www.netlify.com']);
  });

  it('can be added to a home screen: a manifest and icons, every path relative', () => {
    const manifest = JSON.parse(readFileSync(path.join(out, 'manifest.json'), 'utf8')) as { name: string; short_name: string; start_url: string; scope: string; id: string; display: string; background_color: string; theme_color: string; icons: { src: string; sizes: string; type: string; purpose?: string }[] };
    // Named .json so that any static host serves it as JSON with no header rule.
    expect([manifest.name, manifest.short_name, manifest.display]).toEqual(['Ridgesong', 'Ridgesong', 'standalone']);
    // Relative to the manifest, so the app opens from wherever the site is served.
    expect([manifest.start_url, manifest.scope, manifest.id]).toEqual(['./', './', './']);
    expect(manifest.background_color).toBe(manifest.theme_color);
    expect(html).toContain(`<meta name="theme-color" content="${manifest.theme_color}"`);
    expect(manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose ?? 'any'}`).sort()).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
    for (const icon of manifest.icons) {
      expect(icon.src, icon.src).toMatch(/^\.\/icons\/[\w-]+\.png$/);
      const file = readFileSync(path.join(out, icon.src));
      // A PNG says its size at bytes 16 to 24.
      expect(`${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`, icon.src).toBe(icon.sizes);
    }
    const touch = readFileSync(path.join(out, 'icons', 'apple-touch-icon.png'));
    expect([touch.readUInt32BE(16), touch.readUInt32BE(20)]).toEqual([180, 180]);
    // An iPhone's home screen icon has no see-through corner: it would show black.
    expect(touch.readUInt8(25), 'the color type of apple-touch-icon.png').not.toBe(6);
    for (const tag of ['<link rel="manifest" href="./manifest.json"', '<link rel="apple-touch-icon" href="./icons/apple-touch-icon.png"', '<meta name="apple-mobile-web-app-capable" content="yes"', '<meta name="apple-mobile-web-app-title" content="Ridgesong"']) expect(html, tag).toContain(tag);
  });
});

/** Words only the dev folder holds: the hook's name, the sound door's name, its storage key, a seed state, and a line from the remount check. */
const DEV_WORDS = ['ridgesongDev', 'ridgesongSound', 'ridgesong.dev.clockOffset', 'checkpoint-failed', 'no seed state named', 'Shared parts'];

/** Words only the tests' sample section holds: an ID, its tune two ways, a lesson, and a line of its teaching. */
const SAMPLE_WORDS = ['stand-in-home', 'g-stand-in', 'come-thou-fount', 'Come, Thou Fount', 'Move it back to C', 'One step below home is 7'];
/** Words of sections 2 and 3: each one's ID, a lesson, and its tune. */
const SECTION_WORDS = ['key-of-g', 'tune-you-earned', 'Ode to Joy', 'six-minor-in-g', 'which-is-home', 'Auld Lang Syne'];

describe('the dev hook, which replaces saved progress', () => {
  const scripts = (dir: string) => readdirSync(path.join(dir, 'assets')).filter((name) => name.endsWith('.js')).map((name) => readFileSync(path.join(dir, 'assets', name), 'utf8')).join('\n');
  let production = '';
  let checking = '';
  let preview = '';
  const outs: string[] = [];

  beforeAll(async () => {
    for (const mode of ['production', 'check', 'preview']) {
      const out = mkdtempSync(path.join(tmpdir(), `ridgesong-${mode}-`));
      outs.push(out);
      await build({ root, mode, logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
      if (mode === 'production') production = scripts(out);
      else if (mode === 'preview') preview = scripts(out);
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

  it('leaves only its ways in for a tester in a deploy preview, which no other build runs', () => {
    expect(preview).toContain('Last question, 8 right');
    for (const word of ['ridgesongDev', 'ridgesongSound', 'ridgesongFinish', 'Shared parts']) expect(preview.includes(word), word).toBe(false);
    for (const word of ['Home, Start', 'Home, Resume', 'Streak page', 'Before the checkpoint', 'Last question, 8 right', 'Last question, 2 misses', 'Moving to section 2', 'Section 2, last question', 'Mastery test ready', 'Test, question 20', 'Test, 1 miss used', 'Mastered card', 'Practice lesson', '?try=']) {
      expect(production.includes(word), word).toBe(false);
      expect(checking.includes(word), word).toBe(false);
    }
  });

  it("holds sections 2 and 3 in every build, and the tests' sample section in none", () => {
    for (const built of [production, preview, checking]) {
      for (const word of SAMPLE_WORDS) expect(built.includes(word), word).toBe(false);
      for (const word of SECTION_WORDS) expect(built.includes(word), word).toBe(true);
    }
    // What home says once the last written section is passed.
    expect(production).toContain('Until section ');
  });

  it('is in a build made with --mode check', () => {
    for (const word of DEV_WORDS) expect(checking.includes(word), word).toBe(true);
  });
});

describe('netlify.toml', () => {
  const toml = readFileSync(path.join(root, 'netlify.toml'), 'utf8');

  it('lets search engines list the site, now that it is released', () => {
    expect(toml).not.toMatch(/X-Robots-Tag|noindex/);
  });

  it('opens the app from any path', () => {
    expect(toml).toMatch(/from\s*=\s*"\/\*"\s+to\s*=\s*"\/index\.html"\s+status\s*=\s*200/);
  });

  it('lets scripts come only from the site', () => {
    expect(toml).toMatch(/script-src 'self';/);
    expect(toml).not.toMatch(/script-src[^;]*unsafe/);
  });
});
