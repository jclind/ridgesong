/**
 * The cues: every sound the app says something with that is not a lesson note. Each was
 * picked by ear from a board of candidates, and the names in the comments are the boards'.
 *
 * A cue takes `now`, the audio clock read once, so its parts cannot drift apart, and `at`,
 * seconds from then.
 */
import type { WeekDay } from '../core/controller';
import { FADE, block, glass, hz, marimba, noise, pad, part, rise, roll, thud, tone, whoosh } from './voices';
import type { Rig } from './voices';

/** When the parts of each cue fall, in seconds from the cue's start. A screen times its motion to these. */
export const CUE_TIMES = {
  /** The run climbs from `run` and the chord lands at `land`. */
  card: { run: 0.27, land: 0.9 },
  /** The whoosh starts at `whoosh` and the two notes land at `land`. */
  chip: { whoosh: 0.03, land: 0.48 },
  /** The stop's note sounds at 0. The whoosh starts at `whoosh`, and the tap and the marimba land at `flag`. */
  fill: { whoosh: 0.75, flag: 1.85 },
  /** A tap on each of three keys, the chord and the bass at `land`, and a last quiet tap at `today`. */
  streak: { taps: [0, 1 / 3, 2 / 3], land: 1, today: 2.5 },
  /** The first day sounds at `from`, and one day follows another every `step`. */
  week: { from: 0.03, step: 0.11 },
  /** The glass run starts at `run`, one note every `step`. */
  barFull: { run: 0.32, step: 0.07 },
  /** The build starts at `build` and the hit lands at `hit`. Glints follow from `glints`. */
  reveal: { build: 0.3, hit: 2.8, glints: 2.95 },
} as const;

const SCALE = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83];
const RUN_G = [55, 57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83];
/** The week's white keys as notes: Monday is C, Sunday is B. */
const DAYS = [72, 74, 76, 77, 79, 81, 83];
const F_CHORD = [41, 53, 57, 60, 65];
/** The three harmonics over a bass note, quieter as they go up. A phone's speaker carries almost nothing under 300 Hz, so these are what say "bass" there. */
const UPPER = [[2, 0.4], [3, 0.24], [4, 0.12]] as const;

/** R19, a right answer: a grace note into the top. */
export function right(rig: Rig, now: number, at = 0): void {
  const T = (x: number) => now + x;
  marimba(rig, 79, T(at), 0.6);
  marimba(rig, 84, T(at + 0.035));
}

/** W22, a wrong answer: a step down, the first note softer. Gentle, never a buzzer. */
export function wrong(rig: Rig, now: number, at = 0): void {
  const T = (x: number) => now + x;
  marimba(rig, 57, T(at), 0.5, 0.6);
  marimba(rig, 55, T(at + 0.08), 0.8);
}

/**
 * F26, the fill to the next stop. The stop inks with its own note on the piano, 2.4
 * seconds long and let go early as a lesson's notes are. Then a long whoosh, and a wood tap and a marimba note together as the
 * flag plants. The marimba is the stop's note an octave up, so the two can never clash.
 */
export function fill(rig: Rig, now: number, note: number, at = 0): void {
  const T = (x: number) => now + x;
  tone(rig, note, T(at), 2.4, 0.2, FADE);
  whoosh(rig, T(at + 0.75), 1.375, 1, 400, 4500);
  block(rig, T(at + 1.85), 0.7, 620);
  marimba(rig, note + 12, T(at + 1.85), 0.5);
}

/** C38, the card turning: a marimba run straight into a chord left to ring. */
export function card(rig: Rig, now: number, at = 0): void {
  const T = (x: number) => now + x;
  SCALE.forEach((m, k) => marimba(rig, m, T(at + 0.27 + k * 0.045), 0.25 + (0.42 * k) / SCALE.length, 0.6));
  for (const m of [60, 67, 72, 76, 84]) marimba(rig, m, T(at + 0.9), 0.5, 2.2);
}

/** K13, a tune dropping into its songbook slot: a low wood tap. */
export function slot(rig: Rig, now: number, at = 0): void {
  block(rig, now + at, 0.9, 380);
}

/** N25, the streak chip lighting: a whoosh under the keys, then two notes up. */
export function chip(rig: Rig, now: number, at = 0): void {
  const T = (x: number) => now + x;
  whoosh(rig, T(at + 0.03), 0.56, 1.2, 500, 4000, 0.05);
  [79, 84].forEach((m, k) => marimba(rig, m, T(at + 0.03 + 0.45 + k * 0.09), 0.8));
}

/** The stats page: one marimba note as each of its three tiles lands, C, G, and the C above. `at` is when each tile lands. */
export function stats(rig: Rig, now: number, at: readonly [number, number, number]): void {
  [72, 79, 84].forEach((m, k) => marimba(rig, m, now + (at[k] ?? 0), 0.9, k === 2 ? 1.8 : 1));
}

/**
 * The streak page's build. The chord's own notes swell from nothing under a wood tap on
 * each of three keys, the chord strikes with a bass C under it and both ring about a
 * second, and a quiet low tap fills today's key.
 */
export function streak(rig: Rig, now: number, at = 0): void {
  const T = (x: number) => now + x;
  const B = at;
  const D = 1;
  const L = B + D + 0;
  // The chord played backwards, stopping 30 ms short of the real one.
  for (const m of [72, 79, 84]) part(rig, hz(m), T(B), 0.06, 0.03, { attack: D - 0.03 });
  [420, 520, 640].forEach((f, i) => block(rig, T(B + (D * i) / 3), 0.8, f));
  // The chord and the bass share one clock time. Read apart they can land 3 ms apart.
  const landAt = T(L);
  for (const m of [72, 79, 84]) marimba(rig, m, landAt, 0.5, 6);
  part(rig, hz(48), landAt, 0.16 * 1, 3.4, { type: 'triangle', attack: 0.006 });
  for (const [n, a] of UPPER) part(rig, hz(48) * n, landAt, 0.16 * 1 * a, 3.4 * 0.7, { attack: 0.006 });
  block(rig, T(L + 1.5), 0.5, 380);
}

/** A week of the streak page: a marimba note for each day played, a low wood tap for a freeze, and the octave on top of a full week. */
export function week(rig: Rig, now: number, days: readonly WeekDay[], at = 0): void {
  const { from, step } = CUE_TIMES.week;
  const T = (x: number) => now + x;
  DAYS.forEach((m, i) => {
    if (days[i] === 'played') marimba(rig, m, T(at + from + i * step), 0.6, 0.7);
    else if (days[i] === 'freeze') block(rig, T(at + from + i * step), 0.4, 380);
  });
  if (DAYS.every((_, i) => days[i] === 'played')) marimba(rig, 84, T(at + from + 7 * step), 0.7, 2);
}

/** The test bar filling: a run of glass notes up, after the right-answer cue. */
export function barFull(rig: Rig, now: number, at = 0): void {
  [84, 88, 91, 96, 100].forEach((m, k) => glass(rig, m, now + (at + 0.32 + k * 0.07), 0.7 + k * 0.08, 0.8));
}

/**
 * The mastered card's reveal. The build: a whoosh, a pad swelling on an F chord, a marimba
 * run speeding up, and a tick roll, all growing into the hit. The hit: the card's chord
 * with glass an octave over it, a low boom, a bright crash dying over a second, and a warm
 * chord under it all. Then glints of high glass.
 */
export function reveal(rig: Rig, now: number, at = 0): void {
  const T = (x: number) => now + x;
  const t0 = at + 0.3;
  const HIT = at + 2.8;
  const D = HIT - t0;
  whoosh(rig, T(t0), D, 1.1, 250, 7000, 0.1, 0.97);
  rise(rig, F_CHORD, T(t0), D, 0.95, 0.1);
  runUp(rig, T, t0 + 0.44 * D, 0.56 * D, 0.9, RUN_G);
  roll(rig, T(t0 + 0.53 * D), 0.47 * D, 0.8, 17);
  hit(rig, T, HIT, 1.3);
  sparkle(rig, T, HIT + 0.15);
}

type Clock = (x: number) => number;

function runUp(rig: Rig, T: Clock, at: number, dur: number, v: number, notes: readonly number[]): void {
  notes.forEach((m, k) => {
    const p = k / notes.length;
    marimba(rig, m, T(at + dur * (1 - (1 - p) ** 1.7)), (0.22 + 0.42 * p) * v, 0.6);
  });
}

function hit(rig: Rig, T: Clock, at: number, v: number): void {
  for (const m of [48, 60, 67, 72, 76, 84]) marimba(rig, m, T(at), 0.45 * v, 2.4);
  for (const m of [84, 88, 91, 96]) glass(rig, m, T(at + 0.012), 0.45 * v, 1.5);
  thud(rig, T(at), 1.7 * v, 95);
  noise(rig, T(at), 0.5, 0.09 * v, { type: 'lowpass', f: 300, q: 0.7, attack: 0.003 });
  noise(rig, T(at), 1.2, 0.07 * v, { type: 'highpass', f: 5200, q: 0.5, attack: 0.002 });
  noise(rig, T(at), 0.3, 0.07 * v, { type: 'bandpass', f: 1900, q: 0.6, attack: 0.002 });
  pad(rig, [48, 55, 60, 64, 67, 72], T(at), 1.3, 0.8 * v);
}

function sparkle(rig: Rig, T: Clock, at: number, dur = 1.5, v = 1): void {
  [96, 91, 100, 93, 88, 98, 91, 96, 103, 100].forEach((m, k) => glass(rig, m, T(at + (dur * k) / 10 + (k % 3) * 0.02), (0.3 - k * 0.018) * v, 0.6));
}
