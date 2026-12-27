import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsIn } from '../support/imports';

const FOLDER = join('src', 'account');
/** The files that hold Firebase: its side of an account, and the three ways in. */
const FIREBASE = ['apple-app.ts', 'apple.ts', 'emulator.ts', 'firebase.ts'];

describe('the account folder', () => {
  it('holds the files this test knows', () => {
    expect(readdirSync(FOLDER).sort()).toEqual(['apple-app.ts', 'apple.ts', 'config.ts', 'emulator.ts', 'firebase.ts', 'lasting.ts', 'server.ts', 'session.ts', 'web.ts']);
  });

  it('imports core, sync, and its own files, and only firebase.ts and the ways in import Firebase', () => {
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
    for (const late of [join(FOLDER, 'firebase.ts'), join(FOLDER, 'emulator.ts'), join(FOLDER, 'apple.ts'), join(FOLDER, 'apple-app.ts'), join('src', 'sync', 'firestore.ts'), join('src', 'sync', 'sync.ts'), join('src', 'sync', 'index.ts')]) expect([...reached], late).not.toContain(late);
  });

  it('is given a server by a build with a Firebase config, and besides that only by a preview and a dev build', () => {
    const main = readFileSync(join('src', 'main.ts'), 'utf8');
    const block = (opens: string): [number, number] => {
      const from = main.indexOf(opens);
      expect(from, opens).toBeGreaterThan(-1);
      return [from, main.indexOf('\n}', from)];
    };
    // The config is read as one whole word, which the build replaces with its text or with nothing. With nothing, the build drops the block.
    const config = block('if (import.meta.env.VITE_FIREBASE_CONFIG) {');
    const blocks = [config, block("if (import.meta.env.MODE === 'preview' && onPreview) {"), block("if (import.meta.env.MODE !== 'production' && import.meta.env.MODE !== 'preview') {")];
    const given = [...main.matchAll(/\bserver = (?!undefined;)/g)].map((match) => match.index);
    expect(given).toHaveLength(3);
    for (const [index, at] of given.entries()) {
      const [from, to] = blocks[index] ?? [0, 0];
      expect(at > from && at < to, main.slice(at, at + 60)).toBe(true);
    }
    // A preview's build at any address but a preview's own is given none, whatever its config.
    expect(main).toContain("if (import.meta.env.MODE === 'preview' && !onPreview) server = undefined;");
    // The real ways in are named in that one block and nowhere else in the entry.
    for (const match of main.matchAll(/import\('\.\/account\/(apple(?:-app)?)'\)/g)) expect(match.index > config[0] && match.index < config[1], match[1]).toBe(true);
    expect([...main.matchAll(/import\('\.\/account\/(apple(?:-app)?)'\)/g)].map((match) => match[1]).sort()).toEqual(['apple', 'apple-app']);
    // The app's way is given the app's sheet, and the site's none.
    expect(main).toContain("server = native ? async () => (await import('./account/apple-app')).appServer(config, native.appleSheet) : async () => (await import('./account/apple')).appleServer(config);");
    // With none, the shell is handed no account, and every screen sees `unavailable`. So it is in a browser with no Web Locks, where `webAccount` makes none.
    expect(main).toContain('const account = (server && webAccount({ win: window, store, server, ...(native ? { files: native.appFiles } : {}) })) ?? undefined;');
  });

  it('asks whoever signs a learner in for no name and no email: no file here adds a scope', () => {
    // Sign in with Apple hands over a name and an email only when asked. The account needs neither, so nothing asks.
    // Nor does one add a parameter to what Apple is asked, or read what a name or an email would come back in.
    for (const file of readdirSync(FOLDER)) expect(readFileSync(join(FOLDER, file), 'utf8'), file).not.toMatch(/addScope|setCustomParameters|\bscopes?['"]?\s*[:=(]|\.email\b|displayName|providerData|getAdditionalUserInfo/);
  });

  it("asks for none in the app's plugin either: the sheet's request has no scopes, and neither side reads a name or an email", () => {
    const code = (file: string) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .join('\n');
    const swift = code(join('ios', 'App', 'App', 'RidgeApple.swift'));
    // One request, and what it asks for is an empty list.
    expect(swift.match(/requestedScopes/g)).toHaveLength(1);
    expect(swift).toMatch(/request\.requestedScopes = \[\]/);
    for (const word of ['.fullName', '.email', 'fullName', 'email', 'givenName', 'familyName']) expect(swift.includes(word), word).toBe(false);
    // What it hands back: the three things, and nothing of the learner.
    expect([...swift.matchAll(/"(\w+)":/g)].map((match) => match[1])).toEqual(['identityToken', 'nonce', 'authorizationCode']);
    // The page's side calls it with nothing, and passes on those three alone.
    const page = code(join('src', 'native', 'index.ts'));
    expect(page).toContain('RidgeApple.signIn()');
    expect(page).toContain('return { identityToken, nonce, authorizationCode };');
    for (const word of ['fullName', 'email', 'scope']) expect(page.includes(word), word).toBe(false);
  });

  it("keeps the site's sign-in window out of the app's way: it imports none of it and hands Auth none", () => {
    const app = readFileSync(join(FOLDER, 'apple-app.ts'), 'utf8');
    const imported = [...app.matchAll(/^import \{([^}]*)\} from 'firebase\/auth';/gm)].flatMap((match) => (match[1] ?? '').split(',').map((name) => name.trim()));
    expect(imported.sort()).toEqual(['OAuthProvider', 'reauthenticateWithCredential', 'signInWithCredential']);
    expect(app).not.toMatch(/popup\s*:/);
    // And only a way that names one hands Firebase a window's code.
    expect(readFileSync(join(FOLDER, 'firebase.ts'), 'utf8')).toContain('...(way.popup ? { popupRedirectResolver: way.popup } : {})');
    expect(readFileSync(join(FOLDER, 'firebase.ts'), 'utf8')).not.toMatch(/browserPopupRedirectResolver|WithPopup/);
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
