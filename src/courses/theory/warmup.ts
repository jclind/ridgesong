/**
 * The first visit. Four questions about the numbers of a key, then a tune whose first three
 * notes are the 3, the 2, and the 1. The words here are working text.
 */
import type { WarmupSpec } from '../../engine/course';

const KEY = 'C';

export const WARMUP: WarmupSpec = {
  questions: [
    { spec: { kind: 'findHome', key: KEY }, text: 'Find home: the 1', hint: 'In the key of C, home is C. It sits just left of the two black keys.' },
    { spec: { kind: 'findNote', key: KEY, degree: 2 }, hint: 'Count up the white keys from home. C is 1.' },
    { spec: { kind: 'nameNote', key: KEY, degree: 3 }, choices: ['1', '2', '3', '4'], hint: 'Count up from C to the key with the dot.' },
    { spec: { kind: 'findNote', key: KEY, degree: 5 }, hint: 'Keep counting up from C.' },
  ],
  // "Hot Cross Buns", a traditional English street cry. Public domain.
  tune: {
    id: 'hot-cross-buns',
    title: 'Hot Cross Buns',
    words: 'Hot cross buns, hot cross buns',
    notes: [
      [64, 1], [62, 1], [60, 2], [64, 1], [62, 1], [60, 2],
      [60, 0.5], [60, 0.5], [60, 0.5], [60, 0.5], [62, 0.5], [62, 0.5], [62, 0.5], [62, 0.5],
      [64, 1], [62, 1], [60, 2],
    ],
    beat: 0.4,
    names: ['Twinkle, Twinkle', 'Hot Cross Buns', 'Ode to Joy'],
  },
};
