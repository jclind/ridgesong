import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { STAND_IN, withStandIn } from '../support/sample-section';
import type { ProgressEvent } from '../../src/core/events';
import type { CourseSpec } from '../../src/engine';
import { slotsOf as slotsOn } from '../../src/songbook/slots';
import { answer, day, done, end, range, runs } from '../support/log';

const lesson = (index: number, on = 0) => end(runs.lesson(SECTION_1.lessons[index]?.id ?? '', SECTION_1.id), day(on));
const checkpoint = runs.checkpoint(SECTION_1.lessons.at(-1)?.id ?? '', SECTION_1.id);
/** The slots two weeks on, which no test here is about. */
const slotsOf = (events: readonly ProgressEvent[], course: CourseSpec, today = day(14)) => slotsOn(events, course, today);
const turning = (slots: ReturnType<typeof slotsOf>) => slots.find((slot) => slot.kind === 'turning');

describe("the songbook's slots", () => {
  it("are the first visit's tune, then one a section, and none for a section nobody has written", () => {
    const slots = slotsOf([done.warmup(day(0))], THEORY);
    expect(slots.map((slot) => slot.kind)).toEqual(['earned', 'turning', 'empty', 'empty']);
    expect(slots.slice(1).map((slot) => (slot.kind === 'earned' ? 0 : slot.section))).toEqual(range(1, 3));
  });

  it("hold the first visit's tune for everyone, the same for a learner from before there was a first visit", () => {
    const played = slotsOf([done.warmup(day(0)), lesson(0)], THEORY);
    const before = slotsOf([lesson(0)], THEORY);
    expect(before).toEqual(played);
    expect(before[0]).toMatchObject({ kind: 'earned', title: 'Hot Cross Buns', key: 'C' });
  });

  it("count the section's finished lessons, each once, and leave its tune face down however many there are", () => {
    const log = range(0, 6).map((i) => lesson(i, i));
    expect(turning(slotsOf([], THEORY))).toMatchObject({ section: 1, done: 0, total: 8 });
    expect(turning(slotsOf([...log.slice(0, 3), lesson(2, 4)], THEORY))).toMatchObject({ done: 3 });
    expect(turning(slotsOf(log, THEORY))).toMatchObject({ done: 7 });
    // A failed checkpoint turns nothing over.
    expect(turning(slotsOf([...log, end(checkpoint, day(9), 'failed')], THEORY))).toMatchObject({ done: 7 });
  });

  it("turn a section's tune face up once its checkpoint is passed, with the chords and the speed of its card", () => {
    const all = [...range(0, 6).map((i) => lesson(i, i)), end(checkpoint, day(9), 'passed')];
    const slots = slotsOf(all, THEORY);
    // The next section's tune is the one turning now, face down.
    expect(turning(slots)).toMatchObject({ section: 2, done: 0, total: 8 });
    expect(slots[1]).toEqual({
      kind: 'earned', key: 'C', title: 'Amazing Grace', words: 'A-ma-zing grace, how sweet the sound', beat: 0.6, chords: SECTION_1.card.chords,
      notes: [[67, 1], [72, 2], [76, 0.5], [72, 0.5], [76, 2], [74, 1], [72, 2], [69, 1], [67, 2]], stops: [0, 1, 2, 4, 5, 6, 7, 8], test: { section: SECTION_1.id, mastery: { state: 'ready' } },
    });
    expect(slots.filter((slot) => slot.kind === 'earned')).toHaveLength(2);
  });

  it('leave a written section quiet until it is reached, then face down, then turned', () => {
    const two = withStandIn(THEORY);
    const one = [...range(0, 6).map((i) => lesson(i, i)), end(checkpoint, day(9), 'passed')];
    const kinds = (log: Parameters<typeof slotsOf>[0]) => slotsOf(log, two).slice(0, 4).map((slot) => slot.kind);
    expect(slotsOf([], two)).toHaveLength(13);
    expect(kinds([])).toEqual(['earned', 'turning', 'empty', 'empty']);
    expect(slotsOf([], two)[2]).toEqual({ kind: 'empty', key: 'G', section: 2, teaches: STAND_IN.teaches, shape: [71, 69, 67, 67, 71, 74, 69, 69] });
    expect(kinds(one)).toEqual(['earned', 'earned', 'turning', 'empty']);
    expect(turning(slotsOf(one, two))).toMatchObject({ section: 2, key: 'G', done: 0, total: 8 });
    const all = [...one, ...STAND_IN.lessons.map((item) => end(item.kind === 'checkpoint' ? runs.checkpoint(item.id, STAND_IN.id) : runs.lesson(item.id, STAND_IN.id), day(10), item.kind === 'checkpoint' ? 'passed' : 'completed'))];
    expect(kinds(all)).toEqual(['earned', 'earned', 'earned', 'empty']);
    expect(slotsOf(all, two)[2]).toMatchObject({ title: 'Come, Thou Fount', key: 'G' });
  });

  it("say where an earned card's mastery test stands today", () => {
    // The checkpoint is passed on day 9, so the test opens on day 13.
    const won = [...range(0, 6).map((i) => lesson(i, i)), end(checkpoint, day(9), 'passed')];
    const card = (log: readonly ProgressEvent[], on = day(13)) => {
      const slot = slotsOf([...won, ...log], THEORY, on)[1];
      return slot?.kind === 'earned' ? slot.test : undefined;
    };
    const run = runs.test(SECTION_1.id);
    const answers = (count: number, wrong = 0, on = day(13)) => range(1, count).map((n) => answer(run, on, n > wrong, `v1:test:${n}`));
    expect(card([])).toEqual({ section: SECTION_1.id, mastery: { state: 'ready' } });
    expect(card(answers(7, 1))?.mastery).toEqual({ state: 'open', answered: 7, questions: 12 });
    expect(card(answers(5, 3))?.mastery).toEqual({ state: 'missed' });
    // A new day brings a new try, and finishes the one left partway.
    expect(card(answers(5, 3), day(14))?.mastery).toEqual({ state: 'ready' });
    expect(card(answers(7, 1), day(14))?.mastery).toEqual({ state: 'ready' });
    for (const on of [day(13), day(400)]) expect(card([...answers(12, 1), end(run, day(13), 'passed')], on)?.mastery).toEqual({ state: 'mastered' });
    // The first visit's tune has no test, and a failed try takes nothing from the card.
    expect(slotsOf(won, THEORY)[0]).not.toHaveProperty('test');
    expect(slotsOf([...won, ...answers(5, 3)], THEORY, day(13))[1]).toMatchObject({ kind: 'earned', title: 'Amazing Grace' });
  });

  it('say how many days are left before a test opens, four days after the checkpoint', () => {
    const won = [...range(0, 6).map((i) => lesson(i, i)), end(checkpoint, day(9), 'passed')];
    const mastery = (on: number, log: readonly ProgressEvent[] = []) => {
      const slot = slotsOf([...won, ...log], THEORY, day(on))[1];
      return slot?.kind === 'earned' ? slot.test?.mastery : undefined;
    };
    expect([9, 10, 12, 13].map((on) => mastery(on))).toEqual([{ state: 'waiting', days: 4 }, { state: 'waiting', days: 3 }, { state: 'waiting', days: 1 }, { state: 'ready' }]);
    // A try begun before the wait was a rule goes on that day, with the count of questions it saved, and is over the next.
    const run = runs.test(SECTION_1.id);
    const begun: ProgressEvent[] = [
      { id: 'list', day: day(10), at: 0, type: 'start', run, questions: range(1, 20).map((n) => ({ id: `v1:test:${n}` })) },
      ...range(1, 6).map((n) => answer(run, day(10), true, `v1:test:${n}`)),
    ];
    expect(mastery(10, begun)).toEqual({ state: 'open', answered: 6, questions: 20 });
    expect(mastery(11, begun)).toEqual({ state: 'waiting', days: 2 });
    // A card mastered before the wait stays mastered.
    const early = runs.test(SECTION_1.id);
    expect(mastery(10, [...range(1, 20).map((n) => answer(early, day(9), true, `v1:test:${n}`)), end(early, day(9), 'passed')])).toEqual({ state: 'mastered' });
  });

  it('play a mastered card by its arrangement once there is one, and no other card', () => {
    const won = [...range(0, 6).map((i) => lesson(i, i)), end(checkpoint, day(9), 'passed')];
    const arranged = [{ midi: 60, start: 0, length: 2, level: 0.2, stop: 0 }];
    const course = { ...THEORY, sections: [{ ...SECTION_1, card: { ...SECTION_1.card, mastered: arranged } }] };
    const pass = [...won, end(runs.test(SECTION_1.id), day(10), 'passed')];
    const run = runs.test(SECTION_1.id);
    const passed = [...won, ...range(1, 20).map((n) => answer(run, day(10), true, `v1:test:${n}`))];
    expect(slotsOf(pass, course)[1]).not.toHaveProperty('arranged');
    expect(slotsOf(won, course)[1]).not.toHaveProperty('arranged');
    expect(slotsOf(passed, course)[1]).toMatchObject({ arranged });
    expect(slotsOf(passed, THEORY)[1]).toMatchObject({ arranged: SECTION_1.card.mastered });
  });

  it("give a tune's name, words, and lengths to no slot but an earned one", () => {
    for (const slot of slotsOf([done.warmup(day(0))], THEORY).slice(1)) {
      expect(Object.keys(slot)).not.toEqual(expect.arrayContaining([expect.stringMatching(/title|words|notes/)]));
      expect(JSON.stringify(slot)).not.toMatch(/amazing grace/i);
    }
  });
});
