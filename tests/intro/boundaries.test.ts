import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsIn } from '../support/imports';

const folder = join('src', 'intro');
const code = readFileSync(join(folder, 'index.ts'), 'utf8');
const sheet = readFileSync(join(folder, 'intro.css'), 'utf8');
const main = readFileSync(join('src', 'main.ts'), 'utf8');

describe('the startup screen', () => {
  it('holds the files this test knows, and imports the core, the shared parts, and the size of home\'s ridge', () => {
    expect(readdirSync(folder).sort()).toEqual(['index.ts', 'intro.css']);
    expect(importsIn(code).sort()).toEqual(['../core/controller', '../home/ridge', '../shell/parts', './intro.css']);
  });

  it('takes its clock and its page from the entry, and makes no sound', () => {
    const lines = code.split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');
    for (const word of ['window', 'document.', 'setTimeout', 'requestAnimationFrame', 'performance.', 'Date.now', 'AudioContext', 'localStorage', 'location', 'history.', 'sound.', 'cues.', '.wake(']) expect(lines.includes(word), word).toBe(false);
  });

  it('is loaded on demand, in the app or where the address of a build that is not production asks', () => {
    expect(main).not.toMatch(/^import[^(\n]*['"]\.\/intro/m);
    expect(main).toContain("const introCode = opens ? import('./intro') : null;");
    expect(main).toMatch(/const opens = inApp \? .+ : import\.meta\.env\.MODE !== 'production' && .+has\('startup'\);/);
  });

  it("aims at classes the pages still draw: home's ground, and the first visit's hill", () => {
    const home = ['home/range.ts', 'home/index.ts', 'tabs/index.ts', 'shell/parts.ts'].map((path) => readFileSync(join('src', path), 'utf8')).join('');
    const first = readFileSync(join('src', 'first', 'opening.ts'), 'utf8');
    for (const name of ['sky69', 'land69', 'range69', 'dots69', 'cards', 'hdr60', 'tabs57']) expect(home, name).toContain(name);
    for (const name of ['hill61', 'rise', 'name61', 'have79', 'lead61', 'sound61', 'go12']) expect(first, name).toContain(name);
    // The page's rise is timed in both places.
    const rises = Number(/^const RISES = ([\d.]+);/m.exec(code)?.[1]);
    expect(rises).toBeGreaterThan(0);
    expect([...sheet.matchAll(/animation: intro-(?:land|hill) ([\d.]+)s/g)].map((match) => Number(match[1]))).toEqual([rises, rises]);
  });
});
