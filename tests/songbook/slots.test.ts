import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { STAND_IN, withStandIn } from '../../src/courses/theory/stand-in';
import { slotsOf } from '../../src/songbook/slots';
import { day, done, end, range, runs } from '../support/log';

const lesson = (index: number, on = 0) => end(runs.lesson(SECTION_1.lessons[index]?.id ?? '', SECTION_1.id), day(on));
const checkpoint = runs.checkpoint(SECTION_1.lessons[8]?.id ?? '', SECTION_1.id);
const turning = (slots: ReturnType<typeof slotsOf>) => slots.find((slot) => slot.kind === 'turning');

describe("the songbook's slots", () => {
  it("are thirteen: the first visit's tune, then one a section", () => {
    const slots = slotsOf([done.warmup(day(0))], THEORY);
    expect(slots.map((slot) => slot.kind)).toEqual(['earned', 'turning', ...Array.from({ length: 11 }, () => 'empty')]);
    expect(slots.slice(1).map((slot) => (slot.kind === 'earned' ? 0 : slot.section))).toEqual(range(1, 12));
  });

  it("hold the first visit's tune for everyone, the same for a learner from before there was a first visit", () => {
    const played = slotsOf([done.warmup(day(0)), lesson(0)], THEORY);
    const before = slotsOf([lesson(0)], THEORY);
    expect(before).toEqual(played);
    expect(before[0]).toMatchObject({ kind: 'earned', title: 'Hot Cross Buns', key: 'C' });
  });

  it("count the section's finished lessons, each once, and leave its tune face down however many there are", () => {
    const log = range(0, 7).map((i) => lesson(i, i));
    expect(turning(slotsOf([], THEORY))).toMatchObject({ section: 1, done: 0, total: 9 });
    expect(turning(slotsOf([...log.slice(0, 3), lesson(2, 4)], THEORY))).toMatchObject({ done: 3 });
    expect(turning(slotsOf(log, THEORY))).toMatchObject({ done: 8 });
    // A failed checkpoint turns nothing over.
    expect(turning(slotsOf([...log, end(checkpoint, day(9), 'failed')], THEORY))).toMatchObject({ done: 8 });
  });

  it("turn a section's tune face up once its checkpoint is passed, with the chords and the speed of its card", () => {
    const all = [...range(0, 7).map((i) => lesson(i, i)), end(checkpoint, day(9), 'passed')];
    const slots = slotsOf(all, THEORY);
    expect(turning(slots)).toBeUndefined();
    expect(slots[1]).toEqual({
      kind: 'earned', key: 'C', title: 'Amazing Grace', words: 'A-ma-zing grace, how sweet the sound', beat: 0.6, chords: SECTION_1.card.chords,
      notes: [[67, 1], [72, 2], [76, 0.5], [72, 0.5], [76, 2], [74, 1], [72, 2], [69, 1], [67, 2]],
    });
    expect(slots.filter((slot) => slot.kind === 'earned')).toHaveLength(2);
  });

  it('leave a written section quiet until it is reached, then face down, then turned', () => {
    const two = withStandIn(THEORY);
    const one = [...range(0, 7).map((i) => lesson(i, i)), end(checkpoint, day(9), 'passed')];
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

  it("give a tune's name, words, and lengths to no slot but an earned one", () => {
    for (const slot of slotsOf([done.warmup(day(0))], THEORY).slice(1)) {
      expect(Object.keys(slot)).not.toEqual(expect.arrayContaining([expect.stringMatching(/title|words|notes/)]));
      expect(JSON.stringify(slot)).not.toMatch(/amazing grace/i);
    }
  });
});
