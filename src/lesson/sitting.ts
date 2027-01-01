/**
 * The order of one sitting: which question is on the screen, which ones come back, and how
 * many are right. Pure. The screen draws what this says, and the bar along the top reads
 * its count of rights.
 *
 * Every question goes by once. One that was missed goes to the end of the line, and again
 * until it is right. Whether an answer was right is the screen's call, made once for each
 * time a question is asked: a change is one answer however many chords it has, and a chord
 * that needed a fix is a miss.
 */
import type { Ask } from './asks';

/** A question on its way through, and whether it is a miss that came back. */
export interface Entry {
  readonly ask: Ask;
  readonly back: boolean;
}

/** What the screen shows next. `review` is the page that says which questions come back. */
export type Place = 'question' | 'review' | 'end';

export interface SittingOptions {
  /** True when a missed question comes back at the end until it is right. */
  readonly again: boolean;
  /** The answers the run already holds, by question ID, misses first, when a run is picked back up. */
  readonly resume?: ReadonlyMap<string, readonly boolean[]>;
}

export interface Sitting {
  readonly total: number;
  place(): Place;
  /** The question on the screen. Throws when the sitting is over. */
  entry(): Entry;
  /** How many answers have been settled, counting every time a question came back. */
  asked(): number;
  /** Records the answer to the question on the screen. */
  answer(correct: boolean): void;
  /** Moves past the question on the screen and says what comes next. */
  next(): Place;
  /** How many of the questions have been right, on whichever try. At `total` every one is. */
  rights(): number;
  /** How many have been missed and not yet put right. */
  owed(): number;
  /** Whether each question's first try was right, for the ones tried so far. */
  results(): readonly boolean[];
  /** The questions still waiting to be asked again, in order. */
  waiting(): readonly Ask[];
}

export function openSitting(asks: readonly Ask[], { again, resume }: SittingOptions): Sitting {
  const queue: Entry[] = asks.map((ask) => ({ ask, back: false }));
  const total = asks.length;
  const results: boolean[] = [];
  let at = 0;
  let rights = 0;

  const entry = (): Entry => {
    const now = queue[at];
    if (!now) throw new Error('The lesson has no question here');
    return now;
  };
  const answer = (correct: boolean) => {
    const now = entry();
    if (!now.back) results.push(correct);
    if (correct) rights += 1;
    // It comes back with the words that stand on their own.
    else if (again) queue.push({ ask: now.ask.again === undefined ? now.ask : { ...now.ask, text: now.ask.again }, back: true });
  };
  // The first miss to come back sits right after the last question, so that is the one
  // place the review page goes. A question missed again only goes to the end of the line.
  const place = (): Place => (at >= queue.length ? 'end' : at === total ? 'review' : 'question');

  // A run picked back up: play its answers through the same line. Questions are answered in
  // order, so the answered ones are the line's first stretch.
  const left = new Map([...(resume ?? [])].map(([id, tries]) => [id, [...tries]]));
  for (;;) {
    const id = queue[at]?.ask.id ?? null;
    const correct = id === null ? undefined : left.get(id)?.shift();
    if (correct === undefined) break;
    answer(correct);
    at += 1;
  }

  return {
    total,
    place,
    entry,
    asked: () => at,
    answer,
    next: () => {
      at += 1;
      return place();
    },
    rights: () => rights,
    owed: () => results.length - rights,
    results: () => [...results],
    waiting: () => queue.slice(Math.max(at, total)).map((one) => one.ask),
  };
}
