import { describe, expect, it } from 'vitest';
import type { ProgressEvent, Run } from '../../src/core/events';
import type { QuestionId } from '../../src/core/question-id';
import { LONGEST, clockTime, statsOf, testEnd } from '../../src/lesson-end/stats';
import { answer as answered, day, end, runs } from '../support/log';

const q = (name: string): QuestionId => `v1:${name}`;
const answer = (run: Run, on: ReturnType<typeof day>, correct: boolean, name: string) => answered(run, on, correct, q(name));
const at = (event: ProgressEvent, seconds: number): ProgressEvent => ({ ...event, at: seconds * 1000 });
const start = (run: Run, ids: readonly string[], seconds: number): ProgressEvent => ({ id: `start-${run.id}`, day: day(0), at: seconds * 1000, type: 'start', run, questions: ids.map((id) => ({ id: q(id) })) });

describe("a finished lesson's numbers", () => {
  it('counts a question right when its first try was', () => {
    const run = runs.lesson('chord-1');
    const events = [start(run, ['a', 'b', 'c'], 0), at(answer(run, day(0), true, 'a'), 5), at(answer(run, day(0), false, 'b'), 10), at(answer(run, day(0), true, 'c'), 15), at(answer(run, day(0), true, 'b'), 20), at(end(run, day(0)), 21)];
    expect(statsOf(events, run.id)).toEqual({ passed: true, section: '1', lesson: 'chord-1', day: day(0), right: 2, total: 3, seconds: 21 });
  });

  it('counts a question missed twice once, and leaves out another sitting of the same lesson', () => {
    const [run, other] = [runs.lesson('chord-1'), runs.lesson('chord-1')];
    const events = [start(run, ['a', 'b'], 0), answer(other, day(0), false, 'b'), answer(run, day(0), false, 'a'), answer(run, day(0), true, 'b'), answer(run, day(0), false, 'a'), answer(run, day(0), true, 'a'), end(run, day(0))];
    expect(statsOf(events, run.id)).toMatchObject({ right: 1, total: 2 });
  });

  it("doesn't time a long gap, or lose time to a clock set back", () => {
    const run = runs.lesson('chord-1');
    const picked = [start(run, ['a', 'b'], 0), at(answer(run, day(0), true, 'a'), 30), at(answer(run, day(1), true, 'b'), 90_000), at(end(run, day(1)), 90_000)];
    expect(statsOf(picked, run.id)).toMatchObject({ seconds: 30 + LONGEST / 1000, day: day(1) });
    const back = [start(run, ['a', 'b'], 100), at(answer(run, day(0), true, 'a'), 130), at(answer(run, day(0), true, 'b'), 90), at(end(run, day(0)), 95)];
    expect(statsOf(back, run.id)?.seconds).toBe(40);
    // The saved log is in order of time, so a clock set back leaves the end ahead of the answers.
    expect(statsOf([...back].sort((a, b) => a.at - b.at), run.id)?.seconds).toBe(40);
  });

  it("leaves out the guess at a card's tune, which is saved after the checkpoint's end", () => {
    const run = runs.checkpoint();
    const events = [start(run, ['a'], 0), at(answer(run, day(0), true, 'a'), 5), at(end(run, day(0)), 5), at(answer(run, day(0), false, 'nameTune:amazing-grace'), 60)];
    expect(statsOf(events, run.id)).toMatchObject({ right: 1, total: 1, seconds: 5 });
  });

  it('is nothing for a sitting that was never finished, that was not a lesson, or that is not there', () => {
    const run = runs.lesson('chord-1');
    expect(statsOf([start(run, ['a'], 0), answer(run, day(0), true, 'a')], run.id)).toBeNull();
    for (const other of [runs.test(), runs.warmup()]) expect(statsOf([end(other, day(0))], other.id)).toBeNull();
    expect(statsOf([], '')).toBeNull();
  });

  it('for a mastery test, is only the day it ended on, which the streak page needs', () => {
    const test = runs.test();
    expect(testEnd([end(test, day(2), 'failed')], test.id)).toMatchObject({ passed: false, day: day(2), lesson: null });
    expect(testEnd([start(test, ['a'], 0)], test.id)).toBeNull();
    const lesson = runs.lesson('chord-1');
    expect(testEnd([end(lesson, day(0))], lesson.id)).toBeNull();
  });

  it('counts a review, which belongs to no section', () => {
    const run = runs.review();
    expect(statsOf([start(run, ['a', 'b'], 0), answer(run, day(0), true, 'a'), answer(run, day(0), false, 'b'), answer(run, day(0), true, 'b'), end(run, day(0))], run.id)).toMatchObject({ passed: true, section: null, lesson: null, right: 1, total: 2 });
  });

  it('counts a checkpoint the same way, and says whether it passed', () => {
    for (const result of ['passed', 'failed'] as const) {
      const run = runs.checkpoint();
      const events = [start(run, ['a', 'b'], 0), at(answer(run, day(0), true, 'a'), 5), at(answer(run, day(0), false, 'b'), 10), { ...at(end(run, day(0)), 11), result } as ProgressEvent];
      expect(statsOf(events, run.id)).toMatchObject({ passed: result === 'passed', lesson: 'checkpoint', right: 1, total: 2 });
    }
  });

  it('counts a practice lesson the same way, under no lesson of its own', () => {
    const run = runs.practice('2');
    const events = [start(run, ['a', 'b'], 0), at(answer(run, day(0), false, 'a'), 5), at(answer(run, day(0), true, 'b'), 8), at(answer(run, day(0), true, 'a'), 9), at(end(run, day(0)), 9)];
    expect(statsOf(events, run.id)).toEqual({ passed: true, section: '2', lesson: null, day: day(0), right: 1, total: 2, seconds: 9 });
  });

  it('writes time as a clock does', () => {
    expect([0, 9, 60, 125, 3600].map(clockTime)).toEqual(['0:00', '0:09', '1:00', '2:05', '60:00']);
  });
});


it('has no lesson stats for unknown run kinds', () => {
  for (const kind of ['toString', 'constructor', 'valueOf', 'hasOwnProperty', 'future']) {
    const run = { kind, id: 'unknown-run' } as Run;
    expect(statsOf([end(run, day(0))], run.id)).toBeNull();
  }
});
