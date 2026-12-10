import { describe, expect, it } from 'vitest';
import { SECTION_1 } from '../../src/courses/theory';
import { STAND_IN } from '../../src/courses/theory/stand-in';
import { APART, moveAt, moveDrawing } from '../../src/home/move';
import { RIDGE, ridge, stopNotes } from '../../src/home/ridge';

const from = { notes: stopNotes(SECTION_1), lit: new Set(Array.from({ length: 9 }, (_, i) => i)), flag: null, fill: 400 };
const next = { notes: stopNotes(STAND_IN), lit: new Set<number>(), flag: null, fill: 0 };
const drawing = moveDrawing(from, next);
const shift = (k: number) => Number(/translateX\((-?[\d.]+)%\)/.exec(moveAt(k))?.[1]);

describe('the move between two sections', () => {
  it('holds each ridge exactly as it stands at rest, moved along and never bent', () => {
    expect(drawing).toContain(ridge({ ...from, edge: 'butter-from' }));
    expect(drawing).toContain(`<g class="next-ridge" transform="translate(${APART} 0)">`);
    expect(drawing).toContain(ridge({ ...next, edge: 'butter-next' }));
    expect(drawing).not.toMatch(/scale|skew|rotate|matrix/);
  });

  it('gives the two ridges an edge of their own for their butter', () => {
    const ids = [...drawing.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);
    expect(ids).toEqual(['butter-from', 'butter-next']);
  });

  it('starts on the one ridge, ends on the other, and only ever goes forward, slowest at both ends', () => {
    const wide = APART + RIDGE.width;
    expect(shift(0)).toBeCloseTo(0);
    expect(shift(1)).toBeCloseTo((-100 * APART) / wide, 3);
    const at = Array.from({ length: 101 }, (_, i) => -shift(i / 100));
    at.forEach((x, i) => expect(x).toBeGreaterThanOrEqual(at[i - 1] ?? 0));
    const steps = at.slice(1).map((x, i) => x - (at[i] ?? 0));
    expect(Math.max(...steps)).toBe(Math.max(...steps.slice(40, 60)));
    expect(steps[0]).toBeLessThan(0.01);
    expect(steps.at(-1)).toBeLessThan(0.01);
    for (let i = 0; i <= 100; i++) expect(moveAt(i / 100)).toMatch(/^translateX\(-?[\d.]+%\)$/);
  });
});
