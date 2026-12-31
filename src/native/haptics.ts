/**
 * The app's haptic patterns, by the names the screens ask for. A screen says what happened
 * and this file owns what it feels like, so a pattern is tuned in one place. The patterns
 * came over from the designs and the iOS spike, where they were tried on a phone.
 *
 * A pattern is a list of parts, and a part is one player on the phone:
 * `{ delay, events: [{ t, i, s, d }], curve, sharp }`. `t` is seconds from the part's
 * start, `i` strength from 0 to 1, `s` sharpness from 0 dull to 1 crisp, and `d` seconds
 * held; without `d` the event is one tap. `curve` multiplies the strength of the whole part
 * over time (0 to 1) and `sharp` is added to its sharpness (-1 to 1), in straight lines
 * between points. Times are the numbers the sound uses for the same moment.
 *
 * A name with no pattern here does nothing. `five`, `headStart`, `lanterns`, `climb`,
 * `reveal`, and `claim` have none yet.
 */
import type { HapticTiming } from '../core/controller';

export interface HapticEvent {
  readonly t: number;
  readonly i: number;
  readonly s: number;
  readonly d?: number;
}

export interface HapticPart {
  readonly delay?: number;
  readonly events: readonly HapticEvent[];
  readonly curve?: readonly (readonly [number, number])[];
  readonly sharp?: readonly (readonly [number, number])[];
}

type Pattern = readonly HapticPart[] | ((timing: HapticTiming) => readonly HapticPart[]);

const tap = (t: number, i: number, s: number): HapticEvent => ({ t, i, s });
const hold = (t: number, d: number, i: number, s: number): HapticEvent => ({ t, d, i, s });
const one = (i: number, s: number): readonly HapticPart[] => [{ events: [tap(0, i, s)] }];
/** n + 1 points from a to b over d seconds, starting at t0, shaped by `ease`. */
const ramp = (t0: number, d: number, a: number, b: number, ease: (k: number) => number = (k) => k, n = 8): [number, number][] =>
  Array.from({ length: n + 1 }, (_, k) => [t0 + (d * k) / n, a + (b - a) * ease(k / n)]);
const inout = (k: number): number => k * k * (3 - 2 * k);
const out2 = (k: number): number => 1 - (1 - k) ** 2;
/** The same "random" numbers on every run, so a crackle feels the same each time. */
const dice = (start: number) => {
  let seed = start;
  return (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
};
/** A full-strength hit with a body: a dull tap and a crisp tap together, over a held buzz. */
const slam = (t: number, body = 0.16, i = 1, s = 0.35): HapticEvent[] => [tap(t, i, 0.15), tap(t, i, 0.95), hold(t, body, i, s)];
/** n crisp ticks from t0 over d seconds, thick at the start and thinning, fading from a to b. */
const crackle = (t0: number, d: number, n: number, a: number, b: number, seed: number): HapticEvent[] => {
  const r = dice(seed);
  return Array.from({ length: n }, (_, k) => {
    const u = (k + r() * 0.8) / n;
    return tap(t0 + d * u ** 1.5, Math.min(1, Math.max(0.12, (a + (b - a) * u) * (0.8 + 0.4 * r()))), 0.7 + 0.3 * r());
  });
};
/** The last quiet moment before the streak page's landing. */
const HUSH = 0.07;

const num = (timing: HapticTiming, key: string): number => {
  const value = timing[key];
  return typeof value === 'number' ? value : 0;
};
const list = (timing: HapticTiming, key: string): readonly number[] => {
  const value = timing[key];
  return Array.isArray(value) ? value : [];
};

export const PATTERNS: Readonly<Record<string, Pattern>> = {
  // A piano key going down. Light and crisp, like a key's edge.
  key: one(0.5, 0.7),
  // The startup screen's ground line landing on the page's own: one soft nudge, dull like something set down.
  opening: (timing) => [{ events: [tap(num(timing, 'at'), 0.7, 0.2), hold(num(timing, 'at'), 0.06, 0.4, 0.1)] }],
  // Any plain button: Continue, Got it, Start, close.
  tap: one(0.4, 0.4),
  // Choosing one of several: an answer tile, a chord to hear.
  select: one(0.35, 0.8),
  // Check on a right answer: a grace note into its top note, a tap on each.
  checkRight: [{ events: [tap(0.03, 0.45, 0.6), tap(0.07, 0.9, 0.7)] }],
  // Check on a wrong answer: two dull knocks, 80 ms apart.
  checkWrong: [{ events: [tap(0.03, 0.6, 0.2), tap(0.11, 0.75, 0.15)] }],
  // The guide's first two ripples on a wrong chord's keys, 0.8 s apart.
  guide: [{ events: [tap(0, 0.3, 0.5), tap(0.8, 0.3, 0.5)] }],
  // A tap on the gray Continue, answered by one ripple.
  nudge: one(0.3, 0.5),
  // The chord just built, as it plays back whole.
  chord: one(0.45, 0.3),
  // The last marked key of a fix: the chord plays back and Continue wakes.
  fixed: one(0.65, 0.5),
  // The note on the leave sheet coming down from its hop: one soft, dull nudge.
  noteLands: [{ events: [tap(0, 0.55, 0.15), hold(0, 0.05, 0.35, 0.05)] }],
  // The stats page's notes, each a little firmer.
  statCards: (timing) => [{ events: list(timing, 'at').map((t, k) => tap(t, 0.4 + 0.15 * k, 0.55)) }],
  // Home after a lesson: the stop inks, the butter runs from `from` to `to`, and the flag lands at `to`.
  homeRun: (timing) => {
    const from = num(timing, 'from');
    const to = num(timing, 'to');
    return [
      { events: [tap(0, 0.8, 0.4), tap(to, 1, 0.75)] },
      { delay: from, events: [hold(0, to - from - 0.02, 0.6, 0.3)], curve: ramp(0, to - from - 0.02, 0.15, 1, inout) },
    ];
  },
  // The streak chip lighting on home: its two notes.
  chipLit: (timing) => {
    const at = num(timing, 'at');
    return [{ events: [tap(at, 0.5, 0.6), tap(at + 0.09, 0.6, 0.6)] }];
  },
  // The streak page, the spike's Rising rumble: a rumble that climbs and sharpens, the three
  // keys punching through, a breath, the slam, sparks, the bass ringing off, the week as a
  // strum, and today stamped in. B is when the build starts and D how long it lasts, L the
  // landing, `week` the week's keys, and `today` today's key.
  streak: (timing) => {
    const [B, D, L, week, today] = ['B', 'D', 'L', 'week', 'today'].map((key) => num(timing, key)) as [number, number, number, number, number];
    const len = D - HUSH;
    const tail = Math.min(1.6, today - L + 0.2);
    return [
      { delay: B, events: [hold(0, len, 1, 0.2)], curve: ramp(0, len, 0.1, 1, (k) => k ** 2.2, 12), sharp: ramp(0, len, -0.2, 0.55, (k) => k * k, 8) },
      {
        events: [
          tap(B, 0.7, 0.5),
          hold(B, 0.05, 0.7, 0.3),
          tap(B + D / 3, 0.85, 0.55),
          hold(B + D / 3, 0.05, 0.85, 0.3),
          tap(B + (2 * D) / 3, 1, 0.6),
          hold(B + (2 * D) / 3, 0.06, 1, 0.3),
          ...slam(L, 0.18),
          ...crackle(L + 0.16, 0.6, 8, 0.6, 0.2, 7),
          tap(L + 0.52, 0.75, 0.35),
        ],
      },
      { delay: L + 0.18, events: [hold(0, tail, 0.8, 0.05)], curve: ramp(0, tail, 1, 0, out2, 10) },
      {
        events: [...Array.from({ length: 7 }, (_, k) => tap(week + 0.028 * k, 0.3 + 0.05 * k, 0.65)), tap(today, 1, 0.25), hold(today, 0.09, 0.95, 0.25), tap(today + 0.15, 0.45, 0.5)],
      },
    ];
  },
  success: [{ events: [tap(0, 0.5, 0.6), tap(0.1, 0.8, 0.7)] }],
  warning: [{ events: [tap(0, 0.6, 0.3), tap(0.15, 0.6, 0.3)] }],
  error: [{ events: [tap(0, 0.7, 0.2), tap(0.08, 0.7, 0.2), tap(0.16, 0.7, 0.2)] }],
};

/** The parts a name plays, or none when there is no pattern by that name. Events with a bad time are dropped. */
export function partsFor(name: string, timing: HapticTiming = {}): readonly HapticPart[] {
  const pattern = PATTERNS[name];
  if (!pattern) return [];
  const parts = typeof pattern === 'function' ? pattern(timing) : pattern;
  return parts.map((part) => ({ ...part, events: part.events.filter((event) => Number.isFinite(event.t) && event.t >= 0 && (event.d === undefined || event.d > 0)) })).filter((part) => part.events.length > 0);
}
