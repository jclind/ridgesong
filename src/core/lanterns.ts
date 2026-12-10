/**
 * When a passed checkpoint's lanterns light, for a ridge of any number of stops. The sound
 * and the picture both ask this, so they can't disagree.
 */
import type { CueTimes } from './controller';

type Times = CueTimes['lanterns'];

/** `count` moments over the same stretch of time as `values`, spaced the same way. */
function spread(values: readonly number[], count: number): readonly number[] {
  if (count === values.length) return values;
  return Array.from({ length: count }, (_, i) => {
    const at = count > 1 ? (i * (values.length - 1)) / (count - 1) : 0;
    const low = Math.floor(at);
    const from = values[low] ?? 0;
    return from + ((values[low + 1] ?? from) - from) * (at - low);
  });
}

/** The times for `count` stops. Only the stops and their own fireworks move: the show is as long as ever. */
export function lanternTimes(times: Times, count: number): Times {
  const own = times.stops.length;
  return { ...times, stops: spread(times.stops, count), bursts: [...spread(times.bursts.slice(0, own), count), ...times.bursts.slice(own)] };
}
