import { describe, expect, it } from 'vitest';
import type { Run } from '../../src/core/events';
import type { Store } from '../../src/core/storage';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { buildDailyReview, buildLesson, checkpointPartOf, dueQuestionIds, inputsForRun } from '../../src/engine';
import type { BuiltLesson } from '../../src/engine';
import { checkpointScore, checkpointVerdict, eventsForReview, firstVisitOver, mayTakeCheckpoint, nextLesson, reviewOffered, streakOn } from '../../src/progress';
import { createStore } from '../../src/store/store';
import { fakeLocks, origin } from '../support/origin';

const COURSE = THEORY.id;
const HOUR = 3_600_000;
const partOf = checkpointPartOf(SECTION_1.key);

/**
 * One learner, through the real store and the real engine, from the first visit to a week
 * of daily review. Nothing here is a screen: it is the calls a screen would make.
 */
describe('section 1 from the first visit to the daily review', () => {
  it('walks the path, fails and passes the checkpoint, keeps a streak, and comes back whole after a reload and a restore', async () => {
    const home = origin();
    const clock = { now: Date.parse('2026-12-07T15:00:00Z') };
    const open = (from = home) => createStore({ backend: from.tab(), now: () => clock.now, timeZone: 'America/New_York', locks: fakeLocks() });
    let store: Store = await open();
    let runCount = 0;
    const runId = () => `run-${++runCount}`;
    const built = (run: Run): BuiltLesson => {
      const inputs = inputsForRun(eventsForReview(store.events(COURSE)), run.id, store.today());
      return run.kind === 'review' ? buildDailyReview(SECTION_1, inputs.answers, inputs.today, run.id) : buildLesson(SECTION_1, run.kind === 'lesson' || run.kind === 'checkpoint' ? run.lesson : '', inputs.answers, inputs.today, run.id);
    };
    /** Answers a run's ten questions, missing the ones numbered in `missed`, and returns the question IDs. */
    const answerAll = (run: Run, missed: readonly number[] = []): string[] => {
      const items = built(run).items;
      items.forEach((item, index) => {
        // Rebuilt before every answer, as after a reload: the question at this place has not moved.
        expect(built(run).items[index]?.question.id).toBe(item.question.id);
        store.record(COURSE, { type: 'answer', run, questionId: item.question.id, correct: !missed.includes(index) });
        clock.now += 5000;
      });
      return items.map((item) => item.question.id);
    };
    const streak = () => streakOn(store.events(COURSE), store.today());
    const nextDay = (count = 1) => (clock.now += count * 24 * HOUR);

    // The first visit.
    expect(firstVisitOver(store.events(COURSE))).toBe(false);
    const warmup: Run = { kind: 'warmup', id: runId() };
    store.record(COURSE, { type: 'answer', run: warmup, questionId: 'v1:findHome:C', correct: true });
    store.record(COURSE, { type: 'end', run: warmup, result: 'completed' });
    expect(firstVisitOver(store.events(COURSE))).toBe(true);
    expect(streak().current).toBe(0);

    // Eight lessons, one a day, with the first question of each missed.
    const lessons = SECTION_1.lessons.filter((lesson) => lesson.kind === 'lesson');
    for (const [index, lesson] of lessons.entries()) {
      expect(nextLesson(store.events(COURSE), SECTION_1)).toBe(lesson.id);
      const run: Run = { kind: 'lesson', id: runId(), section: SECTION_1.id, lesson: lesson.id };
      const asked = answerAll(run, [0]);
      store.record(COURSE, { type: 'end', run, result: 'completed' });
      expect(streak()).toMatchObject({ current: index + 1, todayDone: true, freezes: 2 });
      nextDay();
      // Yesterday's miss is due today.
      expect(dueQuestionIds(store.events(COURSE).filter((event) => event.type === 'answer'), store.today())).toContain(asked[0]);
    }

    // The checkpoint, failed first: three spelling questions missed.
    const checkpoint = SECTION_1.lessons[SECTION_1.lessons.length - 1];
    if (!checkpoint) throw new Error('no checkpoint');
    expect(nextLesson(store.events(COURSE), SECTION_1)).toBe(checkpoint.id);
    const first: Run = { kind: 'checkpoint', id: runId(), section: SECTION_1.id, lesson: checkpoint.id };
    const spelling = built(first).items.map((item, index) => (partOf(item.question.id) === 'spelling' ? index : -1)).filter((index) => index >= 0);
    answerAll(first, spelling.slice(0, 3));
    const failed = checkpointVerdict(checkpointScore(store.events(COURSE), first.id, partOf));
    expect(failed).toEqual({ complete: true, passed: false });
    store.record(COURSE, { type: 'end', run: first, result: 'failed' });
    expect(nextLesson(store.events(COURSE), SECTION_1)).toBe(checkpoint.id);
    expect(reviewOffered(store.events(COURSE), THEORY.sections)).toBe(false);
    expect(streak()).toMatchObject({ current: 9, todayDone: true });
    expect(mayTakeCheckpoint(store.events(COURSE), SECTION_1.id, checkpoint.id, store.today())).toBe(true);

    // Taken again right away, and passed.
    const second: Run = { kind: 'checkpoint', id: runId(), section: SECTION_1.id, lesson: checkpoint.id };
    answerAll(second);
    expect(checkpointVerdict(checkpointScore(store.events(COURSE), second.id, partOf))).toEqual({ complete: true, passed: true });
    store.record(COURSE, { type: 'end', run: second, result: 'passed' });
    expect(nextLesson(store.events(COURSE), SECTION_1)).toBeNull();
    expect(reviewOffered(store.events(COURSE), THEORY.sections)).toBe(true);
    expect(streak().current).toBe(9);
    await store.settled();

    // A reload in the middle changes nothing.
    store = await open();
    expect(streak().current).toBe(9);
    expect(nextLesson(store.events(COURSE), SECTION_1)).toBeNull();

    // A week of days after the section: a review lesson on each keeps the streak, with one day skipped.
    for (const offset of [1, 2, 3, 5, 6, 7]) {
      clock.now = Date.parse('2026-12-15T15:00:00Z') + offset * 24 * HOUR;
      const run: Run = { kind: 'review', id: runId() };
      expect(built(run).items).toHaveLength(10);
      answerAll(run);
      store.record(COURSE, { type: 'end', run, result: 'completed' });
    }
    expect(streak()).toMatchObject({ current: 15, freezes: 1, frozenDays: ['2026-12-19'], nextFreezeIn: 4, todayDone: true });
    await store.settled();
    expect(store.problem()).toBeNull();

    // The backup code carries all of it to a browser that has nothing.
    const elsewhere = origin();
    const restored = await open(elsewhere);
    expect(await restored.restore(await store.backupCode())).toMatchObject({ ok: true });
    expect(restored.events(COURSE)).toEqual(store.events(COURSE));
    expect(streakOn(restored.events(COURSE), restored.today())).toEqual(streak());
    expect(nextLesson(restored.events(COURSE), SECTION_1)).toBeNull();
  }, 30_000);
});
