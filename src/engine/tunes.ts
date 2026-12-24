/**
 * Tunes the course is built around, as scale positions so a tune can be played in any key.
 * Each is a public-domain melody with the plain chords under it. Arrangements are not kept
 * here: this file holds one melody line and one chord number per change, nothing voiced.
 * Some tunes have a second set of chord numbers, which the same melody goes over as well.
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
  /**
   * A second set of chords the same melody goes over, laid out as `chords` is. A question can
   * ask about a word over either set, so the word alone doesn't say which chord is under it.
   */
  readonly second?: readonly { readonly beat: number; readonly chord: ChordNumber }[];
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
  /**
   * The second line of the "Ode to Joy" tune (Beethoven, Symphony No. 9, 1824), which ends
   * at home. Words Henry van Dyke, 1907. Four bars of four: home, the 5, home, and the 5 to home.
   */
  'ode-to-joy': {
    title: 'Ode to Joy',
    stops: [
      stop(2, 1, 'Hearts'), stop(2, 1, 'un'), stop(3, 1, '-fold'), stop(4, 1, 'like'), stop(4, 1, 'flowers'), stop(3, 1, 'be'), stop(2, 1, '-fore'), stop(1, 1, 'thee'),
      stop(0, 1, 'open'), stop(0, 1, '-ing'), stop(1, 1, 'to'), stop(2, 1, 'the'), stop(1, 1.5, 'sun'), stop(0, 0.5, 'a'), stop(0, 2, '-bove'),
    ],
    chords: [{ beat: 0, chord: '1' }, { beat: 4, chord: '5' }, { beat: 8, chord: '1' }, { beat: 12, chord: '5' }, { beat: 14, chord: '1' }],
    lines: [0, 8],
  },
  /**
   * The closing line of "Auld Lang Syne", a Scots air (words Robert Burns, 1788). A pickup
   * note, then four bars of four: home, the 5, a bar of 6m, 4, and 5, and home.
   */
  'auld-lang-syne': {
    title: 'Auld Lang Syne',
    stops: [
      stop(5, 1, 'Should'), stop(4, 1.5, 'auld'), stop(2, 0.5, 'ac'), stop(2, 1, '-quain'), stop(0, 1, '-tance'),
      stop(1, 1.5, 'be'), stop(0, 0.5, 'for'), stop(1, 1, '-got'), stop(2, 1, 'and'),
      stop(0, 1.5, 'days'), stop(-2, 0.5, 'of'), stop(-2, 1, 'auld'), stop(-3, 1, 'lang'), stop(0, 3, 'syne'),
    ],
    chords: [{ beat: 1, chord: '1' }, { beat: 5, chord: '5' }, { beat: 9, chord: '6m' }, { beat: 11, chord: '4' }, { beat: 12, chord: '5' }, { beat: 13, chord: '1' }],
    lines: [0, 8],
    // The 6m comes two beats in, home comes back before "days", and "days" is over the 4.
    second: [{ beat: 1, chord: '1' }, { beat: 3, chord: '6m' }, { beat: 5, chord: '5' }, { beat: 8, chord: '1' }, { beat: 9, chord: '4' }, { beat: 12, chord: '5' }, { beat: 13, chord: '1' }],
  },
  /**
   * The first half of the chorus of "The Bonnie Banks o' Loch Lomond", a Scots song first
   * printed in 1841. A pickup note, then four bars of four, a chord every two beats:
   * home, 6m, 4, 5, and again with home in place of the 5.
   */
  'loch-lomond': {
    title: 'Loch Lomond',
    stops: [
      stop(-3, 1, 'Oh'), stop(0, 1, "ye'll"), stop(0, 0.75, 'take'), stop(1, 0.25, 'the'), stop(2, 1, 'high'), stop(2, 0.5, 'road'), stop(1, 0.5, 'and'),
      stop(0, 1, "I'll"), stop(0, 0.75, 'take'), stop(-2, 0.25, 'the'), stop(-3, 1, 'low'), stop(-3, 0.5, 'road'), stop(-3, 0.5, 'and'),
      stop(0, 1, "I'll"), stop(0, 0.5, 'be'), stop(0, 0.5, 'in'), stop(0, 1, 'Scot'), stop(2, 0.5, '-land'), stop(4, 0.5, 'a'),
      stop(5, 2, '-fore'), stop(4, 2, 'ye'),
    ],
    chords: [
      { beat: 1, chord: '1' }, { beat: 3, chord: '6m' }, { beat: 5, chord: '4' }, { beat: 7, chord: '5' },
      { beat: 9, chord: '1' }, { beat: 11, chord: '6m' }, { beat: 13, chord: '4' }, { beat: 15, chord: '1' },
    ],
    lines: [0, 7, 13],
    // A bar of home, the 6m and home, the 4 and home, and the 4 to the 5, which leaves the line in the air.
    second: [{ beat: 1, chord: '1' }, { beat: 5, chord: '6m' }, { beat: 7, chord: '1' }, { beat: 9, chord: '4' }, { beat: 11, chord: '1' }, { beat: 13, chord: '4' }, { beat: 15, chord: '5' }],
  },
  /**
   * The first line of "Come, Thou Fount of Every Blessing" (melody "Nettleton", first printed
   * in 1813; words Robert Robinson, 1758). Two short pickup notes, then three bars of three
   * and the long note home: a bar of the 1, the 5 with the 6m on its last beat, the 4 and
   * two beats of the 5, and home.
   */
  'come-thou-fount': {
    title: 'Come, Thou Fount',
    stops: [
      stop(2, 0.5, 'Come'), stop(1, 0.5, 'thou'), stop(0, 1, 'Fount'), stop(0, 1, 'of'), stop(2, 0.5, 'ev'), stop(4, 0.5, '-ery'),
      stop(1, 1, 'bless'), stop(1, 1, '-ing'), stop(2, 0.5, 'tune'), stop(4, 0.5, 'my'),
      stop(5, 1, 'heart'), stop(4, 1, 'to'), stop(2, 0.5, 'sing'), stop(1, 0.5, 'thy'), stop(0, 2, 'grace'),
    ],
    chords: [{ beat: 1, chord: '1' }, { beat: 4, chord: '5' }, { beat: 6, chord: '6m' }, { beat: 7, chord: '4' }, { beat: 8, chord: '5' }, { beat: 10, chord: '1' }],
    lines: [0, 8],
    // The first bar goes 1, 4, 6m, home is under "tune my", and the 6m is under "heart".
    second: [
      { beat: 1, chord: '1' }, { beat: 2, chord: '4' }, { beat: 3, chord: '6m' }, { beat: 4, chord: '5' },
      { beat: 6, chord: '1' }, { beat: 7, chord: '6m' }, { beat: 8, chord: '5' }, { beat: 10, chord: '1' },
    ],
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

/** The chord sounding when a stop starts, or `null` before the first chord. With `second`, in the tune's second set of chords, where it has one. */
export function chordUnder(tune: Tune, stopIndex: number, second = false): ChordNumber | null {
  const starts = stopBeats(tune)[stopIndex];
  if (starts === undefined) return null;
  let under: ChordNumber | null = null;
  for (const change of (second ? tune.second : tune.chords) ?? []) if (change.beat <= starts) under = change.chord;
  return under;
}

/** The stops a question can ask about: those with a word of their own and a chord under them. */
export function askableStops(tune: Tune, second = false): readonly number[] {
  return tune.stops.flatMap((item, index) => (item.syllable && chordUnder(tune, index, second) ? [index] : []));
}
