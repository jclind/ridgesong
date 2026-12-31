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
  readonly count: number;
  readonly distance: number;
  readonly note: number;
  readonly tap: number;
  readonly next: Match | null;
}

/** In beats. A key further from its note than this was played for something else, however well the order fits. Late is the wider side: a learner who stops to find a key may carry on right, and nobody comes in a bar early. */
const EARLIEST = 2;
const LATEST = 4;

function near(note: Tap, tap: Tap, beat: number): boolean {
  const late = tap.at - note.at;
  return late >= -EARLIEST * beat && late <= LATEST * beat;
}

function better(a: Match, b: Match): Match {
  if (a.count !== b.count) return a.count > b.count ? a : b;
  return a.distance <= b.distance ? a : b;
}

/** Each cell holds the best match from here to the end. A nearer tap only breaks a tie. */
function matches(want: readonly Tap[], taps: readonly Tap[], beat: number): Match {
  const end = { count: 0, distance: 0, note: want.length, tap: taps.length, next: null };
  let below = Array<Match>(taps.length + 1).fill(end);
  for (let i = want.length - 1; i >= 0; i--) {
    const row = [...below];
    const note = nth(want, i);
    for (let j = taps.length - 1; j >= 0; j--) {
      const tap = nth(taps, j);
      const skip = better(nth(below, j), nth(row, j + 1));
      const next = nth(below, j + 1);
      row[j] = note.midi !== tap.midi || !near(note, tap, beat) ? skip : better({
        count: next.count + 1, distance: next.distance + Math.abs(note.at - tap.at), note: i, tap: j, next,
      }, skip);
    }
    below = row;
  }
  return nth(below, 0);
}

function median(values: number[]): number {
  if (!values.length) return 0;
  values.sort((a, b) => a - b);
  return (nth(values, Math.floor((values.length - 1) / 2)) + nth(values, Math.floor(values.length / 2))) / 2;
}

/** `beat` is how long one lasts, in ms. Without it only the order counts. */
export function markTake(want: readonly Tap[], taps: readonly Tap[], beat = Infinity): Take {
  const paired = Array<Tap | null>(want.length).fill(null);
  const extras: Tap[] = [];
  // With every key right and in order the line is right, however far off the beat it was.
  const whole = taps.length === want.length && taps.every(({ midi }, i) => midi === nth(want, i).midi);
  const pairs: Match[] = [];
  for (let pair: Match | null = matches(want, taps, whole ? Infinity : beat); pair; pair = pair.next) pairs.push(pair);
  const usual = median(pairs.slice(0, -1).map((pair) => nth(taps, pair.tap).at - nth(want, pair.note).at));
  let i = 0;
  let j = 0;
  for (const pair of pairs) {
    // One key in a gap of one note is a wrong key. In a longer gap a key belongs to a note only when it came at that note's own moment.
    const alone = pair.note === i + 1 && pair.tap === j + 1;
    for (; j < pair.tap; j++) {
      const tap = nth(taps, j);
      let at = -1;
      let least = beat / 2;
      for (let k = i; k < pair.note; k++) {
        const off = Math.abs(tap.at - usual - nth(want, k).at);
        if (alone ? near(nth(want, k), tap, beat) : Number.isFinite(beat) && off <= least) {
          at = k;
          least = off;
        }
      }
      if (at < 0) extras.push(tap);
      else {
        paired[at] = tap;
        i = at + 1;
      }
    }
    if (pair.next) paired[pair.note] = nth(taps, pair.tap);
    i = pair.note + 1;
    j = pair.tap + 1;
  }
  const delays = paired.map((tap, index) => tap && tap.at - nth(want, index).at);
  const steady = median(delays.filter((late) => late !== null));
  const notes = paired.map((tap, index) => {
    const late = nth(delays, index);
    return { tap, right: tap?.midi === nth(want, index).midi, late, adjusted: late === null ? null : late - steady };
  });
  return { notes, extras, steady };
}

export function timingWords(take: Take): string {
  const times = take.notes.flatMap(({ adjusted }, i) => adjusted === null ? [] : [{ offset: adjusted, number: i + 1 }]);
  if (times.length < 3) return '';
  const worst = times.reduce((a, b) => Math.abs(a.offset) >= Math.abs(b.offset) ? a : b);
  if (Math.abs(worst.offset) <= 90) return 'Steady all the way.';
  if (times.length >= 5) {
    // A drift should show up across the line. One late last note alone says little about speed.
    const first = nth(times, 0).offset;
    const change = nth(times, times.length - 1).offset - first;
    const halfway = (nth(times, Math.floor(times.length / 2)).offset - first) / change;
    const along = times.filter(({ offset }, i) => i && Math.sign(offset - nth(times, i - 1).offset) === Math.sign(change));
    if (Math.abs(change) > 90 && halfway >= 0.2 && halfway <= 0.8 && along.length >= (times.length - 1) * 0.75) return change < 0 ? 'You sped up.' : 'You slowed down.';
  }
  return worst.offset < 0 ? `You came in early on note ${worst.number}.` : `Note ${worst.number} came late.`;
}
