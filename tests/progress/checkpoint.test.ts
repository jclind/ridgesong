import { describe, expect, it } from 'vitest';
import type { ProgressEvent, Run } from '../../src/core/events';
import type { QuestionId } from '../../src/core/question-id';
import { SECTION_1 } from '../../src/courses/theory';
import { buildLesson, isHeardId, isListening, reviewSchedule } from '../../src/engine';
import { POLICY, checkpointEnds, checkpointScore, checkpointVerdict, eventsForReview, lessonsDone, lostByEar, mayTakeCheckpoint, nextLesson, streakOn } from '../../src/progress';
import type { ProgressPolicy } from '../../src/progress';
import { answer, day, end, runs } from '../support/log';

const failedPolicy = (change: Partial<ProgressPolicy['failedCheckpoint']>): ProgressPolicy => ({ ...POLICY, failedCheckpoint: { ...POLICY.failedCheckpoint, ...change } });

/** Ten made-up questions: five to build, three by ear, two of the rest, as section 1's checkpoint mixes them. */
const BUILD = ['b1', 'b2', 'b3', 'b4', 'b5'].map((name): QuestionId => `v1:spellChord:C:${name}`);
const HEAR = ['h1', 'h2', 'h3'].map((name): QuestionId => `v1:hearNote:C:${name}`);
const OTHER = ['o1', 'o2'].map((name): QuestionId => `v1:nameNote:C:${name}`);
const TEN = [...BUILD, ...HEAR, ...OTHER];

/** A checkpoint run with every question answered, the ones in `missed` wrong. */
function taken(missed: readonly QuestionId[], run: Run = runs.checkpoint()): { run: Run; events: ProgressEvent[] } {
  return { run, events: TEN.map((id) => answer(run, day(0), !missed.includes(id), id)) };
}
const verdictFor = (missed: readonly QuestionId[]) => {
  const { run, events } = taken(missed);
  return checkpointVerdict(checkpointScore(events, run.id));
};

describe('a checkpoint passes at 8 right of 10, with no more than one missed by ear', () => {
  it('passes with everything right', () => {
    expect(verdictFor([])).toEqual({ complete: true, passed: true });
  });

  it('passes with any two missed, whichever two they are', () => {
    for (const a of TEN) for (const b of TEN) if (a !== b) expect(verdictFor([a, b]), `${a} and ${b}`).toEqual({ complete: true, passed: true });
  });

  it('fails with any three missed, whichever three they are', () => {
    TEN.forEach((a, i) => TEN.slice(i + 1).forEach((b, j) => TEN.slice(i + j + 2).forEach((c) => {
      expect(verdictFor([a, b, c]), `${a}, ${b} and ${c}`).toEqual({ complete: true, passed: false });
    })));
  });

  it('is not final, and not a pass, until all ten are answered', () => {
    const { run, events } = taken([]);
    expect(checkpointVerdict(checkpointScore(events.slice(0, 9), run.id))).toEqual({ complete: false, passed: false });
  });

  it('ends at the third miss, wherever it falls, and not a miss sooner', () => {
    const verdicts = (marks: string) => {
      const run = runs.checkpoint();
      const events = [...marks].map((mark, i) => answer(run, day(0), mark === '1', TEN[i] ?? 'v1:x'));
      return events.map((_, i) => checkpointVerdict(checkpointScore(events.slice(0, i + 1), run.id)));
    };
    const ends = { complete: true, passed: false };
    const open = { complete: false, passed: false };
    // Three in a row, three spread out, and the third on the last question with seven right.
    expect(verdicts('000')).toEqual([open, open, ends]);
    expect(verdicts('0110110').map((verdict) => verdict.complete)).toEqual([false, false, false, false, false, false, true]);
    expect(verdicts('1111111000').at(8)).toEqual(open);
    expect(verdicts('1111111000').at(9)).toEqual(ends);
    // Two misses and no third go all the way, and pass.
    expect(verdicts('0011111111').at(8)).toEqual(open);
    expect(verdicts('0011111111').at(9)).toEqual({ complete: true, passed: true });
  });

  it('does not pass on eight right before the tenth is asked', () => {
    const run = runs.checkpoint();
    const eight = TEN.slice(0, 8).map((id) => answer(run, day(0), true, id));
    expect(checkpointVerdict(checkpointScore(eight, run.id))).toEqual({ complete: false, passed: false });
  });

  it('counts each question once: a miss answered right later in the run is still a miss', () => {
    const missed = [...BUILD.slice(0, 2), ...HEAR.slice(0, 1)];
    const { run, events } = taken(missed);
    const again = missed.map((id) => answer(run, day(0), true, id));
    const score = checkpointScore([...events, ...again], run.id);
    expect(score).toEqual({ asked: 10, right: 7, earMissed: 0 });
    expect(checkpointVerdict(score).passed).toBe(false);
  });

  it('reads only its own run', () => {
    const first = taken(TEN);
    const second = taken([]);
    expect(checkpointScore([...first.events, ...second.events], second.run.id).right).toBe(10);
    expect(checkpointScore([...first.events, ...second.events], first.run.id).right).toBe(0);
  });

  it('counts a question this build has never heard of', () => {
    const run = runs.checkpoint();
    const events = [...TEN.slice(0, 9).map((id) => answer(run, day(0), true, id)), answer(run, day(0), true, 'v9:fromTheFuture:x')];
    expect(checkpointScore(events, run.id)).toEqual({ asked: 10, right: 10, earMissed: 0 });
  });

  it('takes the rule as data, so another section can ask for something else', () => {
    const { run, events } = taken(BUILD.slice(0, 2));
    const score = checkpointScore(events, run.id);
    expect(checkpointVerdict(score, { questions: 10, right: 8, earMisses: 1 }).passed).toBe(true);
    expect(checkpointVerdict(score, { questions: 10, right: 9, earMisses: 1 }).passed).toBe(false);
    expect(checkpointVerdict(score, { questions: 12, right: 8, earMisses: 1 })).toEqual({ complete: false, passed: false });
    expect(checkpointVerdict({ asked: 3, right: 1, earMissed: 0 }, { questions: 10, right: 9, earMisses: 1 })).toEqual({ complete: true, passed: false });
  });

  it("holds for section 1's real checkpoint: one miss by ear and one by sight pass, and two by ear don't", () => {
    const lesson = SECTION_1.lessons[SECTION_1.lessons.length - 1];
    if (!lesson) throw new Error('no lessons');
    for (const seed of ['a', 'b', 'c', 'd']) {
      const built = buildLesson(SECTION_1, lesson.id, [], day(0), seed);
      const run = runs.checkpoint(lesson.id, SECTION_1.id);
      const byEar = built.items.filter((item) => isListening(item.question)).map((item) => item.question.id);
      const bySight = built.items.filter((item) => !isListening(item.question)).map((item) => item.question.id);
      const taking = (missed: readonly string[]) => built.items.map((item) => answer(run, day(0), !missed.includes(item.question.id), item.question.id));
      expect(byEar).toHaveLength(5);
      expect(checkpointVerdict(checkpointScore(taking([byEar[0] ?? '', bySight[0] ?? '']), run.id, isHeardId))).toEqual({ complete: true, passed: true });
      expect(checkpointVerdict(checkpointScore(taking(bySight.slice(0, 2)), run.id, isHeardId))).toEqual({ complete: true, passed: true });
      const lost = checkpointScore(taking(byEar.slice(0, 2)), run.id, isHeardId);
      expect(lost).toEqual({ asked: 10, right: 8, earMissed: 2 });
      expect(checkpointVerdict(lost)).toEqual({ complete: true, passed: false });
      expect(lostByEar(lost)).toBe(true);
    }
  });

  it('ends at the second miss by ear, with every other answer right, and says the try was lost by ear', () => {
    const heard = (id: QuestionId) => HEAR.includes(id);
    const run = runs.checkpoint();
    // The two by ear come third and sixth. Everything else is right.
    const order = [BUILD[0], BUILD[1], HEAR[0], BUILD[2], BUILD[3], HEAR[1], BUILD[4], HEAR[2], OTHER[0], OTHER[1]].map((id) => id ?? 'v1:x');
    const events = order.map((id) => answer(run, day(0), id !== HEAR[0] && id !== HEAR[1], id));
    const verdicts = events.map((_, i) => checkpointVerdict(checkpointScore(events.slice(0, i + 1), run.id, heard)));
    expect(verdicts.map(({ complete }) => complete)).toEqual([false, false, false, false, false, true, true, true, true, true]);
    expect(verdicts.every(({ passed }) => !passed)).toBe(true);
    expect(lostByEar(checkpointScore(events.slice(0, 6), run.id, heard))).toBe(true);
    // One miss by ear is allowed, and a try lost on the count of rights was not lost by ear.
    const one = order.map((id) => answer(run, day(0), id !== HEAR[0], id));
    expect(checkpointVerdict(checkpointScore(one, run.id, heard))).toEqual({ complete: true, passed: true });
    const three = order.map((id) => answer(run, day(0), !BUILD.slice(0, 3).includes(id), id));
    expect(lostByEar(checkpointScore(three, run.id, heard))).toBe(false);
    // With nobody to say which questions are by ear, none is, and the count of rights alone decides.
    expect(checkpointVerdict(checkpointScore(events, run.id))).toEqual({ complete: true, passed: true });
  });

  it('leaves a result already saved alone, whatever the rule now says', () => {
    const section = { id: '1', lessons: [{ id: 'checkpoint' }] };
    // Failed under the older rule, with eight right. Passed under some other one, with seven.
    const failed = taken(HEAR.slice(0, 2));
    expect([...lessonsDone([...failed.events, end(failed.run, day(0), 'failed')], section)]).toEqual([]);
    const passed = taken(TEN.slice(0, 3));
    expect([...lessonsDone([...passed.events, end(passed.run, day(0), 'passed')], section)]).toEqual(['checkpoint']);
  });
});

describe('a failed checkpoint, by default', () => {
  const section = { id: '1', lessons: [{ id: 'move-to-g' }, { id: 'checkpoint' }] };
  const before = [end(runs.lesson('move-to-g'), day(0))];
  const failedRun = runs.checkpoint();
  const misses = [answer(failedRun, day(1), false, 'v1:spellChord:C:4'), answer(failedRun, day(1), false, 'v1:spellChord:C:5')];
  const failed = [...before, ...misses, end(failedRun, day(1), 'failed')];

  it('does not ink the ninth stop', () => {
    expect([...lessonsDone(failed, section)]).toEqual(['move-to-g']);
    expect(nextLesson(failed, section)).toBe('checkpoint');
  });

  it('inks it if the setting says so, and a pass always does', () => {
    expect(nextLesson(failed, section, failedPolicy({ inksStop: true }))).toBeNull();
    expect(nextLesson([...failed, end(runs.checkpoint(), day(1), 'passed')], section)).toBeNull();
  });

  it('can be taken again right away', () => {
    expect(mayTakeCheckpoint(failed, '1', 'checkpoint', day(1))).toBe(true);
  });

  it('waits for the next day if the setting says so', () => {
    const wait = failedPolicy({ retry: 'next-day' });
    expect(mayTakeCheckpoint(failed, '1', 'checkpoint', day(1), wait)).toBe(false);
    expect(mayTakeCheckpoint(failed, '1', 'checkpoint', day(2), wait)).toBe(true);
    expect(mayTakeCheckpoint(before, '1', 'checkpoint', day(1), wait)).toBe(true);
    // Another section's failure, or another checkpoint's, doesn't hold this one back.
    expect(mayTakeCheckpoint(failed, '2', 'checkpoint', day(1), wait)).toBe(true);
    expect(mayTakeCheckpoint(failed, '1', 'other-checkpoint', day(1), wait)).toBe(true);
    expect(checkpointEnds(failed, '1', 'checkpoint')).toHaveLength(1);
  });

  it('still counts as the day\'s lesson', () => {
    expect(streakOn(failed, day(1))).toMatchObject({ current: 2, todayDone: true });
    expect(streakOn(failed, day(1), failedPolicy({ countsAsDayLesson: false }))).toMatchObject({ current: 1, todayDone: false });
  });

  it('its misses go into tomorrow\'s review like any others', () => {
    const answers = eventsForReview(failed).filter((event) => event.type === 'answer');
    expect(reviewSchedule(answers, day(1)).map((item) => [item.questionId, item.dueDay])).toEqual([
      ['v1:spellChord:C:4', day(2)],
      ['v1:spellChord:C:5', day(2)],
    ]);
  });

  it('its misses stay out of review if the setting says so, and only a failed checkpoint\'s do', () => {
    const lessonRun = runs.lesson();
    const lessonMiss = answer(lessonRun, day(1), false, 'v1:spellChord:C:1');
    const passedRun = runs.checkpoint();
    const passedMiss = answer(passedRun, day(1), false, 'v1:spellChord:C:6m');
    const log = [...failed, lessonMiss, end(lessonRun, day(1)), passedMiss, end(passedRun, day(1), 'passed')];
    const kept = eventsForReview(log, failedPolicy({ missesGoToReview: false }));
    expect(kept.filter((event) => event.type === 'answer')).toEqual([lessonMiss, passedMiss]);
    // The run's end stays, so the streak and the path read the same either way.
    expect(kept.filter((event) => event.type === 'end')).toHaveLength(4);
    expect(eventsForReview(log)).toBe(log);
  });
});
