import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsIn } from '../support/imports';

const FOLDER = join('src', 'account');
/** The two files that hold Firebase. */
const FIREBASE = ['emulator.ts', 'firebase.ts'];

describe('the account folder', () => {
  it('holds the files this test knows', () => {
    expect(readdirSync(FOLDER).sort()).toEqual(['config.ts', 'emulator.ts', 'firebase.ts', 'lasting.ts', 'server.ts', 'session.ts', 'web.ts']);
  });

  it('imports core, sync, and its own files, and only firebase.ts and emulator.ts import Firebase', () => {
    for (const file of readdirSync(FOLDER)) {
      for (const path of importsIn(readFileSync(join(FOLDER, file), 'utf8'))) {
        const firebase = path.startsWith('firebase/');
        expect(path.startsWith('./') || path.startsWith('../core/') || path.startsWith('../sync/') || (firebase && FIREBASE.includes(file)), `${file} imports ${path}`).toBe(true);
      }
    }
  });

  it('names no server in the account itself: session.ts takes one to load, and reaches the page only through what it is handed', () => {
    const code = readFileSync(join(FOLDER, 'session.ts'), 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join('\n');
    for (const word of ['localStorage', 'window', 'document', 'navigator', 'firebase', 'import(', 'setTimeout', 'Date.now']) expect(code.includes(word), `session.ts uses ${word}`).toBe(false);
    // Sync's side is types alone here, so none of its code is loaded to make an account.
    for (const line of code.split('\n').filter((text) => /from '\.\.\/sync\//.test(text))) expect(line, line).toMatch(/^import type /);
  });

  it('keeps the server, the sync loop, and all of Firebase out of what the page loads first', () => {
    // An import written out is loaded with the page, unless it is of types alone, which the build drops. Only `import()` waits until it runs.
    const outright = [/^\s*(?:import|export)\b(?!\s+type\b)[^;'"`()]*?\bfrom\s*(['"])([^'"]+)\1/gm, /^\s*import\s*(['"])([^'"]+)\1/gm];
    const importedBy = (code: string) => outright.flatMap((pattern) => [...code.matchAll(pattern)].map((match) => match[2] as string));
    expect(importedBy("import { a,\n  b } from './a';\nimport type { T } from './t';\nexport type { C } from \"./c\";\nexport { d } from './d';\nimport './e';\nconst f = () => import('./f');")).toEqual(['./a', './d', './e']);
    const reached = new Set<string>();
    const walk = (file: string) => {
      if (reached.has(file)) return;
      reached.add(file);
      for (const path of importedBy(readFileSync(file, 'utf8'))) {
        expect(path.startsWith('firebase') || path.startsWith('@firebase'), `${file} imports ${path}`).toBe(false);
        if (!path.startsWith('.')) continue;
        const next = [`${join(dirname(file), path)}.ts`, join(dirname(file), path, 'index.ts')].find((candidate) => existsSync(candidate));
        if (next) walk(next);
      }
    };
    walk(join('src', 'main.ts'));
    // The account itself is there from the start, to say who is signed in. What it loads later is not.
    expect([...reached]).toEqual(expect.arrayContaining([join(FOLDER, 'session.ts'), join(FOLDER, 'web.ts'), join(FOLDER, 'config.ts'), join('src', 'sync', 'memory.ts')]));
    for (const late of [join(FOLDER, 'firebase.ts'), join(FOLDER, 'emulator.ts'), join('src', 'sync', 'firestore.ts'), join('src', 'sync', 'sync.ts'), join('src', 'sync', 'index.ts')]) expect([...reached], late).not.toContain(late);
  });

  it('is given a server only by a preview and a dev build: a production build has no way to sign in yet, so it has no accounts', () => {
    const main = readFileSync(join('src', 'main.ts'), 'utf8');
    const block = (opens: string): [number, number] => {
      const from = main.indexOf(opens);
      expect(from, opens).toBeGreaterThan(-1);
      return [from, main.indexOf('\n}', from)];
    };
    const blocks = [block("if (import.meta.env.MODE === 'preview' && onPreview) {"), block("if (import.meta.env.MODE !== 'production' && import.meta.env.MODE !== 'preview') {")];
    const given = [...main.matchAll(/\bserver = /g)].map((match) => match.index);
    expect(given).toHaveLength(2);
    for (const at of given) expect(blocks.some(([from, to]) => at > from && at < to), main.slice(at, at + 60)).toBe(true);
    // With none, the shell is handed no account, and every screen sees `unavailable`.
    expect(main).toContain('const account = server ? webAccount({ win: window, store, server, ...(native ? { files: native.appFiles } : {}) }) : undefined;');
    expect(main).toContain("const firebase = firebaseConfig(import.meta.env['VITE_FIREBASE_CONFIG']);");
  });

  it('asks whoever signs a learner in for no name and no email: no file here adds a scope', () => {
    // Sign in with Apple hands over a name and an email only when asked. The account needs neither, so nothing asks.
    for (const file of readdirSync(FOLDER)) expect(readFileSync(join(FOLDER, file), 'utf8'), file).not.toMatch(/addScope|\bscopes?\s*[:=(]/);
  });

  it("is reached from a screen only through ctx: no screen imports the account's folder", () => {
    const screens = ['cards', 'checkpoint', 'course-page', 'first', 'home', 'lesson', 'lesson-end', 'mastery', 'offer', 'settings', 'songbook', 'streak', 'tabs', 'you', 'shell'];
    for (const screen of screens) {
      for (const file of readdirSync(join('src', screen)).filter((name) => name.endsWith('.ts'))) {
        for (const path of importsIn(readFileSync(join('src', screen, file), 'utf8'))) expect(/^\.\.\/(account|sync)(\/|$)/.test(path), `${screen}/${file} imports ${path}`).toBe(false);
      }
    }
  });
});
