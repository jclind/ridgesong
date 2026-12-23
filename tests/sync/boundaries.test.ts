import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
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

  it('is the only code that imports Firebase, so the site holds none of it until sync starts', () => {
    for (const file of sources()) {
      if (file.startsWith(FOLDER)) continue;
      for (const path of importsIn(readFileSync(file, 'utf8'))) expect(path.startsWith('firebase') || path.startsWith('@firebase'), `${file} imports ${path}`).toBe(false);
    }
  });
});
