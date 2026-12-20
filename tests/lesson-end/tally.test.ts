import { describe, expect, it } from 'vitest';
import { cueTimes, tallyTimes } from '../../src/lesson-end/tally';

describe("the stats page's times", () => {
  it('each row rises a moment after the hit before it, so each note of the cue belongs to one hit', () => {
    const { rises, hits, go } = tallyTimes(3);
    expect(rises[0]).toBeCloseTo(0.15, 6);
    expect(rises[1]).toBeCloseTo((hits[0] ?? 0) + 0.24, 6);
    expect(rises[2]).toBeCloseTo((hits[1] ?? 0) + 0.24, 6);
    // The last row takes its time.
    expect((hits[2] ?? 0) - (rises[2] ?? 0)).toBeCloseTo(0.18 + 0.44, 6);
    expect((hits[1] ?? 0) - (rises[1] ?? 0)).toBeCloseTo(0.18 + 0.36, 6);
    expect(go).toBeCloseTo((hits[2] ?? 0) + 0.9, 6);
  });

  it('the cue rings C, G, and the high C on three hits, leaves out the G on two, and rings only the high C on one', () => {
    expect(cueTimes([1, 2, 3])).toEqual([1, 2, 3]);
    expect(cueTimes([1, 2])).toEqual([1, Number.NaN, 2]);
    expect(cueTimes([1])).toEqual([Number.NaN, Number.NaN, 1]);
  });
});
