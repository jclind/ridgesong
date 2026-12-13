import { describe, expect, it } from 'vitest';
import { SECTION_1 } from '../../src/courses/theory';
import { fillTo, ridge, stopNotes, stopPoints, tuneNotes } from '../../src/home/ridge';

const notes = stopNotes(SECTION_1);
const points = stopPoints(notes);

describe('the ridge', () => {
  it("has a stop a lesson, each on its note of the section's tune, as high as its note", () => {
    expect(notes).toEqual([67, 72, 76, 72, 76, 74, 72, 69, 67]);
    expect(points).toHaveLength(SECTION_1.lessons.length);
    expect(points[0]).toEqual([38, 298]);
    expect(points[2]).toEqual([116.5, 64]);
    expect(points[8]).toEqual([352, 298]);
    for (const [i, note] of notes.entries()) for (const [j, other] of notes.entries()) if (note > other) expect(points[i]?.[1]).toBeLessThan(points[j]?.[1] ?? 0);
  });

  it('has a stop only on the notes its section picks, when the tune has more notes than the section has lessons', () => {
    const section = { ...SECTION_1, lessons: SECTION_1.lessons.slice(1), ridge: [0, 1, 2, 4, 5, 6, 7, 8] };
    expect(stopNotes(section)).toEqual([67, 72, 76, 76, 74, 72, 69, 67]);
    expect(stopPoints(stopNotes(section))).toHaveLength(section.lessons.length);
    expect(tuneNotes(section)).toEqual(notes);
  });

  it('fills as far as the flag, on the first stop too, and everything after the last', () => {
    expect(fillTo(points, 0)).toBe(38);
    expect(fillTo(points, 2)).toBe(116.5);
    expect(fillTo(points, null)).toBe(400);
  });

  it('gives a note to the stops that are done and to no other, so the tune stays hidden', () => {
    const drawn = ridge({ notes, lit: new Set([0, 1]), flag: 2, fill: 116.5 });
    expect([...drawn.matchAll(/data-m="(\d+)"/g)].map((match) => match[1])).toEqual(['67', '72']);
    expect(drawn.match(/class="here"/g)).toHaveLength(1);
    expect(drawn.match(/stroke-dasharray/g)).toHaveLength(7);
    expect(ridge({ notes, lit: new Set(notes.keys()), flag: null, fill: 400 })).not.toContain('class="here"');
  });
});
