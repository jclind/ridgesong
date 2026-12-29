import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe("the screen's column", () => {
  it('fills every phone held upright, the widest at 440 px, and is 430 px in a wider window', () => {
    const sheet = read('src/app.css');
    expect(sheet).toMatch(/:root \{[^}]*--column: 430px;/);
    const phones = /@media \(max-width: (\d+)px\) \{\s*:root \{\s*--column: 100%;/.exec(sheet);
    expect(Number(phones?.[1])).toBeGreaterThanOrEqual(440);
    // The board is hidden just as far up.
    expect([...sheet.matchAll(/@media \(max-width: (\d+)px\)/g)].map((match) => match[1])).toEqual(expect.arrayContaining([phones?.[1]]));
    expect(sheet).not.toContain('@media (max-width: 430px)');
  });

  it('is one number: nothing else in a sheet says how wide it is', () => {
    for (const path of ['src/app.css', 'src/screens.css', 'src/privacy.css', 'src/intro/intro.css']) expect(read(path).replace('--column: 430px;', ''), path).not.toMatch(/\b(430|215)px/);
  });
});
