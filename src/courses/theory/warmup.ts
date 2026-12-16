/**
 * The first visit. Four questions about the numbers of a key, then a tune whose first three
 * notes are the 3, the 2, and the 1.
 */
import type { WarmupSpec } from '../../engine/course';

const KEY = 'C';

export const WARMUP: WarmupSpec = {
  questions: [
    { spec: { kind: 'findHome', key: KEY }, text: 'Tap home, the 1', hint: 'Home is C, the white key left of the two black keys.' },
    { spec: { kind: 'findNote', key: KEY, degree: 2 }, hint: 'Count up the white keys from home. C is 1.' },
    { spec: { kind: 'nameNote', key: KEY, degree: 3 }, choices: ['1', '2', '3', '4'] },
    { spec: { kind: 'findNote', key: KEY, degree: 5 }, hint: 'Keep counting up from C.' },
  ],
  // "Hot Cross Buns", a traditional English street cry. Public domain.
  tune: {
    id: 'hot-cross-buns',
    title: 'Hot Cross Buns',
    key: KEY,
    words: 'Hot cross buns, hot cross buns',
    notes: [
      [64, 1], [62, 1], [60, 2], [64, 1], [62, 1], [60, 2],
      [60, 0.5], [60, 0.5], [60, 0.5], [60, 0.5], [62, 0.5], [62, 0.5], [62, 0.5], [62, 0.5],
      [64, 1], [62, 1], [60, 2],
    ],
    beat: 0.4,
    // The 1 and the 5, each from its root. The 1 is struck again where a bar starts on it.
    chords: [
      { beat: 0, notes: [48, 52, 55] }, { beat: 1, notes: [55, 59, 62] }, { beat: 2, notes: [48, 52, 55] },
      { beat: 4, notes: [48, 52, 55] }, { beat: 5, notes: [55, 59, 62] }, { beat: 6, notes: [48, 52, 55] },
      { beat: 8, notes: [48, 52, 55] }, { beat: 10, notes: [55, 59, 62] },
      { beat: 12, notes: [48, 52, 55] }, { beat: 13, notes: [55, 59, 62] }, { beat: 14, notes: [48, 52, 55] },
    ],
    names: ['Twinkle, Twinkle', 'Hot Cross Buns', 'London Bridge'],
  },
};
