import { describe, expect, it } from 'vitest';
import type { ProgressEvent } from '../../src/core/events';
import { READING, THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { STAND_IN, withStandIn } from '../support/sample-section';
import { movedOnFrom, nextUp, playLabel, reminderSays, startWords, timeOf, timeSaid } from '../../src/lesson/next';
import type { ReminderDay } from '../../src/progress';
import { answer, day, end, runs } from '../support/log';

const lessons = SECTION_1.lessons.filter((lesson) => lesson.kind === 'lesson').map((lesson) => lesson.id);
const first = (count: number): ProgressEvent[] => lessons.slice(0, count).map((id) => end(runs.lesson(id, SECTION_1.id), day(0)));
const checkpoint = SECTION_1.lessons.find((lesson) => lesson.kind === 'checkpoint')?.id ?? '';
/** A course that ends at section 1, for what a learner meets when no section is left. */
const ONE = { ...THEORY, sections: [SECTION_1] };

describe('what the learner plays next', () => {
  it('is lesson 1, with the flag on the first stop, for someone who has played nothing', () => {
    expect(nextUp([], THEORY)).toMatchObject({ section: { id: SECTION_1.id }, stop: 0, number: 1, lesson: { id: lessons[0] }, waitingFor: null, route: { name: 'lesson' } });
    expect(playLabel(nextUp([], THEORY))).toBe('Start lesson 1');
  });

  it('is the first lesson not done, and playing an old one again changes nothing', () => {
    expect(nextUp(first(3), THEORY)).toMatchObject({ stop: 3, number: 4, lesson: { id: lessons[3] } });
    expect(nextUp([...first(3), end(runs.lesson(lessons[0], SECTION_1.id), day(1))], THEORY)).toMatchObject({ stop: 3, number: 4 });
  });

  it('is the checkpoint after lesson 7, and a failed try at it changes nothing at all', () => {
    const up = nextUp(first(7), THEORY);
    expect(up).toMatchObject({ stop: 7, number: 8, lesson: { id: checkpoint, title: 'Checkpoint' }, waitingFor: null, route: { name: 'lesson' } });
    expect(playLabel(up)).toBe('Start lesson 8');
    expect(nextUp([...first(7), end(runs.checkpoint(checkpoint, SECTION_1.id), day(1), 'failed')], THEORY)).toEqual(up);
  });

  it('with every stop done, has no flag and offers the review', () => {
    const up = nextUp([...first(7), end(runs.checkpoint(checkpoint, SECTION_1.id), day(1), 'passed')], ONE);
    expect(up).toMatchObject({ stop: null, lesson: null, number: 8, waitingFor: 'section', route: { name: 'review' } });
    expect(up.done.size).toBe(8);
    expect(playLabel(up)).toBe('Start the review');
  });
});

describe("a lesson left partway, and what home's and the course's button says", () => {
  const two = withStandIn(THEORY);
  const says = (events: readonly ProgressEvent[], course = two) => [false, true].map((todayDone) => startWords(nextUp(events, course), { todayDone, headStart: false }));
  const passed = [...first(7), end(runs.checkpoint(checkpoint, SECTION_1.id), day(9), 'passed')];
  const failed = end(runs.checkpoint(checkpoint, SECTION_1.id), day(1), 'failed');

  it("a section's first lesson says Start, whichever section, and even when today has its lesson", () => {
    expect(says([])).toEqual(['Start', 'Start']);
    expect(nextUp(passed, two)).toMatchObject({ section: { id: STAND_IN.id }, number: 1 });
    expect(says(passed)).toEqual(['Start', 'Start']);
  });

  it("the very first says Complete your streak, until it's left partway or today has its lesson", () => {
    const says1 = (events: readonly ProgressEvent[], todayDone = false) => startWords(nextUp(events, two), { todayDone, headStart: true });
    expect(says1([])).toBe('Complete your streak');
    expect(says1([], true)).toBe('Start');
    expect(says1([answer(runs.lesson(lessons[0], SECTION_1.id), day(0))])).toBe('Complete your streak');
    expect(says1(first(1), true)).toBe('Keep going');
  });

  it('a later one says Continue, and Keep going once today has its lesson', () => {
    expect(says(first(1))).toEqual(['Continue', 'Keep going']);
    expect(says([...passed, end(runs.lesson(STAND_IN.lessons[0]?.id, STAND_IN.id), day(10))])).toEqual(['Continue', 'Keep going']);
  });

  it('the checkpoint is named, the same before a try and after one that failed', () => {
    expect(says(first(7))).toEqual(['Take the checkpoint', 'Take the checkpoint']);
    expect(says([...first(7), failed])).toEqual(says(first(7)));
  });

  it('with nothing left it starts the review, and a new one after one that was left', () => {
    expect(says(passed, ONE)).toEqual(['Start', 'Keep going']);
    const [done, left] = [runs.review(), runs.review()];
    const log = [...passed, answer(done, day(10)), end(done, day(10))];
    expect(says(log, ONE)).toEqual(['Start', 'Keep going']);
    const open = [...log, answer(left, day(11))];
    expect(says(open, ONE)).toEqual(['Start', 'Keep going']);
    expect(nextUp(open, ONE).route).toEqual({ name: 'review', params: { course: 'theory' } });
    expect(playLabel(nextUp(open, ONE))).toBe('Start the review');
    // With another section to play, a lesson is next.
    expect(nextUp(open, two).route).toEqual({ name: 'lesson', params: { course: 'theory' } });
  });

  it('a lesson or a checkpoint that was left starts over: the same words and place as before it was opened', () => {
    for (const [log, run] of [[first(2), runs.lesson(lessons[2], SECTION_1.id)], [[], runs.lesson(lessons[0], SECTION_1.id)], [first(7), runs.checkpoint(checkpoint, SECTION_1.id)]] as const) {
      const left = [...log, answer(run, day(1), false)];
      expect(says(left)).toEqual(says(log));
      expect(nextUp(left, two).route).toEqual({ name: 'lesson', params: { course: 'theory' } });
      expect(playLabel(nextUp(left, two))).toBe(`Start lesson ${log.length + 1}`);
    }
  });

  it('names its course only in an app with more than one, so a link opened in a tab of its own leads to the same lesson', () => {
    expect(nextUp([], READING).route).toEqual({ name: 'lesson', params: { course: 'reading' } });
    expect(nextUp([], { id: 'alone', title: 'Alone', sections: THEORY.sections, planned: [] }).route).toEqual({ name: 'lesson' });
  });

  it('one that was finished or failed moves on, or is offered again', () => {
    const run = runs.lesson(lessons[2], SECTION_1.id);
    expect(says([...first(2), answer(run, day(1)), end(run, day(1))])).toEqual(['Continue', 'Keep going']);
    const [abandoned, lost] = [runs.checkpoint(checkpoint, SECTION_1.id), runs.checkpoint(checkpoint, SECTION_1.id)];
    const log = [...first(7), answer(abandoned, day(1)), answer(lost, day(2), false), end(lost, day(2), 'failed')];
    expect(says(log)).toEqual(['Take the checkpoint', 'Take the checkpoint']);
    expect(nextUp(log, two)).toMatchObject({ route: { name: 'lesson' } });
    // A finished lesson, or one from another section, being played again is not the next lesson.
    expect(says([...first(2), answer(runs.lesson(lessons[0], SECTION_1.id), day(1)), answer(runs.practice(SECTION_1.id), day(1))])).toEqual(['Continue', 'Keep going']);
  });
});

describe('the lesson that moves the learner on to the next section', () => {
  const two = withStandIn(THEORY);
  const pass = end(runs.checkpoint(checkpoint, SECTION_1.id), day(9), 'passed');
  const passed = [...first(7), pass];

  it('is the checkpoint, the first time it is passed', () => {
    expect(nextUp(passed, two)).toMatchObject({ section: { id: STAND_IN.id }, stop: 0, number: 1, waitingFor: null });
    expect(movedOnFrom(passed, two, pass.run.id)).toBe(SECTION_1);
  });

  it('is not a lesson before it, a failed try, or a run nobody knows', () => {
    const failed = end(runs.checkpoint(checkpoint, SECTION_1.id), day(8), 'failed');
    const log = [...first(7), failed];
    expect(movedOnFrom(log, two, failed.run.id)).toBeNull();
    expect(movedOnFrom(log, two, log[7]?.run.id ?? '')).toBeNull();
    expect(movedOnFrom(passed, two, 'no such run')).toBeNull();
  });

  it('is not the checkpoint or a lesson played again, once the section was passed already', () => {
    const again = end(runs.checkpoint(checkpoint, SECTION_1.id), day(10), 'passed');
    const lesson = end(runs.lesson(lessons[0], SECTION_1.id), day(10));
    expect(movedOnFrom([...passed, again, lesson], two, again.run.id)).toBeNull();
    expect(movedOnFrom([...passed, again, lesson], two, lesson.run.id)).toBeNull();
  });

  it('moves nobody once the next section is begun, and nobody where there is no next section', () => {
    expect(movedOnFrom([...passed, end(runs.lesson(STAND_IN.lessons[0]?.id, STAND_IN.id), day(10))], two, pass.run.id)).toBeNull();
    expect(movedOnFrom(passed, ONE, pass.run.id)).toBeNull();
    const all = [...passed, ...STAND_IN.lessons.map((lesson) => end(lesson.kind === 'checkpoint' ? runs.checkpoint(lesson.id, STAND_IN.id) : runs.lesson(lesson.id, STAND_IN.id), day(11), lesson.kind === 'checkpoint' ? 'passed' : 'completed'))];
    expect(movedOnFrom(all, two, all.at(-1)?.run.id ?? '')).toBeNull();
    expect(nextUp(all, two)).toMatchObject({ section: { id: STAND_IN.id }, stop: null, waitingFor: 'section' });
  });
});

describe('what a day\'s reminder says', () => {
  const on = (kind: ReminderDay['kind'], streak: number, section: string | null = null): ReminderDay => ({ day: day(1), minute: 17 * 60, kind, streak, section });

  it('says the streak ends at midnight with no freeze left, and keeps going with one', () => {
    expect(reminderSays(on('ends', 12), [], THEORY)).toBe('Your 12-day streak ends at midnight. One lesson keeps it.');
    expect(reminderSays(on('keeps', 12), [], THEORY)).toBe('One lesson keeps your 12-day streak going.');
  });

  it('says what\'s next with no streak: a lesson, the checkpoint, or the review', () => {
    expect(reminderSays(on('next', 0), first(2), THEORY)).toBe(`Lesson 3 of ${SECTION_1.title} is next.`);
    expect(reminderSays(on('next', 0), first(7), THEORY)).toBe(`The checkpoint for ${SECTION_1.title} is next.`);
    const all = [...first(7), end(runs.checkpoint(checkpoint, SECTION_1.id), day(0), 'passed')];
    expect(reminderSays(on('next', 0), all, ONE)).toBe("Today's review is ready.");
  });

  it('names the open mastery test by its section, never its tune, with the streak when there is one', () => {
    expect(reminderSays(on('test', 12, SECTION_1.id), [], THEORY)).toBe(`The mastery test for ${SECTION_1.title} is open, and taking it keeps your 12-day streak.`);
    expect(reminderSays(on('test', 0, SECTION_1.id), [], THEORY)).toBe(`The mastery test for ${SECTION_1.title} is open.`);
    expect(reminderSays(on('test', 3, SECTION_1.id), [], THEORY)).not.toContain(SECTION_1.tune.title);
  });

  it('says a time of day the way a phone does', () => {
    expect([timeSaid({ hour: 0, minute: 5 }), timeSaid({ hour: 12, minute: 0 }), timeSaid({ hour: 17, minute: 0 }), timeSaid({ hour: 19, minute: 30 })]).toEqual(['12:05 AM', '12:00 PM', '5:00 PM', '7:30 PM']);
    expect(timeOf(19 * 60 + 30)).toEqual({ hour: 19, minute: 30 });
  });
});
