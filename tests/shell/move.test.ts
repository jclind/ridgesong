import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { KEYS_GROWN, landsAfter } from '../../src/shell/move';

describe("the streak page's notes, on their way home", () => {
  it('land one after another: the last of seven 1.65 s after home is drawn', () => {
    expect(landsAfter(7)).toBe(1650);
  });

  it('take a tenth of a second more for each note more, and one note alone takes as long as none', () => {
    expect(landsAfter(8) - landsAfter(7)).toBe(95);
    expect(landsAfter(1)).toBe(1080);
    expect(landsAfter(0)).toBe(landsAfter(1));
  });
});

describe("the stats page's swirl into the streak page", () => {
  it('is over before the streak page presses its first key, 550 ms after it is drawn', () => {
    expect(KEYS_GROWN).toBeLessThan(550);
  });

  it('finds the keys it brings in: the streak page still draws `.bigwrap` and `.bigkeys`', () => {
    const page = readFileSync(join('src', 'lesson-end', 'index.ts'), 'utf8');
    const move = readFileSync(join('src', 'shell', 'move.ts'), 'utf8');
    for (const name of ['bigwrap', 'bigkeys']) {
      expect(page).toMatch(new RegExp(`class="[^"]*\\b${name}\\b`));
      expect(move).toContain(`'.${name}'`);
    }
  });
});
