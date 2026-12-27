import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsIn } from '../support/imports';

const FOLDER = join('src', 'sync');
/** Every source file under `src`, with its path from `src`. */
const sources = (folder = 'src'): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? sources(join(folder, entry.name)) : /\.ts$/.test(entry.name) ? [join(folder, entry.name)] : []));

describe('the sync folder', () => {
  it('holds the files this test knows', () => {
    expect(readdirSync(FOLDER).sort()).toEqual(['firestore.ts', 'index.ts', 'memory.ts', 'remote.ts', 'sync.ts']);
  });

  it('imports core and its own files, and only firestore.ts imports Firebase', () => {
    for (const file of readdirSync(FOLDER)) {
      for (const path of importsIn(readFileSync(join(FOLDER, file), 'utf8'))) {
        const firebase = path.startsWith('firebase/');
        expect(path.startsWith('./') || path.startsWith('../core/') || (firebase && file === 'firestore.ts'), `${file} imports ${path}`).toBe(true);
      }
    }
  });

  it("is the only code that imports Firebase, with the account's own side of it and its three ways in", () => {
    const account = ['firebase.ts', 'apple.ts', 'apple-app.ts', 'emulator.ts'].map((name) => join('src', 'account', name));
    for (const file of sources()) {
      if (file.startsWith(FOLDER) || account.includes(file)) continue;
      for (const path of importsIn(readFileSync(file, 'utf8'))) expect(path.startsWith('firebase') || path.startsWith('@firebase'), `${file} imports ${path}`).toBe(false);
    }
  });

  it('keeps Firebase out of what the page loads first: nothing the entry imports outright leads to firestore.ts', () => {
    // An import written out is loaded with the page. Only `import()` waits until it runs, so that is the one way to firestore.ts.
    const outright = [/\b(?:import|export)\b[^;'"`()]*?\bfrom\s*(['"])([^'"]+)\1/g, /\bimport\s*(['"])([^'"]+)\1/g];
    const importedBy = (code: string) => outright.flatMap((pattern) => [...code.matchAll(pattern)].map((match) => match[2] as string));
    expect(importedBy("import { a,\n  b } from './a';\nexport type { C } from \"./c\";\nimport './d';\nconst e = () => import('./e');")).toEqual(['./a', './c', './d']);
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
    expect(reached.size).toBeGreaterThan(20);
    expect([...reached]).not.toContain(join(FOLDER, 'firestore.ts'));
  });
});
