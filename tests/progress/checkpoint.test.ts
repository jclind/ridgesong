import { describe, expect, it } from 'vitest';
import type { ProgressEvent, Run } from '../../src/core/events';
import type { QuestionId, SkillOf } from '../../src/core/question-id';
import { SECTION_1 } from '../../src/courses/theory';
import { buildLesson, checkpointPartOf, reviewSchedule } from '../../src/engine';
import { POLICY, checkpointEnds, checkpointScore, checkpointVerdict, eventsForReview, lessonsDone, mayTakeCheckpoint, missesReturn, nextLesson, streakOn } from '../../src/progress';
import type { ProgressPolicy } from '../../src/progress';
import { answer, day, end, runs } from '../support/log';

const failedPolicy = (change: Partial<ProgressPolicy['failedCheckpoint']>): ProgressPolicy => ({ ...POLICY, failedCheckpoint: { ...POLICY.failedCheckpoint, ...change } });

/** Ten made-up questions: five spelling, three listening, two of the rest, as J13 counts them. */
const SPELLING = ['s1', 's2', 's3', 's4', 's5'].map((name): QuestionId => `v1:spellChord:C:${name}`);
const LISTENING = ['l1', 'l2', 'l3'].map((name): QuestionId => `v1:hearNote:C:${name}`);
const OTHER = ['o1', 'o2'].map((name): QuestionId => `v1:nameNote:C:${name}`);
const TEN = [...SPELLING, ...LISTENING, ...OTHER];
const partOf: SkillOf = (id) => (SPELLING.includes(id) ? 'spelling' : LISTENING.includes(id) ? 'listening' : OTHER.includes(id) ? 'namingOrTransfer' : null);

/** A checkpoint run with every question answered, the ones in `missed` wrong. */
function taken(missed: readonly QuestionId[], run: Run = runs.checkpoint()): { run: Run; events: ProgressEvent[] } {
  return { run, events: TEN.map((id) => answer(run, day(0), !missed.includes(id), id)) };
}
const verdictFor = (missed: readonly QuestionId[]) => {
  const { run, events } = taken(missed);
  return checkpointVerdict(checkpointScore(events, run.id, partOf));
};
const pick = (from: readonly QuestionId[], count: number) => from.slice(0, count);

describe('J13 decides a pass: 8 of 10, with 4 of 5 spelling and 2 of 3 listening', () => {
  it('passes with everything right', () => {
    expect(verdictFor([])).toEqual({ complete: true, passed: true });
  });

  it('passes at exactly the line: 8 right, 4 of 5 spelling, 2 of 3 listening', () => {
    expect(verdictFor([...pick(SPELLING, 1), ...pick(LISTENING, 1)])).toEqual({ complete: true, passed: true });
  });

  it('fails at 7 of 10, however the misses fall', () => {
    expect(verdictFor([...pick(SPELLING, 1), ...pick(LISTENING, 1), ...pick(OTHER, 1)]).passed).toBe(false);
  });

  it('fails at 8 of 10 with only 3 of 5 spelling', () => {
    expect(verdictFor(pick(SPELLING, 2)).passed).toBe(false);
  });

  it('fails at 8 of 10 with only 1 of 3 listening', () => {
    expect(verdictFor(pick(LISTENING, 2)).passed).toBe(false);
  });

  it('passes at 8 of 10 when both misses are in the part with no floor', () => {
    expect(verdictFor(OTHER).passed).toBe(true);
  });

  it('is not final, and not a pass, until all ten are answered', () => {
    const { run, events } = taken([]);
    const nine = events.slice(0, 9);
    expect(checkpointVerdict(checkpointScore(nine, run.id, partOf))).toEqual({ complete: false, passed: false });
  });

  it('counts each question once: a miss that comes back and is answered right is still a miss', () => {
    const { run, events } = taken(pick(SPELLING, 2));
    const again = pick(SPELLING, 2).map((id) => answer(run, day(0), true, id));
    const score = checkpointScore([...events, ...again], run.id, partOf);
    expect(score).toEqual({ asked: 10, right: 8, parts: { spelling: { asked: 5, right: 3 }, listening: { asked: 3, right: 3 }, namingOrTransfer: { asked: 2, right: 2 } } });
    expect(checkpointVerdict(score).passed).toBe(false);
  });

  it('reads only its own run', () => {
    const first = taken(TEN);
    const second = taken([]);
    expect(checkpointScore([...first.events, ...second.events], second.run.id, partOf).right).toBe(10);
    expect(checkpointScore([...first.events, ...second.events], first.run.id, partOf).right).toBe(0);
  });

  it('counts a question no part claims toward the total and toward no part', () => {
    const run = runs.checkpoint();
    const events = [...TEN.slice(0, 9).map((id) => answer(run, day(0), true, id)), answer(run, day(0), true, 'v9:fromTheFuture:x')];
    const score = checkpointScore(events, run.id, partOf);
    expect(score.asked).toBe(10);
    expect(score.parts.namingOrTransfer).toEqual({ asked: 1, right: 1 });
    expect(checkpointVerdict(score).passed).toBe(true);
  });

  it('takes the rule as data, so another section can ask for something else', () => {
    const { run, events } = taken(pick(SPELLING, 2));
    const score = checkpointScore(events, run.id, partOf);
    expect(checkpointVerdict(score, { questions: 10, right: 8, parts: {} }).passed).toBe(true);
    expect(checkpointVerdict(score, { questions: 10, right: 9, parts: {} }).passed).toBe(false);
    expect(checkpointVerdict(score, { questions: 10, right: 5, parts: { namingOrTransfer: 3 } }).passed).toBe(false);
    expect(checkpointVerdict(score, { questions: 12, right: 8, parts: {} })).toEqual({ complete: false, passed: false });
  });

  it('holds for section 1\'s real checkpoint, sorted by the engine', () => {
    const lesson = SECTION_1.lessons[SECTION_1.lessons.length - 1];
    if (!lesson) throw new Error('no lessons');
    const sorter = checkpointPartOf(SECTION_1.key);
    for (const seed of ['a', 'b', 'c', 'd']) {
      const built = buildLesson(SECTION_1, lesson.id, [], day(0), seed);
      const run = runs.checkpoint(lesson.id, SECTION_1.id);
      const right = built.items.map((item) => answer(run, day(0), true, item.question.id));
      const score = checkpointScore(right, run.id, sorter);
      expect(score.parts).toEqual({ spelling: { asked: 5, right: 5 }, listening: { asked: 3, right: 3 }, namingOrTransfer: { asked: 2, right: 2 } });
      expect(checkpointVerdict(score)).toEqual({ complete: true, passed: true });
      // Miss two listening questions: 8 of 10 and still a fail.
      const listening = built.items.filter((item) => sorter(item.question.id) === 'listening').slice(0, 2).map((item) => item.question.id);
      const twoMissed = built.items.map((item) => answer(run, day(0), !listening.includes(item.question.id), item.question.id));
      expect(checkpointVerdict(checkpointScore(twoMissed, run.id, sorter)).passed).toBe(false);
    }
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

  it('does not bring its misses back at the end, though a passed one does, as a lesson does', () => {
    expect(missesReturn(false)).toBe(false);
    expect(missesReturn(true)).toBe(true);
    expect(missesReturn(false, failedPolicy({ missesReturnAtEnd: true }))).toBe(true);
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
