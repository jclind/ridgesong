/**
 * Tunes the course is built around, as scale positions so a tune can be played in any key.
 * Each is a public-domain melody with the plain chords under it. Arrangements are not kept
 * here: this file holds one melody line and one chord number per change, nothing voiced.
 */
import type { ChordNumber } from './chords';

export interface TuneStop {
  /** Scale position from the home note: 0 is home, 2 is the third above, -3 is the fifth below. */
  readonly position: number;
  /** How long the note lasts, in beats. */
  readonly beats: number;
  /**
   * The word or part of a word sung here. A part that carries on a word starts with a hyphen, as
   * `-ny` after `pen`. Empty when the note carries on the one before.
   */
  readonly syllable: string;
}

export interface Tune {
  readonly title: string;
  readonly stops: readonly TuneStop[];
  /** Where each chord starts, in beats from the first note, in order. */
  readonly chords: readonly { readonly beat: number; readonly chord: ChordNumber }[];
  /** The stops that start a line of its words, the first among them. Left out, the words are one line. */
  readonly lines?: readonly number[];
}

const stop = (position: number, beats: number, syllable: string): TuneStop => ({ position, beats, syllable });

export const TUNES = {
  /**
   * The first phrase of "Amazing Grace" (melody "New Britain", 1829; words John Newton, 1779).
   * A pickup note, then four bars of three: home chord, home chord, the 4, home again.
   */
  'amazing-grace': {
    title: 'Amazing Grace',
    stops: [
      stop(-3, 1, 'A'), stop(0, 2, '-ma'), stop(2, 0.5, '-zing'), stop(0, 0.5, ''), stop(2, 2, 'grace'),
      stop(1, 1, 'how'), stop(0, 2, 'sweet'), stop(-2, 1, 'the'), stop(-3, 2, 'sound'),
    ],
    chords: [{ beat: 1, chord: '1' }, { beat: 7, chord: '4' }, { beat: 10, chord: '1' }],
  },
  /**
   * "Hot Cross Buns", a traditional English street cry. Four bars of four, the 5 under each
   * "cross" and under "two a penny", and home under the rest.
   */
  'hot-cross-buns': {
    title: 'Hot Cross Buns',
    stops: [
      stop(2, 1, 'Hot'), stop(1, 1, 'cross'), stop(0, 2, 'buns'), stop(2, 1, 'Hot'), stop(1, 1, 'cross'), stop(0, 2, 'buns'),
      stop(0, 0.5, 'One'), stop(0, 0.5, 'a'), stop(0, 0.5, 'pen'), stop(0, 0.5, '-ny'), stop(1, 0.5, 'Two'), stop(1, 0.5, 'a'), stop(1, 0.5, 'pen'), stop(1, 0.5, '-ny'),
      stop(2, 1, 'Hot'), stop(1, 1, 'cross'), stop(0, 2, 'buns'),
    ],
    chords: [
      { beat: 0, chord: '1' }, { beat: 1, chord: '5' }, { beat: 2, chord: '1' }, { beat: 5, chord: '5' }, { beat: 6, chord: '1' },
      { beat: 10, chord: '5' }, { beat: 12, chord: '1' }, { beat: 13, chord: '5' }, { beat: 14, chord: '1' },
    ],
    lines: [0, 6, 14],
  },
} as const satisfies Record<string, Tune>;

export type TuneId = keyof typeof TUNES;

export function isTuneId(value: string): value is TuneId {
  return Object.hasOwn(TUNES, value);
}

/** A stop's word as it is said alone: `ny` for `-ny`. */
export function spoken(syllable: string): string {
  return syllable.replace(/^-/, '');
}

/** The beat each stop starts on, counted from the first note. */
export function stopBeats(tune: Tune): readonly number[] {
  let beat = 0;
  return tune.stops.map((item) => {
    const starts = beat;
    beat += item.beats;
    return starts;
  });
}

/** The chord sounding when a stop starts, or `null` before the first chord. */
export function chordUnder(tune: Tune, stopIndex: number): ChordNumber | null {
  const starts = stopBeats(tune)[stopIndex];
  if (starts === undefined) return null;
  let under: ChordNumber | null = null;
  for (const change of tune.chords) if (change.beat <= starts) under = change.chord;
  return under;
}

/** The stops a question can ask about: those with a word of their own and a chord under them. */
export function askableStops(tune: Tune): readonly number[] {
  return tune.stops.flatMap((item, index) => (item.syllable && chordUnder(tune, index) ? [index] : []));
}
