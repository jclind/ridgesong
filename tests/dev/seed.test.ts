import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/day';
import { STORAGE_KEY } from '../../src/core/storage';
import { THEORY } from '../../src/courses';
import { SECTION_1, SECTION_2, SECTION_3, SECTION_4 } from '../../src/courses/theory';
import { buildTest, dueQuestionIds, reviewKey } from '../../src/engine';
import { nextUp } from '../../src/lesson/next';
import { openRun } from '../../src/lesson/run';
import { POLICY, checkpointScore, checkpointVerdict, mastered, mayTakeCheckpoint, nextLesson, reviewOffered, streakOn, testStatus, testWaits, firstVisitOver, lessonsDone } from '../../src/progress';
import { createStore } from '../../src/store/store';
import { memoryBackend } from '../../src/dev/memory-backend';
import { firstVisit } from '../../src/first/place';
import { SEED_STATES, seed, seedNames } from '../../src/dev/seed';
import type { Seeded } from '../../src/dev/seed';

const ZONE = 'America/New_York';
/** Three in the afternoon in New York on 2026-12-08. */
const NOW = Date.parse('2026-12-08T20:00:00Z');
const TODAY = '2026-12-08';
const day = (count: number) => addDays(TODAY, count);
const make = (name: string, now = NOW) => seed(name, { course: THEORY, now, timeZone: ZONE });
const streak = (seeded: Seeded) => streakOn(seeded.events, seeded.today);
const next = (seeded: Seeded) => nextLesson(seeded.events, SECTION_1);
const lessons = SECTION_1.lessons.filter((lesson) => lesson.kind === 'lesson');
const checkpoint = SECTION_1.lessons[SECTION_1.lessons.length - 1]?.id ?? '';
/** The days it takes to play every section, a lesson or a checkpoint a day. */
const COURSE_DAYS = THEORY.sections.reduce((sum, section) => sum + section.lessons.length, 0);

describe('the seeded states', () => {
  it('fresh: nothing is saved', async () => {
    const seeded = await make('fresh');
    expect(seeded.text).toBeNull();
    expect(seeded.events).toEqual([]);
    expect(firstVisitOver(seeded.events)).toBe(false);
  });

  it('first-question, first-tune, first-card: a first visit left at each place', async () => {
    const { warmup } = THEORY;
    if (!warmup) throw new Error('the course has no first visit');
    for (const [name, page] of [['fresh', 'hello'], ['first-question', 'questions'], ['first-tune', 'tune'], ['first-card', 'card'], ['warmed-up', null]] as const) {
      const seeded = await make(name);
      expect(firstVisit(seeded.events, warmup).page, name).toBe(page);
      expect(firstVisitOver(seeded.events), name).toBe(page === null);
    }
  });

  it('played-before: a lesson done and no first visit, which counts as over', async () => {
    const seeded = await make('played-before');
    expect(seeded.events.some((event) => event.run.kind === 'warmup')).toBe(false);
    expect(firstVisitOver(seeded.events)).toBe(true);
    expect(next(seeded)).toBe(lessons[1]?.id);
  });

  it('warmed-up: the first visit is over, lesson 1 is next, and there is no streak', async () => {
    const seeded = await make('warmed-up');
    expect(firstVisitOver(seeded.events)).toBe(true);
    expect(next(seeded)).toBe(lessons[0]?.id);
    expect(streak(seeded)).toMatchObject({ current: 0, todayDone: false, freezes: 2 });
  });

  it('lesson-3-next: two lessons on the two days before today, and today still open', async () => {
    const seeded = await make('lesson-3-next');
    expect(next(seeded)).toBe(lessons[2]?.id);
    expect(streak(seeded)).toMatchObject({ current: 2, todayDone: false, freezes: 2 });
    expect(seeded.events.every((event) => event.day === day(-2) || event.day === day(-1))).toBe(true);
    // Yesterday's missed question is due today.
    expect(dueQuestionIds(seeded.events.filter((event) => event.type === 'answer'), seeded.today).length).toBeGreaterThan(0);
  });

  it('lesson-2-next, lesson-4-next, lesson-6-next, lesson-7-next: each lesson no other state stops before is next, with today still open', async () => {
    for (const number of [2, 4, 6, 7]) {
      const seeded = await make(`lesson-${number}-next`);
      expect(next(seeded), `lesson ${number}`).toBe(lessons[number - 1]?.id);
      expect(streak(seeded)).toMatchObject({ current: number - 1, todayDone: false });
    }
  });

  it('lesson-3-done: the third lesson was today', async () => {
    const seeded = await make('lesson-3-done');
    expect(next(seeded)).toBe(lessons[3]?.id);
    expect(streak(seeded)).toMatchObject({ current: 3, todayDone: true });
    expect(seeded.events[seeded.events.length - 1]?.day).toBe(TODAY);
  });

  it('lesson-3-open: the third lesson is four questions in, and its own address picks up at the fifth', async () => {
    const seeded = await make('lesson-3-open');
    expect(streak(seeded)).toMatchObject({ current: 2, todayDone: false });
    const up = nextUp(seeded.events, THEORY);
    expect(up).toMatchObject({ lesson: { id: lessons[2]?.id } });
    const opened = openRun(seeded.events, SECTION_1, lessons[2]?.id ?? '', seeded.events.at(-1)?.run.id ?? '', seeded.today);
    expect(opened).toMatchObject({ toSave: null, started: true, ended: false });
    expect([opened.items.length, opened.answers.size]).toEqual([10, 4]);
  });

  it('checkpoint-next: every lesson is done and the checkpoint is next', async () => {
    const seeded = await make('checkpoint-next');
    expect(lessonsDone(seeded.events, SECTION_1).size).toBe(lessons.length);
    expect(next(seeded)).toBe(checkpoint);
    expect(streak(seeded)).toMatchObject({ current: lessons.length, todayDone: false });
    expect(mayTakeCheckpoint(seeded.events, SECTION_1.id, checkpoint, seeded.today)).toBe(true);
  });

  it('checkpoint-last and checkpoint-edge: nine questions in and still open, a miss from passing and a miss from failing', async () => {
    for (const [name, right] of [['checkpoint-last', 8], ['checkpoint-edge', 7]] as const) {
      const seeded = await make(name);
      const start = seeded.events.find((event) => event.type === 'start' && event.run.kind === 'checkpoint');
      const run = start?.run.id ?? '';
      expect(next(seeded), name).toBe(checkpoint);
      expect(start?.type === 'start' && start.questions.length, name).toBe(10);
      const score = checkpointScore(seeded.events, run);
      expect(score, name).toEqual({ asked: 9, right, earMissed: 0 });
      expect(checkpointVerdict(score).complete, name).toBe(false);
      expect(checkpointVerdict({ asked: 10, right, earMissed: 0 }).passed, name).toBe(right === 8);
      expect(streak(seeded), name).toMatchObject({ current: lessons.length, todayDone: false });
      const section = SECTION_1.lessons.find((item) => item.id === checkpoint);
      expect(openRun(seeded.events, SECTION_1, section?.id ?? '', run, seeded.today).toSave, name).toBeNull();
    }
  });

  it('review-question: lesson 4 open on its fifth question, which comes back from an earlier lesson', async () => {
    const seeded = await make('review-question');
    const start = seeded.events.filter((event) => event.type === 'start').at(-1);
    const run = start?.run.id ?? '';
    expect(start?.run).toMatchObject({ kind: 'lesson', lesson: lessons[3]?.id });
    expect(start?.type === 'start' && start.questions.map(({ review }) => review === true)).toEqual([false, false, false, false, true, false, false, false, true, true]);
    expect(seeded.events.filter((event) => event.type === 'answer' && event.run.id === run)).toHaveLength(4);
  });

  it('review-lesson-next: the lesson the section keeps for review is next', async () => {
    const seeded = await make('review-lesson-next');
    expect(lessons.find((lesson) => lesson.id === next(seeded))?.review).toBe(true);
  });

  it('checkpoint-failed: still the next stop, open to another try, and today is kept', async () => {
    const seeded = await make('checkpoint-failed');
    expect(next(seeded)).toBe(checkpoint);
    expect(reviewOffered(seeded.events, THEORY.sections)).toBe(false);
    expect(mayTakeCheckpoint(seeded.events, SECTION_1.id, checkpoint, seeded.today)).toBe(true);
    expect(streak(seeded)).toMatchObject({ current: lessons.length + 1, todayDone: true });
    expect(seeded.events[seeded.events.length - 1]).toMatchObject({ type: 'end', result: 'failed', day: TODAY });
  });

  it('section-done: section 1 has no lesson left, and section 2 is next', async () => {
    const seeded = await make('section-done');
    expect(next(seeded)).toBeNull();
    expect(nextLesson(seeded.events, SECTION_2)).toBe(SECTION_2.lessons[0]?.id);
    expect(reviewOffered(seeded.events, THEORY.sections)).toBe(false);
    expect(streak(seeded)).toMatchObject({ current: lessons.length + 1, todayDone: true });
  });

  it('section-2-partway, and each lesson of sections 2 to 4 as the next one', async () => {
    const partway = await make('section-2-partway');
    expect(nextLesson(partway.events, SECTION_1)).toBeNull();
    expect(nextLesson(partway.events, SECTION_2)).toBe(SECTION_2.lessons[3]?.id);
    expect(streak(partway)).toMatchObject({ todayDone: true });
    for (const [number, section] of [[2, SECTION_2], [3, SECTION_3], [4, SECTION_4]] as const) {
      for (const lesson of [1, 4, 7]) {
        const seeded = await make(`section-${number}-lesson-${lesson}`);
        expect(nextLesson(seeded.events, section), `${number} ${lesson}`).toBe(section.lessons[lesson - 1]?.id);
        expect(streak(seeded), `${number} ${lesson}`).toMatchObject({ todayDone: false });
      }
    }
    expect(nextLesson((await make('section-3-lesson-1')).events, SECTION_2)).toBeNull();
  });

  it('read-chart, two-keys, four-chords, heard-change, earned-tune, tune-and-home, which-is-home: a lesson open on one kind of question', async () => {
    const opened = async (name: string) => {
      const seeded = await make(name);
      const start = seeded.events.filter((event) => event.type === 'start').at(-1);
      const answered = seeded.events.filter((event) => event.type === 'answer' && event.run.id === start?.run.id).length;
      return { run: start?.run, kinds: start?.type === 'start' ? start.questions.map(({ id }) => id.split(':')[1]) : [], ids: start?.type === 'start' ? start.questions.map(({ id }) => id) : [], answered };
    };
    // A lesson open on a chord to build in C and then in G, with nothing answered.
    const keys = await opened('two-keys');
    expect(keys.run).toMatchObject({ kind: 'lesson', section: SECTION_2.id, lesson: 'move-a-chart' });
    expect(keys.answered).toBe(0);
    expect(keys.ids[0]).toMatch(/^v1:transposeChord:C:G:/);
    // The same lesson one question in, on a chart to read in G, with a chart to move after it.
    const chart = await opened('read-chart');
    expect(chart.run).toMatchObject({ kind: 'lesson', section: SECTION_2.id, lesson: 'move-a-chart' });
    expect([chart.answered, ...chart.kinds.slice(1, 3)]).toEqual([1, 'readChart', 'moveChart']);
    // Four chords to name by ear, in C.
    const four = await opened('four-chords');
    expect(four.run).toMatchObject({ kind: 'lesson', section: SECTION_2.id, lesson: 'four-chords' });
    expect(four.answered).toBe(0);
    expect(four.ids[0]).toMatch(/^v1:pickChange:C:/);
    // A change with a chord left out, and then four chords to name.
    const heard = await opened('heard-change');
    expect(heard.run).toMatchObject({ kind: 'lesson', section: SECTION_2.id, lesson: 'tune-you-earned' });
    expect([heard.answered, ...heard.kinds.slice(2, 4)]).toEqual([2, 'fillChange', 'pickChange']);
    // The chord under a word of a tune that is on no card, and then a phrase whose ending is named.
    const lomond = await opened('tune-and-home');
    expect(lomond.run).toMatchObject({ kind: 'lesson', section: SECTION_3.id, lesson: 'under-a-tune' });
    expect([lomond.answered, ...lomond.kinds.slice(0, 2)]).toEqual([0, 'tuneChord', 'fillChange']);
    expect(lomond.ids[1]).toMatch(/^v1:fillChange:[CG]:(1-4-5|6m-4-5|6m-5-4)-(1|6m):3$/);
    expect(lomond.ids[0]).toMatch(/^v1:tuneChord:G:loch-lomond:/);
    // The chord under a word of section 1's tune.
    const tune = await opened('earned-tune');
    expect(tune.run).toMatchObject({ kind: 'lesson', section: SECTION_2.id, lesson: 'tune-you-earned' });
    expect(tune.answered).toBe(0);
    expect(tune.ids[0]).toMatch(/^v1:tuneChord:[CG]:amazing-grace:/);
    // Which ending is home.
    const home = await opened('which-is-home');
    expect(home.run).toMatchObject({ kind: 'lesson', section: SECTION_3.id, lesson: 'which-is-home' });
    expect([home.answered, home.kinds[0]]).toEqual([0, 'findHomeChord']);
  });

  it('section-2-checkpoint-next, section-2-last, section-2-done, and the same for sections 3 and 4', async () => {
    for (const [number, section] of [[2, SECTION_2], [3, SECTION_3], [4, SECTION_4]] as const) {
      const atCheckpoint = await make(`section-${number}-checkpoint-next`);
      expect(nextLesson(atCheckpoint.events, section)).toBe(section.lessons.at(-1)?.id);
      expect(streak(atCheckpoint)).toMatchObject({ todayDone: false });
      const last = await make(`section-${number}-last`);
      const run = last.events.filter((event) => event.type === 'start').at(-1)?.run;
      expect(run).toMatchObject({ kind: 'checkpoint', section: section.id });
      expect(checkpointScore(last.events, run?.id ?? '')).toEqual({ asked: 9, right: 8, earMissed: 0 });
      const finished = await make(`section-${number}-done`);
      expect(nextLesson(finished.events, section)).toBeNull();
      // The review is what there is to play only once the last section is done.
      expect(reviewOffered(finished.events, THEORY.sections)).toBe(section === THEORY.sections.at(-1));
    }
  });

  it('review-due: every section finished, the last one yesterday, with today still open', async () => {
    const seeded = await make('review-due');
    expect(reviewOffered(seeded.events, THEORY.sections)).toBe(true);
    expect(streak(seeded)).toMatchObject({ current: COURSE_DAYS, todayDone: false });
  });

  it('review-done: today is kept by a review lesson', async () => {
    const seeded = await make('review-done');
    expect(streak(seeded)).toMatchObject({ current: COURSE_DAYS + 1, todayDone: true });
    expect(seeded.events[seeded.events.length - 1]).toMatchObject({ type: 'end', run: { kind: 'review' }, day: TODAY });
  });

  it('freeze-used: one missed day, covered', async () => {
    const seeded = await make('freeze-used');
    expect(streak(seeded)).toMatchObject({ current: 3, freezes: 1, frozenDays: [day(-2)], todayDone: false });
  });

  it('freezes-gone: two missed days, each covered, and four days toward the next freeze', async () => {
    const seeded = await make('freezes-gone');
    expect(streak(seeded)).toMatchObject({ current: 5, freezes: 0, nextFreezeIn: 3, frozenDays: [day(-5), day(-3)], todayDone: true });
  });

  it('streak-lost: both freezes went and the streak ended', async () => {
    const seeded = await make('streak-lost');
    expect(streak(seeded)).toMatchObject({ current: 0, freezes: 0, best: 3, todayDone: false });
  });

  it('test-waiting: the section was finished yesterday, and its test opens in three days', async () => {
    const waiting = await make('test-waiting');
    expect(nextLesson(waiting.events, SECTION_1)).toBeNull();
    expect(testWaits(waiting.events, SECTION_1, waiting.today)).toBe(POLICY.test.opensAfterDays - 1);
    expect(testWaits(waiting.events, SECTION_1, day(3))).toBe(0);
  });

  it('test-ready, test-last, and test-edge: today\'s try not begun, on its last question, and one miss from failing', async () => {
    const ready = await make('test-ready');
    expect(testStatus(ready.events, SECTION_1.id, ready.today)).toEqual({ state: 'ready' });
    expect(nextLesson(ready.events, SECTION_1)).toBeNull();
    // It opens today, four days after the checkpoint, and a review lesson on each day between kept the streak whole.
    expect(testWaits(ready.events, SECTION_1, ready.today)).toBe(0);
    expect(testWaits(ready.events, SECTION_1, day(-1))).toBe(1);
    expect(streak(ready)).toMatchObject({ freezes: 2, todayDone: false });
    const last = await make('test-last');
    expect(testStatus(last.events, SECTION_1.id, last.today)).toMatchObject({ state: 'resume', try: { answered: POLICY.test.questions - 1, misses: 0 } });
    const edge = await make('test-edge');
    expect(testStatus(edge.events, SECTION_1.id, edge.today)).toMatchObject({ state: 'resume', try: { answered: 10, misses: POLICY.test.missesToFail - 1 } });
  });

  it('a seeded test asks what a real one does, and has its list saved', async () => {
    const { events } = await make('test-failed');
    const start = events.find((event) => event.type === 'start' && event.run.kind === 'test');
    expect(start?.type === 'start' ? start.questions.map(({ id }) => id) : []).toEqual(buildTest(SECTION_1, start?.run.id ?? '', POLICY.test.questions, POLICY.test.byEar).map(({ question }) => question.id));
  });

  it('test-open: today\'s try resumes at question six', async () => {
    const seeded = await make('test-open');
    expect(testStatus(seeded.events, SECTION_1.id, seeded.today)).toMatchObject({ state: 'resume', try: { answered: 5, misses: 0, verdict: 'open' } });
    expect(mastered(seeded.events, SECTION_1.id, seeded.today)).toBe(false);
  });

  it('test-failed: today\'s try is used', async () => {
    const seeded = await make('test-failed');
    expect(testStatus(seeded.events, SECTION_1.id, seeded.today)).toMatchObject({ state: 'used', try: { verdict: 'failed' } });
    expect(testStatus(seeded.events, SECTION_1.id, day(1))).toEqual({ state: 'ready' });
  });

  it('mastered: the card is mastered', async () => {
    const seeded = await make('mastered');
    expect(mastered(seeded.events, SECTION_1.id, seeded.today)).toBe(true);
  });

  it('section-4-test-ready: section 4 is finished and its mastery test opens today, with the streak whole', async () => {
    const ready = await make('section-4-test-ready');
    expect(nextLesson(ready.events, SECTION_4)).toBeNull();
    expect(testStatus(ready.events, SECTION_4.id, ready.today)).toEqual({ state: 'ready' });
    expect(testWaits(ready.events, SECTION_4, ready.today)).toBe(0);
    expect(testWaits(ready.events, SECTION_4, day(-1))).toBe(1);
    expect(streak(ready)).toMatchObject({ current: COURSE_DAYS + POLICY.test.opensAfterDays - 1, freezes: 2, todayDone: false });
  });

  it('chord-by-sight, section-4-chord-by-sight, section-4-loop-back: a lesson open on a chord shown on the keys, and on a missed loop that comes back as another', async () => {
    const opened = async (name: string) => {
      const seeded = await make(name);
      const start = seeded.events.filter((event) => event.type === 'start').at(-1);
      const answered = seeded.events.filter((event) => event.type === 'answer' && event.run.id === start?.run.id).length;
      return { seeded, run: start?.run, ids: start?.type === 'start' ? start.questions.map(({ id }) => id) : [], reviews: start?.type === 'start' ? start.questions.map(({ review }) => review === true) : [], answered };
    };
    const first = await opened('chord-by-sight');
    expect(first.run).toMatchObject({ kind: 'lesson', section: SECTION_1.id, lesson: 'five-chord' });
    expect([first.answered, first.ids[0]]).toEqual([0, 'v1:nameChord:C:5:see']);
    const fourth = await opened('section-4-chord-by-sight');
    expect(fourth.run).toMatchObject({ kind: 'lesson', section: SECTION_4.id, lesson: 'three-keys' });
    expect(fourth.answered).toBe(0);
    expect(fourth.ids[0]).toMatch(/^v1:nameChord:[CG]:(1|4|5|6m):see$/);
    const back = await opened('section-4-loop-back');
    expect(back.run).toMatchObject({ kind: 'lesson', section: SECTION_4.id, lesson: 'three-keys' });
    expect(back.answered).toBe(7);
    // The two loops missed in lesson 5, and what the review places hold: a loop of each kind, and neither the one that was missed.
    const missed = back.seeded.events.flatMap((event) => (event.type === 'answer' && !event.correct && event.day === day(-1) ? [event.questionId] : []));
    expect(missed.map((id) => id.split(':').slice(0, 3).join(':'))).toEqual(['v1:pickChange:D', 'v1:pickChange:D']);
    // Far more is due than a lesson has places for, and the two loops are the newest misses, so they come first.
    expect(dueQuestionIds(back.seeded.events.flatMap((event) => (event.type === 'answer' && event.run.id !== back.run?.id ? [event] : [])), back.seeded.today).length).toBeGreaterThan(50);
    expect(back.reviews.slice(7, 9)).toEqual([true, true]);
    const [whole, given] = [back.ids[7] ?? '', back.ids[8] ?? ''];
    expect(whole).toMatch(/^v1:pickChange:D:[0-9m-]+$/);
    expect(given).toMatch(/^v1:pickChange:D:[0-9m-]+:\d\.\d$/);
    expect(missed).not.toContain(whole);
    expect(missed).not.toContain(given);
  });

  it('miss-comes-first: lesson 7 is open on its first review place, which holds yesterday\'s miss ahead of what has waited longer', async () => {
    const seeded = await make('miss-comes-first');
    const start = seeded.events.filter((event) => event.type === 'start').at(-1);
    const list = start?.type === 'start' ? start.questions : [];
    const answered = seeded.events.filter((event) => event.type === 'answer' && event.run.id === start?.run.id).length;
    const misses = seeded.events.flatMap((event) => (event.type === 'answer' && !event.correct ? [{ id: event.questionId, day: event.day }] : []));
    expect(start?.run).toMatchObject({ kind: 'lesson', section: SECTION_1.id, lesson: 'charts-and-tunes' });
    expect(misses).toEqual([{ id: misses[0]?.id, day: day(-1) }]);
    expect(answered).toBe(5);
    // A chord heard is one thing to review, so it comes back as the same chord in another spacing.
    expect(misses[0]?.id).toMatch(/^v2:nameChord:C:(1|4|5):hear:/);
    expect(list[5]?.review).toBe(true);
    expect(reviewKey(list[5]?.id ?? '')).toBe(reviewKey(misses[0]?.id ?? ''));
    expect(list[5]?.id).not.toBe(misses[0]?.id);
    // More was due than a lesson has places for, and all of it had waited longer.
    const answers = seeded.events.flatMap((event) => (event.type === 'answer' && event.run.id !== start?.run.id ? [event] : []));
    const due = dueQuestionIds(answers, seeded.today);
    expect(due.length).toBeGreaterThan(3);
    expect(reviewKey(due[0] ?? '')).toBe(reviewKey(misses[0]?.id ?? ''));
  });

  it('year: a review lesson on each of 365 days after the section', async () => {
    const seeded = await make('year');
    expect(streak(seeded)).toMatchObject({ current: COURSE_DAYS + 365, todayDone: true, freezes: 2 });
    expect(seeded.events.length).toBeGreaterThan(4000);
    expect((seeded.text ?? '').length).toBeLessThan(1_000_000);
  }, 60_000);

  it('every state has a test here', () => {
    expect(seedNames()).toEqual(['fresh', 'first-question', 'first-tune', 'first-card', 'played-before', 'warmed-up', 'lesson-3-next', 'lesson-3-done', 'lesson-3-open', 'review-question', 'review-lesson-next', 'lesson-2-next', 'lesson-4-next', 'lesson-6-next', 'lesson-7-next', 'checkpoint-next', 'checkpoint-last', 'checkpoint-edge', 'checkpoint-failed', 'section-done', 'section-2-partway', ...[2, 3, 4].flatMap((section) => [1, 2, 3, 4, 5, 6, 7].map((lesson) => `section-${section}-lesson-${lesson}`)), 'two-keys', 'read-chart', 'four-chords', 'heard-change', 'earned-tune', 'tune-and-home', 'which-is-home', ...[2, 3, 4].flatMap((section) => ['checkpoint-next', 'last', 'done'].map((at) => `section-${section}-${at}`)), 'review-due', 'review-done', 'freeze-used', 'freezes-gone', 'streak-lost', 'test-waiting', 'test-ready', 'test-last', 'test-edge', 'test-open', 'test-failed', 'mastered', 'section-4-test-ready', 'chord-by-sight', 'section-4-chord-by-sight', 'section-4-loop-back', 'miss-comes-first', 'year']);
    for (const state of SEED_STATES) expect(state.about.length, state.name).toBeGreaterThan(10);
  });
});

describe('the seeder', () => {
  it('writes text the store opens as the same events', async () => {
    const seeded = await make('review-done');
    const store = await createStore({ backend: memoryBackend({ [STORAGE_KEY]: seeded.text ?? '' }), now: () => NOW, timeZone: ZONE, locks: null });
    expect(store.problem()).toBeNull();
    expect(store.today()).toBe(TODAY);
    expect(store.events(THEORY.id)).toEqual(seeded.events);
  });

  it('makes the same log twice for the same state and moment', async () => {
    const first = await make('checkpoint-failed');
    const second = await make('checkpoint-failed');
    expect(second.events).toEqual(first.events);
  });

  it('gives every event an ID that names its state and day, so two seeded logs share none', async () => {
    const one = await make('lesson-3-done');
    const other = await make('lesson-3-next');
    const ids = new Set(one.events.map((event) => event.id));
    expect(ids.size).toBe(one.events.length);
    expect(other.events.some((event) => ids.has(event.id))).toBe(false);
    expect(one.events[0]?.id.startsWith(`seed-lesson-3-done-${TODAY}-`)).toBe(true);
  });

  it('gives every event an ID the server takes, so a seeded log syncs like a played one', async () => {
    // The longest state's name, and one with many events. `firestore.rules` takes these letters, up to 48 of them.
    const longest = [...SEED_STATES].sort((a, b) => b.name.length - a.name.length)[0]?.name ?? '';
    for (const name of [longest, 'section-3-done', 'lesson-3-next']) {
      const seeded = await make(name);
      for (const event of seeded.events) expect(event.id, name).toMatch(/^[A-Za-z0-9_-]{1,48}$/);
    }
  });

  it('never dates an event after the moment it was asked for', async () => {
    for (const name of ['lesson-3-done', 'mastered']) {
      const seeded = await make(name);
      expect(Math.max(...seeded.events.map((event) => event.at)), name).toBeLessThanOrEqual(NOW);
    }
  });

  it('ends today even a few seconds after midnight', async () => {
    // Three seconds past midnight in New York.
    const justAfter = Date.parse('2026-12-08T05:00:03Z');
    const seeded = await make('lesson-3-done', justAfter);
    expect(seeded.today).toBe(TODAY);
    expect(streak(seeded)).toMatchObject({ current: 3, todayDone: true });
    // Ten answers, the missed one again, and the end.
    expect(seeded.events.filter((event) => event.day === TODAY).length).toBe(12);
  });

  it('keeps each day on its own date across a daylight saving change, late at night', async () => {
    // 23:30 in New York on 2026-11-03. Clocks went back on 2026-11-01.
    const late = Date.parse('2026-11-04T04:30:00Z');
    const seeded = await seed('checkpoint-next', { course: THEORY, now: late, timeZone: ZONE });
    expect(seeded.today).toBe('2026-11-03');
    expect(streakOn(seeded.events, seeded.today)).toMatchObject({ current: lessons.length, todayDone: false });
    expect(new Set(seeded.events.map((event) => event.day)).size).toBe(lessons.length);
  });

  it('brings a lesson\'s missed question back at the end, answered right, and leaves a checkpoint\'s alone', async () => {
    const seeded = await make('checkpoint-failed');
    const answersOf = (kind: string) => {
      const last = seeded.events.filter((event) => event.type === 'end' && event.run.kind === kind).pop();
      return seeded.events.filter((event) => event.type === 'answer' && event.run.id === last?.run.id);
    };
    const lesson = answersOf('lesson');
    expect(lesson).toHaveLength(11);
    expect(lesson[0]).toMatchObject({ correct: false });
    expect(lesson[10]).toMatchObject({ correct: true, questionId: lesson[0]?.type === 'answer' ? lesson[0].questionId : '' });
    // The checkpoint ended at its third miss.
    expect(answersOf('checkpoint').map((event) => event.type === 'answer' && event.correct)).toEqual([false, false, false]);
  });

  it('names the states when asked for one it does not have', async () => {
    await expect(make('nope')).rejects.toThrow(/fresh, first-question/);
  });
});
