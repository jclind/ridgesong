import { describe, expect, it } from 'vitest';
import type { ProgressEvent, Run } from '../../src/core/events';
import { POLICY, firstTries, runXp, totalXp } from '../../src/progress';
import { answer, day, end, runs } from '../support/log';

/** A run of `kind` on day 0 that saved `questions` and answered them in order, `true` for right. A question missed comes back right. */
function played(run: Run, firsts: readonly boolean[], result: 'completed' | 'passed' | 'failed' = 'completed'): ProgressEvent[] {
  const ids = firsts.map((_, i) => `v1:spellChord:C:${i + 1}` as const);
  const start: ProgressEvent = { ...end(run, day(0)), type: 'start', questions: ids.map((id) => ({ id })) } as unknown as ProgressEvent;
  const answers = firsts.flatMap((right, i) => (right ? [answer(run, day(0), true, ids[i])] : [answer(run, day(0), false, ids[i]), answer(run, day(0), true, ids[i])]));
  return [start, ...answers, end(run, day(0), result)];
}

describe('XP', () => {
  it('a lesson earns 10 for finishing and 1 for each question right the first time', () => {
    const run = runs.lesson();
    const xp = runXp(played(run, [true, false, true, true]), run.id);
    expect(xp?.parts).toEqual([
      { kind: 'done', xp: 10 },
      { kind: 'right', xp: 3 },
    ]);
    expect(xp).toMatchObject({ total: 13, right: 3, asked: 4 });
  });

  it('5 more when every question was right the first time', () => {
    const run = runs.lesson();
    expect(runXp(played(run, [true, true, true]), run.id)?.parts).toEqual([
      { kind: 'done', xp: 10 },
      { kind: 'right', xp: 3 },
      { kind: 'clean', xp: 5 },
    ]);
  });

  it('a review and a practice lesson earn as a lesson does', () => {
    for (const run of [runs.review(), runs.practice()]) expect(runXp(played(run, [true, true]), run.id)?.total, run.kind).toBe(17);
  });

  it('a passed checkpoint earns 25 for finishing, and its rights; a failed one earns nothing', () => {
    const passed = runs.checkpoint();
    expect(runXp(played(passed, [true, false, true], 'passed'), passed.id)?.total).toBe(27);
    const failed = runs.checkpoint();
    expect(runXp(played(failed, [false, false, false], 'failed'), failed.id)).toMatchObject({ parts: [], total: 0 });
  });

  it('a passed mastery test earns 50 alone, and the warm-up nothing', () => {
    const test = runs.test();
    expect(runXp(played(test, [true, true, false], 'passed'), test.id)?.parts).toEqual([{ kind: 'done', xp: 50 }]);
    const warmup = runs.warmup();
    expect(runXp(played(warmup, [true]), warmup.id)?.total).toBe(0);
  });

  it('a run that has not finished earns nothing yet', () => {
    const run = runs.lesson();
    expect(runXp(played(run, [true]).slice(0, -1), run.id)).toBeNull();
  });

  it('a part worth nothing is left out', () => {
    const run = runs.lesson();
    expect(runXp(played(run, [false, false]), run.id)?.parts).toEqual([{ kind: 'done', xp: 10 }]);
  });

  it('the total adds every finished run once, a run that ended in two tabs included', () => {
    const one = runs.lesson();
    const two = runs.checkpoint();
    const log = [...played(one, [true, true]), end(one, day(0)), ...played(two, [true, false], 'passed')];
    expect(totalXp(log)).toBe(17 + 26);
  });

  it('every amount is a setting', () => {
    const run = runs.lesson();
    const rule = { ...POLICY.xp, done: { ...POLICY.xp.done, lesson: 20 }, perRight: 2, clean: 0 };
    expect(runXp(played(run, [true, true]), run.id, rule)?.parts).toEqual([
      { kind: 'done', xp: 20 },
      { kind: 'right', xp: 4 },
    ]);
    expect(POLICY.xp).toEqual({
      done: { lesson: 10, review: 10, practice: 10, checkpoint: 25, test: 50, warmup: 0 },
      perRight: 1,
      countsRights: { lesson: true, review: true, practice: true, checkpoint: true, test: false, warmup: false },
      clean: 5,
    });
  });

  it('first tries count the saved list, and the answers where a run saved none', () => {
    const run = runs.lesson();
    const log = played(run, [true, false]);
    expect(firstTries(log, run.id)).toEqual({ asked: ['v1:spellChord:C:1', 'v1:spellChord:C:2'], right: 1 });
    expect(firstTries(log.slice(1), run.id).asked).toHaveLength(2);
  });
});


it('ignores unknown run kinds that name inherited properties', () => {
  for (const kind of ['toString', 'constructor', 'valueOf', 'hasOwnProperty', 'future']) {
    const run = { kind, id: 'unknown-run' } as Run;
    expect(runXp([end(run, day(0))], run.id)).toBeNull();
  }
});
