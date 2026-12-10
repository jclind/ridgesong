import { describe, expect, it } from 'vitest';
import { climbHeading, climbTimes, twoLines } from '../../src/checkpoint/climb';
import { along, seeded } from '../../src/checkpoint/draw';
import { smooth } from '../../src/home/ridge';
import type { Point } from '../../src/home/ridge';
import { range } from '../support/log';

describe("the climb's heading", () => {
  it('counts what is left from three to go, and the steps climbed below that', () => {
    expect(range(0, 7).map((got) => climbHeading(got, 8))).toEqual(["Let's go again", 'You climbed 1 step', 'You climbed 2 steps', 'You climbed 3 steps', 'You climbed 4 steps', '3 more to the top', '2 more to the top', '1 more to the top']);
  });
});

describe('when things happen on the climb', () => {
  it('a step and a note for each right answer, quick at first and slower toward the top', () => {
    for (const got of range(0, 7)) {
      const { steps, notes, result, sign, go, end } = climbTimes(got);
      expect([steps.length, notes.length]).toEqual([got, got]);
      notes.forEach((time, i) => expect((steps[i] ?? 0) - time).toBeCloseTo(0.03, 6));
      const gaps = steps.slice(1).map((time, i) => time - (steps[i] ?? 0));
      gaps.forEach((gap, i) => expect(gap).toBeGreaterThan(gaps[i - 1] ?? 0));
      expect(sign).toBeGreaterThan(result);
      expect(go).toBeGreaterThan(sign);
      expect(end).toBeGreaterThan(go);
    }
  });

  it('starts no part of the walk before the bar has landed, at any score', () => {
    for (const got of range(0, 7)) {
      const { hold, land, at, steps, notes } = climbTimes(got);
      expect(hold).toBeGreaterThan(0);
      expect(land - hold).toBeGreaterThanOrEqual(0.8);
      expect(at[0]).toBeGreaterThanOrEqual(land + (got ? 0.3 : 0));
      for (const time of [...steps, ...notes]) expect(time).toBeGreaterThan(land + 0.3);
    }
  });

  it("rests after the last step for longer than any step takes, so the result isn't seen coming", () => {
    for (const got of range(1, 7)) {
      const { at, steps, result } = climbTimes(got);
      const slowest = Math.max(...climbTimes(7).steps.map((time, i) => time - (climbTimes(7).at[i] ?? 0)));
      expect(result - (steps.at(-1) ?? 0)).toBeGreaterThan(slowest);
      expect(at).toHaveLength(got + 1);
    }
  });

  it('is over sooner the less there is to walk: about two seconds with nothing right, and four and a half at the most', () => {
    const ends = range(0, 7).map((got) => climbTimes(got).end);
    ends.forEach((time, i) => expect(time).toBeGreaterThan(ends[i - 1] ?? 0));
    expect(ends[0]).toBeLessThan(2.5);
    expect(ends.at(-1)).toBeGreaterThan(4);
    expect(ends.at(-1)).toBeLessThan(4.5);
  });
});

describe('a sign on two lines', () => {
  it('splits at the space nearest the middle, and leaves one word alone', () => {
    expect(twoLines('Minor chords: 2 and 6')).toEqual(['Minor chords:', '2 and 6']);
    expect(twoLines('The 3 minor and all six')).toEqual(['The 3 minor', 'and all six']);
    expect(twoLines('Checkpoint')).toEqual(['Checkpoint']);
  });
});

describe('a point along a ridge', () => {
  const stops: Point[] = [[10, 90], [40, 40], [80, 70], [120, 20]];
  const ends: [Point, Point] = [[0, 100], [140, 60]];

  it('is on each stop, and between them on the line that is drawn', () => {
    stops.forEach((stop, i) => along(stops, ends, i).forEach((value, axis) => expect(value).toBeCloseTo(stop[axis] ?? 0, 6)));
    // The same cubic the drawing has between stops 1 and 2, read off its own path.
    const curve = smooth([ends[0], ...stops, ends[1]]).split('C')[3]?.match(/-?[\d.]+/g)?.map(Number) ?? [];
    const [ax, ay, bx, by, cx, cy] = curve as [number, number, number, number, number, number];
    const [x0, y0] = stops[1] as Point;
    const k = 0.3;
    const mix = (p0: number, p1: number, p2: number, p3: number) => (1 - k) ** 3 * p0 + 3 * (1 - k) ** 2 * k * p1 + 3 * (1 - k) * k * k * p2 + k ** 3 * p3;
    const [x, y] = along(stops, ends, 1.3);
    expect(x).toBeCloseTo(mix(x0, ax, bx, cx), 1);
    expect(y).toBeCloseTo(mix(y0, ay, by, cy), 1);
  });

  it('never runs off either end', () => {
    expect(along(stops, ends, 2.999)[0]).toBeLessThan(120);
    expect(along(stops, ends, 0)).toEqual([10, 90]);
  });
});

describe('the made-up numbers the sparks are thrown by', () => {
  it('come out the same for the same seed, between 0 and 1', () => {
    const [a, b, c] = [seeded(7), seeded(7), seeded(8)];
    const run = range(1, 50).map(() => a());
    expect(range(1, 50).map(() => b())).toEqual(run);
    expect(range(1, 50).map(() => c())).not.toEqual(run);
    for (const n of run) expect(n > 0 && n < 1).toBe(true);
  });
});
