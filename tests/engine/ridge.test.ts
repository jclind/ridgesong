import { describe, expect, it } from 'vitest';
import { SECTION_1 } from '../../src/courses/theory';
import { PLANNED } from '../../src/courses/theory/planned';
import { repeatsItself, ridgeOf, sectionProblems } from '../../src/engine';
import type { SectionSpec } from '../../src/engine';

/** Section 1 with one lesson fewer, and so a stop fewer than its tune has notes. */
const shorter = (ridge: readonly number[] | undefined, drop = 'hear-1-4-5'): SectionSpec => ({ ...SECTION_1, lessons: SECTION_1.lessons.filter(({ id }) => id !== drop), ...(ridge ? { ridge } : {}) });
const about = (section: SectionSpec) => sectionProblems(section).filter((problem) => /ridge/.test(problem));

describe("a section's ridge", () => {
  it('is every note of its tune until the section says which', () => {
    expect(ridgeOf(SECTION_1)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(ridgeOf({ ...SECTION_1, ridge: [0, 1, 2, 4, 5, 6, 7, 8] })).toEqual([0, 1, 2, 4, 5, 6, 7, 8]);
  });

  it('can leave a note of the tune out, so a section has fewer lessons than its tune has notes', () => {
    expect(about(shorter([0, 1, 2, 4, 5, 6, 7, 8]))).toEqual([]);
    // The tune is the same nine notes, and a question about one of them is still the same question.
    expect(shorter([0, 1, 2, 4, 5, 6, 7, 8]).tune).toBe(SECTION_1.tune);
  });

  it('has a stop for each lesson', () => {
    expect(about(shorter(undefined))).toEqual(['Section c has 8 lessons, and its ridge has 9 stops.']);
    expect(about({ ...SECTION_1, ridge: [0, 1, 2, 4, 5, 6, 7, 8] })).toEqual(['Section c has 9 lessons, and its ridge has 8 stops.']);
  });

  it('names only notes its tune has, each once, in the order they are sung', () => {
    const wrong = ["Section c's ridge names a note its tune doesn't have, or names its notes out of order."];
    expect(about(shorter([0, 1, 2, 4, 5, 6, 7, 9]))).toEqual(wrong);
    expect(about(shorter([0, 1, 2, 5, 4, 6, 7, 8]))).toEqual(wrong);
    expect(about(shorter([0, 1, 2, 2, 5, 6, 7, 8]))).toEqual(wrong);
    expect(about(shorter([-1, 1, 2, 4, 5, 6, 7, 8]))).toEqual(wrong);
  });
});

describe('a ridge that is one shape twice', () => {
  it('is caught when its second half is its first half again, at the same height or another', () => {
    expect(repeatsItself([0, 1, 0, -2, 0, 1, 0, -2])).toBe(true);
    expect(repeatsItself([0, 2, 3, 4, 0, 2, 3, 4])).toBe(true);
    expect(repeatsItself([0, 2, 4, 2, 1, 3, 5, 3])).toBe(true);
    // An odd count leaves the middle stop out.
    expect(repeatsItself([0, 2, 4, 9, 0, 2, 4])).toBe(true);
  });

  it('passes a ridge whose halves differ, and one too short to have halves', () => {
    expect(repeatsItself([2, 2, 3, 4, 4, 3, 2, 1])).toBe(false);
    expect(repeatsItself([0, 1, 0, -2, 0, 1, 0, -3])).toBe(false);
    expect(repeatsItself([0, 1, 0, 1])).toBe(false);
    expect(repeatsItself([])).toBe(false);
  });

  it("fails a section, and section 1's ridge is not one", () => {
    expect(about(SECTION_1)).toEqual([]);
    const twice = [0, 1, 0, -2, 4, 0, 1, 0, -2].map((position) => ({ position, beats: 1, syllable: 'la' }));
    expect(about({ ...SECTION_1, tune: { ...SECTION_1.tune, stops: twice } })).toEqual(["Section c's ridge is one shape twice: its second half goes up and down as its first half does."]);
  });

  it('is what one planned ridge is today, which the check will meet when its section is written', () => {
    expect(PLANNED.filter(({ shape }) => repeatsItself(shape)).map(({ id }) => id)).toEqual(['4']);
  });
});
