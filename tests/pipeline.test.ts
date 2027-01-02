import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { policy, policyText } from '../src/privacy';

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

  it('ships the licenses of the code a signed-in learner is sent, and NOTICE names each', () => {
    expect(readFileSync(path.join(out, 'licenses', 'Firebase-Apache-2.0.txt'), 'utf8')).toContain('Apache License');
    expect(readFileSync(path.join(out, 'licenses', 'idb-ISC.txt'), 'utf8')).toContain('ISC License');
    const notice = readFileSync(path.join(root, 'NOTICE'), 'utf8');
    for (const fact of ['Firebase JavaScript SDK', 'Copyright Google LLC', 'Apache License, Version 2.0', 'licenses/Firebase-Apache-2.0.txt', 'idb', 'ISC License', 'licenses/idb-ISC.txt']) expect(notice, fact).toContain(fact);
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
    // And the page has a route: the browser check follows Settings' link to it.
    expect(script).toMatch(/name:\s*["'`]credits["'`]/);
  });

  it("has the help page the App Store's support link opens: no script, one address to write to, nothing loaded from another site, and rows Settings still has", () => {
    const page = readFileSync(path.join(out, 'support.html'), 'utf8');
    expect(page).not.toMatch(/<script/);
    expect(page).toContain('href="mailto:apps@jesselind.com"');
    expect(page).not.toMatch(/https?:/);
    const settings = ['settings/index.ts', 'offer/words.ts'].map((file) => readFileSync(path.join(root, 'src', file), 'utf8')).join('');
    for (const words of ['Danger zone', 'Delete account', 'backup code']) {
      expect(page, words).toContain(words);
      expect(settings.toLowerCase(), words).toContain(words.toLowerCase());
    }
  });

  it('has the privacy policy on a page of its own, whole with no script, every path relative', () => {
    const page = readFileSync(path.join(out, 'privacy.html'), 'utf8');
    expect(page).not.toContain('<!--policy-->');
    expect(page).not.toMatch(/<script/);
    // The policy on every path lets this page load its own sheet and typeface.
    const headers = readFileSync(path.join(out, '_headers'), 'utf8');
    expect(headers.startsWith('/*\n  Content-Security-Policy: ')).toBe(true);
    expect(headers).toContain("style-src 'self' 'unsafe-inline';");
    expect(headers).toContain("font-src 'self';");
    // This build has no Firebase config, so its words are the ones with no accounts.
    for (const line of policyText(policy(false)).split('\n')) expect(page.replace(/<[^>]+>/g, ''), line).toContain(line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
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
    // The app has the same page, for inside the iOS app and for Settings' foot link.
    const script = assets.filter((name) => name.endsWith('.js')).map((name) => readFileSync(path.join(out, 'assets', name), 'utf8')).join('\n');
    expect(script).toMatch(/name:\s*["'`]privacy["'`]/);
    expect(script).toContain('What leaves your device');
  });

  it('asks no other site for anything: the only outside addresses in the build are links a person follows', () => {
    const built = assets.filter((name) => /\.(js|css)$/.test(name)).map((name) => readFileSync(path.join(out, 'assets', name), 'utf8')).join('\n') + html;
    const outside = new Set((built.match(/https?:\/\/[\w.-]+/g) ?? []).filter((address) => address !== 'http://www.w3.org'));
    // The credits' sources, the policies of the companies the privacy policy names, and the site itself, which the app posts a report to, and the iPhone app's page in the App Store.
    expect([...outside].sort()).toEqual(['https://akismet.com', 'https://apps.apple.com', 'https://archive.org', 'https://creativecommons.org', 'https://firebase.google.com', 'https://github.com', 'https://ridgesong.jesselind.com', 'https://www.netlify.com']);
  });

  it("names one app in Safari's banner, Settings' link, and the README", () => {
    const id = /<meta name="apple-itunes-app" content="app-id=(\d+)"/.exec(html)?.[1];
    expect(id).toBeDefined();
    const script = assets.filter((name) => name.endsWith('.js')).map((name) => readFileSync(path.join(out, 'assets', name), 'utf8')).join('\n');
    const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
    for (const text of [script, readme]) expect([...text.matchAll(/https:\/\/apps\.apple\.com\/app\/ridgesong\/id(\d+)/g)].map((match) => match[1])).toEqual([id]);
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

/** Addresses only Firebase's own code names: Auth's, and Firestore's. */
const FIREBASE_WORDS = ['identitytoolkit.googleapis.com', 'firestore.googleapis.com'];
/** Words only the stand-in for the server's side of accounts holds: its keys. */
const STAND_IN_WORDS = ['ridgesong.standin.session', 'ridgesong.standin.events.'];
/** Words only the emulators' way in holds: the project they run as, and the Auth emulator's address. */
const EMULATOR_WORDS = ['demo-ridgesong', '127.0.0.1:9099'];

describe('the dev hook, which replaces saved progress', () => {
  const scripts = (dir: string) => readdirSync(path.join(dir, 'assets')).filter((name) => name.endsWith('.js')).map((name) => readFileSync(path.join(dir, 'assets', name), 'utf8')).join('\n');
  /** The scripts a page loads before anything asks for more: the one the page names, and every script that one imports outright, and so on. */
  const first = (dir: string) => {
    const page = readFileSync(path.join(dir, 'index.html'), 'utf8');
    const entry = /<script[^>]+src="\.\/assets\/([^"]+\.js)"/.exec(page)?.[1];
    if (!entry) throw new Error('the built page names no script');
    const reached = new Map<string, string>();
    const walk = (name: string) => {
      if (reached.has(name)) return;
      const code = readFileSync(path.join(dir, 'assets', name), 'utf8');
      reached.set(name, code);
      // A built script imports another outright as `import ... from "./x.js"` or `import "./x.js"`. `import("./x.js")` waits until it runs.
      for (const match of code.matchAll(/\bimport\s*(?:[^"'()]*?\bfrom\s*)?["']\.\/([^"']+\.js)["']/g)) walk(match[1] as string);
    };
    walk(entry);
    return [...reached.values()].join('\n');
  };
  let production = '';
  let checking = '';
  let preview = '';
  const firsts: Record<string, string> = {};
  const outs: string[] = [];

  beforeAll(async () => {
    for (const mode of ['production', 'check', 'preview']) {
      const out = mkdtempSync(path.join(tmpdir(), `ridgesong-${mode}-`));
      outs.push(out);
      await build({ root, mode, logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
      firsts[mode] = first(out);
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
    for (const word of ['Home, Start', 'Lesson 3, four answered', 'Streak page', 'Before the checkpoint', 'Last question, 8 right', 'Last question, 2 misses', 'Moving to section 2', 'Section 2, last question', 'Mastery test ready', 'Test, question 20', 'Test, 1 miss used', 'Mastered card', 'Practice lesson', '?try=']) {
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

  it('loads none of Firebase with the page, in any build: only signing in asks for it', () => {
    // Addresses only Firebase Auth and Firestore name. A check build holds both, for the emulators, in scripts the page asks for later.
    for (const word of FIREBASE_WORDS) expect(checking.includes(word), word).toBe(true);
    for (const [mode, loaded] of Object.entries(firsts)) {
      expect(loaded.length, mode).toBeGreaterThan(100_000);
      for (const word of FIREBASE_WORDS) expect(loaded.includes(word), `${mode}: ${word}`).toBe(false);
    }
  });

  it('gives a production build no accounts: no Firebase config, no server to sign in to, and no stand-in for one', () => {
    for (const word of [...FIREBASE_WORDS, ...STAND_IN_WORDS, ...EMULATOR_WORDS]) expect(production.includes(word), word).toBe(false);
    // What You would say of an account is in the build, since You is one screen. With no server it draws none of it.
    expect(production).toContain('Continue with Apple');
  });

  it('gives a deploy preview the stand-in and its ways in, and never the emulators', () => {
    for (const word of [...STAND_IN_WORDS, 'You, signed in', 'You, another account was here', "Delete account, it doesn't go through"]) expect(preview.includes(word), word).toBe(true);
    for (const word of [...FIREBASE_WORDS, ...EMULATOR_WORDS]) expect(preview.includes(word), word).toBe(false);
    for (const word of EMULATOR_WORDS) expect(checking.includes(word), word).toBe(true);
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

  it('leaves the content policy to the build, so there is one and never two', () => {
    // A browser holds a page to every policy it is sent, so a second one here could only narrow the build's.
    expect(toml).not.toMatch(/^\s*Content-Security-Policy\s*=/m);
  });
});

describe('the content policy a build writes', () => {
  const STRICT = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
  const outs: string[] = [];
  const built = async (mode: string, config?: string) => {
    const out = mkdtempSync(path.join(tmpdir(), `ridgesong-headers-${mode}-`));
    outs.push(out);
    const before = process.env['VITE_FIREBASE_CONFIG'];
    if (config === undefined) delete process.env['VITE_FIREBASE_CONFIG'];
    else process.env['VITE_FIREBASE_CONFIG'] = config;
    try {
      await build({ root, mode, logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
    } finally {
      if (before === undefined) delete process.env['VITE_FIREBASE_CONFIG'];
      else process.env['VITE_FIREBASE_CONFIG'] = before;
    }
    const scripts = readdirSync(path.join(out, 'assets')).filter((name) => name.endsWith('.js'));
    return { headers: readFileSync(path.join(out, '_headers'), 'utf8'), policy: readFileSync(path.join(out, 'privacy.html'), 'utf8'), names: scripts, code: scripts.map((name) => readFileSync(path.join(out, 'assets', name), 'utf8')).join('\n') };
  };
  afterAll(() => {
    for (const out of outs) rmSync(out, { recursive: true, force: true });
  });

  it('is the strict one, on every path, in a build with no Firebase config: the live site and a deploy preview alike', async () => {
    for (const mode of ['production', 'preview']) expect((await built(mode)).headers, mode).toBe(`/*\n  Content-Security-Policy: ${STRICT}\n`);
  });

  it('widens only in a build with a config, which is also the only build that holds Sign in with Apple and Firebase', async () => {
    const config = JSON.stringify({ apiKey: 'a-key', projectId: 'a-project', authDomain: 'a-project.firebaseapp.com' });
    const [plain, wide] = [await built('production'), await built('production', config)];
    expect(wide.headers).toContain("script-src 'self' https://apis.google.com;");
    expect(wide.headers).toContain("connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com;");
    expect(wide.headers).toContain('frame-src https://a-project.firebaseapp.com;');
    expect(wide.headers.split('\n')).toHaveLength(3);
    // The ways in and Firebase's side are files of their own, asked for only on signing in.
    expect(wide.names.some((name) => /^apple-[\w-]+\.js$/.test(name) && !name.startsWith('apple-app-'))).toBe(true);
    expect(wide.names.some((name) => name.startsWith('apple-app-'))).toBe(true);
    expect(wide.code).toContain('identitytoolkit.googleapis.com');
    expect(wide.code).toContain('a-project.firebaseapp.com');
    expect(plain.names.some((name) => name.startsWith('apple'))).toBe(false);
    expect(plain.code).not.toContain('identitytoolkit.googleapis.com');
    // The privacy policy follows: each build's page says what that build does.
    expect(plain.policy).toContain('Ridgesong has no accounts.');
    expect(plain.policy).not.toContain('Sign in with Apple');
    expect(wide.policy).toContain('Signing in is with Sign in with Apple');
    expect(wide.policy).not.toContain('Ridgesong has no accounts.');
  });

  it('stays strict, with no accounts, when the config is not one', async () => {
    const odd = await built('production', 'not json');
    expect(odd.headers).toBe(`/*\n  Content-Security-Policy: ${STRICT}\n`);
    expect(odd.code).toContain('VITE_FIREBASE_CONFIG is not a Firebase config');
  });
});
