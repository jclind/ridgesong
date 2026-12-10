import { describe, expect, it } from 'vitest';
import { lanternTimes } from '../../src/core/lanterns';
import { CUE_TIMES } from '../../src/sound/cues';

const nine = CUE_TIMES.lanterns;

describe("a passed checkpoint's lanterns", () => {
  it('are the same nine for a section of nine', () => {
    expect(lanternTimes(nine, 9)).toEqual(nine);
  });

  it.each([2, 8, 13])('light once a stop for %i stops, over the same time, with the three big fireworks where they were', (count) => {
    const times = lanternTimes(nine, count);
    expect(times.stops).toHaveLength(count);
    expect(times.stops[0]).toBe(nine.stops[0]);
    expect(times.stops.at(-1)).toBe(nine.stops.at(-1));
    times.stops.slice(1).forEach((time, i) => expect(time).toBeGreaterThan(times.stops[i] ?? 0));
    expect(times.bursts).toHaveLength(count + 3);
    expect(times.bursts.slice(count)).toEqual(nine.bursts.slice(9));
    times.stops.forEach((time, i) => expect(times.bursts[i]).toBeCloseTo(time + 0.34, 9));
    expect([times.land, times.shrink, times.end]).toEqual([nine.land, nine.shrink, nine.end]);
  });
});
