import { describe, expect, it } from 'vitest';
import { landsAfter } from '../../src/shell/move';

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
