import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsIn } from '../support/imports';

const folder = join('src', 'shell');
const files = readdirSync(folder).filter((name) => name.endsWith('.ts'));
const read = (path: string) => readFileSync(path, 'utf8');
/** A file's code with its comments left out, so a rule can name a word the comments use. */
const code = (path: string) =>
  read(path)
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n');
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : entry.name.endsWith('.ts') ? [join(dir, entry.name)] : []));

describe('the shell folder', () => {
  it('holds the files this test knows', () => {
    expect(files.sort()).toEqual(['carry.ts', 'clock.ts', 'edge-page.ts', 'edge.ts', 'host.ts', 'index.ts', 'live.ts', 'move.ts', 'pages.ts', 'parts.ts', 'press.ts', 'router.ts', 'routes.ts', 'slide.ts']);
  });

  it('imports the core, the credits, and itself: no store, no sound engine, no course, no dev tool', () => {
    for (const name of files) {
      for (const from of importsIn(read(join(folder, name)))) expect(from.startsWith('./') || from.startsWith('../core/') || from === '../credits', `${name} imports ${from}`).toBe(true);
    }
  });

  it('keeps the page out of the router, the host, the clock, the live region, and the button tick, so their rules run in a test', () => {
    // The page comes in through RouterPage, ClockPage, and the elements handed over. Each web* function below is the one place a file names it.
    const banned = ['window', 'document', 'history.', 'location.', 'navigator', 'performance.', 'Date.now', 'new Date', 'localStorage', 'addEventListener('];
    // A timer called on nothing is the page's own. One called on the page handed in, as `page.setTimeout`, is not.
    const ownTimer = /(?<!\.)\b(setTimeout|setInterval|requestAnimationFrame|queueMicrotask)\b/;
    const outsideWeb = (name: string) => code(join(folder, name)).replace(/export function web\w+\([^]*?\n}\n/g, '').replace(/export interface \w+ {[^]*?\n}\n/g, '');
    for (const name of ['router.ts', 'host.ts', 'clock.ts', 'routes.ts']) {
      for (const word of banned) expect(outsideWeb(name).includes(word), `${name} uses ${word}`).toBe(false);
      expect(outsideWeb(name)).not.toMatch(ownTimer);
    }
    for (const name of ['live.ts', 'press.ts', 'parts.ts', 'pages.ts']) {
      for (const word of banned.filter((item) => item !== 'addEventListener(')) expect(code(join(folder, name)).includes(word), `${name} uses ${word}`).toBe(false);
    }
  });

  it('decides addresses in one file: nothing else in the app writes a hash or reads the history', () => {
    const others = walk('src').filter((path) => path !== join(folder, 'router.ts') && !path.startsWith(join('src', 'dev')));
    expect(others.length).toBeGreaterThan(25);
    for (const path of others) {
      for (const word of ['location.hash', 'history.pushState', 'history.replaceState', 'history.back', "'hashchange'", "'popstate'"]) expect(code(path).includes(word), `${path} uses ${word}`).toBe(false);
    }
  });

  it("is started by the app's entry alone: a screen takes from it only the shared parts, the routes, the slide, the carry, and the moves", () => {
    const others = walk('src').filter((path) => !path.startsWith(folder) && path !== join('src', 'main.ts'));
    for (const path of others) {
      for (const from of importsIn(read(path)).filter((item) => /(^|\/)shell(\/|$)/.test(item))) expect(/\/shell\/(parts|routes|slide|carry|move)$/.test(from), `${path} imports ${from}`).toBe(true);
    }
  });

  it('keeps every screen rule in the stylesheet scoped the one way: by the data-screen the shell stamps', () => {
    const sheet = read(join('src', 'screens.css')).replace(/\/\*[^]*?\*\//g, '');
    const scoped = [...sheet.matchAll(/:where\(((?:[^()]|\([^()]*\))*)\)/g)].map((match) => match[1] as string);
    const names = new Set(scoped.flatMap((inner) => [...inner.matchAll(/\[data-screen="([\w-]+)"\]/g)].map((match) => match[1] as string)));
    expect(scoped.length).toBeGreaterThan(0);
    // Kept to some screens, or kept off some: nothing else is written inside a :where().
    for (const inner of scoped) expect(inner, inner).toMatch(/^(\[data-screen="[\w-]+"\](, \[data-screen="[\w-]+"\])*|\[data-screen\]:not\(\[data-screen="[\w-]+"\](, \[data-screen="[\w-]+"\])*\))$/);
    // Each name is a screen the plan builds. One that is misspelled would match nothing, and its rule would quietly stop applying.
    for (const name of names) expect(['home', 'first', 'test', 'lesson', 'checkpoint-end', 'lesson-end', 'section-complete', 'course', 'streak', 'card', 'songbook'], name).toContain(name);
    expect(read(join(folder, 'index.ts'))).toContain("screen.dataset['screen'] = route.name;");
  });

  it('carries nothing from the design files but rules: no comment that names a page, a person, or a date', () => {
    const sheet = read(join('src', 'screens.css'));
    expect(sheet).not.toMatch(/\.html|\.js\b|20\d\d-\d\d|https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
  });
});
