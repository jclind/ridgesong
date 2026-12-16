import { describe, expect, it } from 'vitest';
import { SECTION_1 } from '../../src/courses/theory';
import { PLANNED } from '../../src/courses/theory/planned';
import { STAND_IN } from '../../src/courses/theory/stand-in';
import { APART, MOVE, moveAt, moveDrawing } from '../../src/home/move';
import { LEFT, RIDGE, RIGHT, curves, fillTo, stopNotes, stopPoints, stops, strands } from '../../src/home/ridge';
import type { RidgeState } from '../../src/home/ridge';

const [a, b] = [stopPoints(stopNotes(SECTION_1)), stopPoints(stopNotes(STAND_IN))];
const from: RidgeState = { notes: stopNotes(SECTION_1), lit: new Set(a.keys()), flag: null, fill: fillTo(a, a.length - 1) };
const next: RidgeState = { notes: stopNotes(STAND_IN), lit: new Set(), flag: null, fill: fillTo(b, 0) };
const drawing = moveDrawing(from, next);
const numbers = (text: string) => (text.match(/-?[\d.]+/g) ?? []).map(Number);
const line = /class="land" d="([^"]+)"/.exec(drawing)?.[1] ?? '';
/** Where the land's line is at each x it has been walked to. */
const walked = (() => {
  const points: [number, number][] = [];
  let [x, y] = [0, 0];
  for (const [, letter, rest] of line.matchAll(/([MCQH])([^MCQH]*)/g)) {
    const n = numbers(rest ?? '');
    const p: number[] = letter === 'H' ? [n[0] ?? 0, y] : n;
    if (letter !== 'M') {
      const all = [x, y, ...p];
      const order = all.length / 2 - 1;
      for (let i = 1; i <= 60; i++) {
        const t = i / 60;
        const row = all.slice();
        for (let d = order; d > 0; d--) for (let j = 0; j < d * 2; j++) row[j] = (row[j] ?? 0) * (1 - t) + (row[j + 2] ?? 0) * t;
        points.push([row[0] ?? 0, row[1] ?? 0]);
      }
    }
    [x, y] = [p.at(-2) ?? 0, p.at(-1) ?? 0];
  }
  return points;
})();
const at = (ms: number) => {
  const { transform, butter } = moveAt(ms, from, next);
  const wide = APART + RIDGE.width;
  return { slid: (-Number(/^translateX\((-?[\d.]+)%\)$/.exec(transform)?.[1]) * wide) / 100, butter };
};
const times = Array.from({ length: MOVE.pour / 20 + 1 }, (_, i) => i * 20);

describe('the move between two sections', () => {
  it('never doubles back on the low ground, whichever two sections it joins', () => {
    const shapes = [stopNotes(SECTION_1), ...PLANNED.map(({ shape }) => shape)];
    for (const [i, notes] of shapes.slice(0, -1).entries()) {
      const state = (of: readonly number[]): RidgeState => ({ notes: of, lit: new Set(), flag: null, fill: 0 });
      const both = /class="land" d="([^"]+)"/.exec(moveDrawing(state(notes), state(shapes[i + 1] ?? [])))?.[1] ?? '';
      const xs = [...both.matchAll(/([MCQH])([^MCQH]*)/g)].flatMap(([, letter, rest]) => numbers(rest ?? '').filter((_, n) => letter === 'H' || n % 2 === 0));
      expect(xs.every((x, n) => n === 0 || x >= (xs[n - 1] ?? 0)), `section ${i + 1} to ${i + 2}`).toBe(true);
    }
  });

  it('holds each ridge exactly as it stands at rest, moved along and never bent', () => {
    expect(drawing).toContain(`<g class="from-ridge">${strands(a, from.lit)}${stops(a, from)}</g>`);
    expect(drawing).toContain(`<g class="next-ridge" transform="translate(${APART} 0)">${strands(b, next.lit)}${stops(b, next)}</g>`);
    expect(drawing).not.toMatch(/scale|skew|rotate|matrix/);
    const drawn = [...line.matchAll(/C([^A-Z]+)/g)].map(([, piece]) => numbers(piece ?? ''));
    // The line between a ridge's stops is the one it has at rest, curve for curve.
    for (const [points, along] of [[a, 0], [b, APART]] as const) {
      const pieces = curves([LEFT, ...points, RIGHT]).slice(1, -1);
      for (const [, ...to] of pieces) {
        const rest = to.flatMap(([x, y]) => [x + along, y]);
        expect(drawn.some((piece) => piece.every((n, i) => Math.abs(n - (rest[i] ?? 0)) < 0.11)), `the curve to ${rest.slice(4).join(' ')}`).toBe(true);
      }
    }
  });

  it('is one landscape: the line never breaks, and never comes down to the ground or goes under it', () => {
    expect(line.match(/M/g)).toHaveLength(1);
    expect(drawing.match(/class="sweep"/g)).toHaveLength(1);
    expect(drawing.match(/class="land"/g)).toHaveLength(1);
    walked.forEach(([x, y], i) => {
      expect(x).toBeGreaterThanOrEqual((walked[i - 1]?.[0] ?? -Infinity) - 0.11);
      expect(y).toBeLessThanOrEqual(RIDGE.base - 10);
      expect(Math.abs(y - (walked[i - 1]?.[1] ?? y))).toBeLessThan(12);
    });
    const [gap] = [walked.filter(([x]) => x > 440 && x < 490)];
    expect(gap.length).toBeGreaterThan(5);
    for (const [, y] of gap) expect(y).toBeGreaterThan(RIDGE.base - 20);
  });

  it('starts on the one ridge, ends on the other, and only ever goes forward, slowest at both ends', () => {
    expect(at(0).slid).toBeCloseTo(0);
    expect(at(MOVE.pour).slid).toBeCloseTo(APART, 1);
    const slid = times.map((ms) => at(ms).slid);
    const steps = slid.slice(1).map((x, i) => x - (slid[i] ?? 0));
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    expect(steps.find((step) => step > 0)).toBeLessThan(0.1);
    expect(steps.filter((step) => step > 0).at(-1)).toBeLessThan(0.1);
  });

  it('runs its butter from the last stop of the one to the first of the other in one go, in sight, with no stall and nothing past the end', () => {
    expect(at(0).butter).toBe(a.at(-1)?.[0]);
    expect(at(MOVE.pour).butter).toBe(APART + (b[0]?.[0] ?? 0));
    expect(at(MOVE.pour + 5000)).toEqual(at(MOVE.pour));
    times.forEach((ms, i) => {
      const { slid, butter } = at(ms);
      const before = at(times[i - 1] ?? 0).butter;
      // Always forward, and after the first moments never at a standstill.
      expect(butter).toBeGreaterThanOrEqual(before);
      if (ms > 300 && ms < MOVE.pour - 200) expect(butter - before).toBeGreaterThan(0.3);
      expect(butter).toBeLessThanOrEqual(at(MOVE.pour).butter);
      // Its front edge is on the screen.
      expect(butter - slid).toBeGreaterThan(20);
      expect(butter - slid).toBeLessThan(RIDGE.width - 20);
    });
    // The land comes to rest first, and the butter settles on it.
    expect(MOVE.pour).toBeGreaterThan(MOVE.lead + MOVE.slide);
  });
});
