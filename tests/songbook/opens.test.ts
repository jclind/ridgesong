import { describe, expect, it } from 'vitest';
import { opensOn, tellsOfTest } from '../../src/cards/opens';

describe('the day a mastery test opens, as its card says it', () => {
  it('is tomorrow with a day to go', () => {
    expect(opensOn('2026-12-15', 1)).toBe('tomorrow');
  });

  it("is the day's name with more than one, across the end of a week, a month and a year", () => {
    // 2026-12-15 is a Tuesday.
    expect([2, 3, 4].map((days) => opensOn('2026-12-15', days))).toEqual(['Thursday', 'Friday', 'Saturday']);
    expect(opensOn('2026-12-18', 3)).toBe('Monday');
    expect(opensOn('2026-12-30', 4)).toBe('Sunday');
    expect(opensOn('2028-02-27', 3)).toBe('Wednesday');
  });
});

describe('the card whose win is followed by the page about the mastery test', () => {
  it("is the course's first, and no other", () => {
    const course = { sections: [{ id: 'a' }, { id: 'b' }] };
    expect(course.sections.map((section) => tellsOfTest(course, section))).toEqual([true, false]);
    expect(tellsOfTest({ sections: [] }, { id: 'a' })).toBe(false);
  });
});
