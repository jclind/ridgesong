/** Times are milliseconds from the first beat as the learner heard it. Timing never changes a right pitch. */
import { nth } from './nth';

export interface Tap {
  readonly midi: number;
  readonly at: number;
}

export interface TakenNote {
  readonly tap: Tap | null;
  readonly right: boolean;
  /** Negative is early. A missing tap has no time. */
  readonly late: number | null;
  readonly adjusted: number | null;
}

export interface Take {
  readonly notes: readonly TakenNote[];
  readonly extras: readonly Tap[];
  /** The median delay, zero when nothing matched. */
  readonly steady: number;
}

interface Match {
  readonly worth: number;
  /** The note and the key this pair is of. The end of the line has neither. */
  readonly pair: readonly [note: number, tap: number] | null;
  readonly next: Match | null;
}

/** In beats. A key further from its note than this was played for something else, however well the order fits. Late is the wider side: a learner who stops to find a key may carry on right, and nobody comes in a bar early. */
const EARLIEST = 2;
const LATEST = 4;

function near(note: Tap, tap: Tap, beat: number): boolean {
  const late = tap.at - note.at;
  return late >= -EARLIEST * beat && late <= LATEST * beat;
}

/**
 * How well a key stands for a note, from 0 to 1. The right key counts most at the note's own
 * moment and still counts well away from it, so a learner behind the beat is behind and not
 * wrong. A wrong key stands for the note whose moment it was played at. Two wrong keys on
 * their beats are worth more than one that is right for a note a beat away.
 */
function worth(note: Tap, tap: Tap, beat: number, steady: number): number {
  const off = Math.abs(tap.at - note.at - steady) / beat;
  if (note.midi === tap.midi) return near(note, tap, beat) ? Math.max(0.5, 1 - 0.35 * off) : 0;
  return off <= 0.5 ? 0.4 - 0.1 * off : 0;
}

/** The key each note was given, by index, and `null` for none. Each cell holds the best that can be done from there to the end. */
function align(want: readonly Tap[], taps: readonly Tap[], beat: number, steady: number): (number | null)[] {
  let below = Array<Match>(taps.length + 1).fill({ worth: 0, pair: null, next: null });
  for (let i = want.length - 1; i >= 0; i--) {
    const row = [...below];
    for (let j = taps.length - 1; j >= 0; j--) {
      const skipped = nth(below, j).worth >= nth(row, j + 1).worth ? nth(below, j) : nth(row, j + 1);
      const own = worth(nth(want, i), nth(taps, j), beat, steady);
      const next = nth(below, j + 1);
      row[j] = own && own + next.worth > skipped.worth ? { worth: own + next.worth, pair: [i, j], next } : skipped;
    }
    below = row;
  }
  const given = Array<number | null>(want.length).fill(null);
  for (let match: Match | null = nth(below, 0); match?.pair; match = match.next) given[match.pair[0]] = match.pair[1];
  return given;
}

function median(values: readonly number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return (nth(sorted, Math.floor((sorted.length - 1) / 2)) + nth(sorted, Math.floor(sorted.length / 2))) / 2;
}

/** `beat` is how long one lasts, in ms. */
export function markTake(want: readonly Tap[], taps: readonly Tap[], beat: number): Take {
  // With every key right and in order the line is right, however far off the beat it was.
  const whole = taps.length === want.length && taps.every(({ midi }, i) => midi === nth(want, i).midi);
  let given: (number | null)[] = want.map((_, i) => i);
  if (!whole) {
    // Once to see how far behind the learner is, and once with that taken out.
    given = align(want, taps, beat, 0);
    const behind = given.flatMap((j, i) => (j !== null && nth(taps, j).midi === nth(want, i).midi ? [nth(taps, j).at - nth(want, i).at] : []));
    given = align(want, taps, beat, median(behind));
    // One key left between two notes that have theirs, with one note between them, is that note's.
    given.forEach((mine, i) => {
      const [before, after] = [i ? given[i - 1] : -1, i + 1 < given.length ? given[i + 1] : taps.length];
      if (mine === null && typeof before === 'number' && after === before + 2 && near(nth(want, i), nth(taps, before + 1), beat)) given[i] = before + 1;
    });
  }
  const paired = given.map((j) => (j === null ? null : nth(taps, j)));
  const delays = paired.map((tap, index) => tap && tap.at - nth(want, index).at);
  const steady = median(delays.filter((late) => late !== null));
  const notes = paired.map((tap, index) => {
    const late = nth(delays, index);
    return { tap, right: tap?.midi === nth(want, index).midi, late, adjusted: late === null ? null : late - steady };
  });
  return { notes, extras: taps.filter((_, j) => !given.includes(j)), steady };
}

/** How a line went against the beat. A note is named by its place in the line, from 0. */
export type Timing = { readonly kind: 'steady' | 'faster' | 'slower' } | { readonly kind: 'early' | 'late'; readonly note: number };

/** From how late each note was, in ms, with `null` for a note that had no key. `null` when too little was played to say. */
export function timingOf(late: readonly (number | null)[]): Timing | null {
  const times = late.flatMap((offset, note) => (offset === null ? [] : [{ offset, note }]));
  if (times.length < 3) return null;
  const usual = median(times.map(({ offset }) => offset));
  if (times.every(({ offset }) => Math.abs(offset - usual) <= 90)) return { kind: 'steady' };
  const steps = times.map(({ offset }, i) => offset - (i ? nth(times, i - 1).offset : offset));
  if (times.length >= 5) {
    // A drift should show up across the line. One late last note alone says little about speed.
    const first = nth(times, 0).offset;
    const change = nth(times, times.length - 1).offset - first;
    const halfway = (nth(times, Math.floor(times.length / 2)).offset - first) / change;
    const along = steps.filter((step, i) => i && Math.sign(step) === Math.sign(change));
    if (Math.abs(change) > 90 && halfway >= 0.2 && halfway <= 0.8 && along.length >= (times.length - 1) * 0.75) return { kind: change < 0 ? 'faster' : 'slower' };
  }
  // The note where the beat was lost is the one after the longest or shortest wait. Counted from the usual delay, a half note cut short would blame the notes before it.
  const worst = steps.reduce((most, step, i) => (Math.abs(step) > Math.abs(nth(steps, most)) ? i : most), 0);
  // Between the first two notes, the one further from the clicks is the one that was off.
  const [first, second] = [nth(times, 0), nth(times, 1)];
  if (worst === 1 && Math.abs(first.offset) > Math.abs(second.offset)) return { kind: first.offset < second.offset ? 'early' : 'late', note: first.note };
  return { kind: nth(steps, worst) < 0 ? 'early' : 'late', note: nth(times, worst).note };
}

export function timingWords(take: Take): string {
  const timing = timingOf(take.notes.map(({ late }) => late));
  switch (timing?.kind) {
    case undefined: return '';
    case 'steady': return 'Steady all the way.';
    case 'faster': return 'You sped up.';
    case 'slower': return 'You slowed down.';
    case 'early': return `You came in early on note ${timing.note + 1}.`;
    case 'late': return `Note ${timing.note + 1} came late.`;
  }
}
