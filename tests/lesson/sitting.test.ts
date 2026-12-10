/**
 * The order of a sitting and the bar it moves. The bar's fraction is read from the count
 * of right answers alone, so these tests answer whole lessons every way they can go and
 * watch that fraction after each answer.
 */
import { describe, expect, it } from 'vitest';
import type { Ask } from '../../src/lesson/asks';
import { barSteps, goalSteps } from '../../src/lesson/bar';
import { openSitting } from '../../src/lesson/sitting';
import type { Sitting } from '../../src/lesson/sitting';
import type { QuestionId } from '../../src/core/question-id';

const ask = (n: number, id = `v1:q${n}`): Ask => ({ form: 'keys', id: id as QuestionId, text: `Question ${n}`, steps: [] });
const lesson = (n: number): Ask[] => Array.from({ length: n }, (_, k) => ask(k));
const fraction = (sitting: Sitting) => barSteps(sitting.total)[sitting.rights()];

interface Seen {
  readonly ask: Ask;
  readonly correct: boolean;
  readonly before: number | undefined;
  readonly after: number | undefined;
}

/** Plays a sitting to its end. `misses` says how many times each question is missed before it is right. */
function play(sitting: Sitting, misses: readonly number[], asks: readonly Ask[]): { seen: Seen[]; places: string[] } {
  const left = [...misses];
  const seen: Seen[] = [];
  const places: string[] = [];
  let place = sitting.place();
  while (place !== 'end') {
    places.push(place);
    const now = sitting.entry().ask;
    const slot = asks.indexOf(now);
    const correct = (left[slot] ?? 0) === 0;
    if (!correct) left[slot] = (left[slot] ?? 0) - 1;
    const before = fraction(sitting);
    sitting.answer(correct);
    seen.push({ ask: now, correct, before, after: fraction(sitting) });
    place = sitting.next();
  }
  places.push(place);
  return { seen, places };
}

/** Every way to miss the questions of a lesson of `n`, up to `most` times each. */
function plans(n: number, most: number): number[][] {
  let out: number[][] = [[]];
  for (let k = 0; k < n; k++) out = out.flatMap((plan) => Array.from({ length: most + 1 }, (_, m) => [...plan, m]));
  return out;
}

describe('the bar\'s steps', () => {
  it('opens a tenth full, rises by a little less each time, and ends full, for any number of questions', () => {
    for (let n = 1; n <= 24; n++) {
      const steps = barSteps(n);
      expect(steps).toHaveLength(n + 1);
      expect(steps[0]).toBe(0.1);
      expect(steps[n]).toBe(1);
      expect(steps.every((step) => step >= 0.1 && step <= 1), `${n}`).toBe(true);
      const pushes = steps.slice(1).map((step, k) => step - (steps[k] ?? 0));
      pushes.slice(1).forEach((push, k) => expect(push, `push ${k + 2} of ${n}`).toBeLessThan(pushes[k] ?? 0));
      expect(Math.min(...pushes)).toBeGreaterThan(0);
    }
  });

  it('is where the design drew it for ten questions', () => {
    expect(barSteps(10).map((step) => Number(step.toFixed(4)))).toEqual([0.1, 0.23, 0.3511, 0.4633, 0.5667, 0.6611, 0.7467, 0.8233, 0.8911, 0.95, 1]);
  });
});

describe('the bar in a sitting', () => {
  it('for every mix of rights and misses in a lesson of ten: a miss leaves it still, a right answer pushes it one step, and it is full on the last answer and not before', () => {
    const asks = lesson(10);
    const steps = barSteps(10);
    for (const plan of plans(10, 1)) {
      const { seen } = play(openSitting(asks, { again: true }), plan, asks);
      let rights = 0;
      seen.forEach((one, k) => {
        if (one.correct) rights += 1;
        else expect(one.after).toBe(one.before);
        expect(one.after).toBe(steps[rights]);
        expect(one.after === 1, `${plan.join('')} answer ${k + 1}`).toBe(k === seen.length - 1);
      });
      expect(rights).toBe(10);
    }
  });

  it('holds for questions missed again and again, in lessons of any length', () => {
    for (const n of [1, 2, 3, 5]) {
      const asks = lesson(n);
      for (const plan of plans(n, 3)) {
        const { seen } = play(openSitting(asks, { again: true }), plan, asks);
        expect(seen).toHaveLength(n + plan.reduce((sum, m) => sum + m, 0));
        seen.forEach((one, k) => {
          if (!one.correct) expect(one.after).toBe(one.before);
          expect(one.after === 1).toBe(k === seen.length - 1);
        });
      }
    }
  });

  it('never fills in a lesson whose misses do not come back', () => {
    const asks = lesson(4);
    const sitting = openSitting(asks, { again: false });
    play(sitting, [0, 1, 0, 0], asks);
    expect(sitting.rights()).toBe(3);
    expect(fraction(sitting)).toBeLessThan(1);
  });
});

describe('the review page', () => {
  it('comes once, after the last question and before the first miss comes back, and only after a miss', () => {
    for (const n of [1, 2, 3, 4]) {
      const asks = lesson(n);
      for (const plan of plans(n, 2)) {
        const { places } = play(openSitting(asks, { again: true }), plan, asks);
        const missed = plan.some((m) => m > 0);
        expect(places.filter((place) => place === 'review').length, plan.join('')).toBe(missed ? 1 : 0);
        if (missed) expect(places.indexOf('review')).toBe(n);
      }
    }
  });

  it('lists every question missed, in order, from one to all of them', () => {
    for (const plan of plans(4, 1)) {
      const asks = lesson(4);
      const sitting = openSitting(asks, { again: true });
      for (const m of plan) {
        sitting.answer(m === 0);
        sitting.next();
      }
      expect(sitting.waiting()).toEqual(asks.filter((_, k) => plan[k] === 1));
    }
  });

  it('does not come in a lesson whose misses do not come back', () => {
    const asks = lesson(3);
    expect(play(openSitting(asks, { again: false }), [1, 1, 1], asks).places).toEqual(['question', 'question', 'question', 'end']);
  });
});

describe('a sitting picked back up', () => {
  /** The answers as a run's log hands them back: by question, misses first. */
  const logged = (seen: readonly Seen[]) => {
    const out = new Map<string, boolean[]>();
    for (const { ask: { id }, correct } of seen) {
      const tries = out.get(id ?? '') ?? [];
      if (correct) tries.push(true);
      else tries.unshift(false);
      out.set(id ?? '', tries);
    }
    return out;
  };

  it('opens where it was closed, after any answer of any lesson: same question, same bar, same place', () => {
    const asks = lesson(4);
    for (const plan of plans(4, 2)) {
      const { seen, places } = play(openSitting(asks, { again: true }), plan, asks);
      for (let cut = 0; cut <= seen.length; cut++) {
        const back = openSitting(asks, { again: true, resume: logged(seen.slice(0, cut)) });
        const where = `${plan.join('')} cut after ${cut}`;
        expect(back.place(), where).toBe(places[cut]);
        expect(fraction(back), where).toBe(cut === 0 ? 0.1 : seen[cut - 1]?.after);
        expect(back.owed(), where).toBe(seen.slice(0, Math.min(cut, 4)).filter((one) => !one.correct).length - seen.slice(4, Math.max(cut, 4)).filter((one) => one.correct).length);
        if (cut < seen.length) expect(back.entry().ask, where).toBe(seen[cut]?.ask);
      }
    }
  });

  it('keeps its count when a lesson asks one question twice', () => {
    const asks = [ask(0), ask(1), ask(0)];
    const back = openSitting(asks, { again: true, resume: new Map([['v1:q0', [false, true]], ['v1:q1', [true]]]) });
    expect(back.rights()).toBe(2);
    expect(back.place()).toBe('review');
    expect(back.waiting()).toHaveLength(1);
  });

  it('has no place to resume in a sample, whose questions have no IDs', () => {
    const back = openSitting([{ ...ask(0), id: null }], { again: true, resume: new Map([['v1:q0', [true]]]) });
    expect(back.place()).toBe('question');
  });
});

describe("a checkpoint's sitting", () => {
  it('asks every question once and brings no miss back, however many there are', () => {
    const asks = lesson(10);
    for (const missed of [[], [0], [0, 4], [3, 9], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]]) {
      const sitting = openSitting(asks, { again: false });
      const { seen, places } = play(sitting, asks.map((_, k) => (missed.includes(k) ? 1 : 0)), asks);
      expect(seen.map((one) => one.ask)).toEqual(asks);
      expect(places).toEqual([...Array<string>(10).fill('question'), 'end']);
      expect(sitting.rights()).toBe(10 - missed.length);
      expect(sitting.waiting()).toEqual([]);
    }
  });

  it('picks up at the first question not answered, a miss among the answered ones', () => {
    const asks = lesson(10);
    const resume = new Map(asks.slice(0, 4).map((one, k) => [one.id as string, [k !== 1]] as const));
    const sitting = openSitting(asks, { again: false, resume });
    expect([sitting.place(), sitting.entry().ask, sitting.rights()]).toEqual(['question', asks[4], 3]);
  });

  it("fills its bar to the flag in equal pushes, from a tenth", () => {
    const steps = goalSteps(8);
    expect(steps).toHaveLength(9);
    expect([steps[0], steps.at(-1)]).toEqual([0.1, 1]);
    for (let k = 1; k < steps.length; k++) expect((steps[k] ?? 0) - (steps[k - 1] ?? 0)).toBeCloseTo(0.1125, 10);
  });
});
