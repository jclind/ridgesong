/**
 * The order what is due is taken in: a family whose last answer was a miss first, the newest
 * miss first, and then the rest, the longest overdue first. In a lesson's review places and in
 * the daily review alike.
 */
import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/day';
import type { LocalDate } from '../../src/core/day';
import { THEORY } from '../../src/courses';
import { buildDailyReview, buildLesson, dueInTurn, dueQuestionIds, endedOnMiss, reviewSchedule, sectionsBefore } from '../../src/engine';
import type { ReviewAnswer } from '../../src/engine';

const TODAY: LocalDate = '2026-12-24';
const day = (back: number) => addDays(TODAY, -back);
const right = (questionId: string, back: number): ReviewAnswer => ({ questionId, correct: true, day: day(back) });
const miss = (questionId: string, back: number): ReviewAnswer => ({ questionId, correct: false, day: day(back) });
const inTurn = (answers: readonly ReviewAnswer[]) => dueInTurn(reviewSchedule(answers, TODAY), TODAY).map(({ family }) => family);

describe('what is due, in the order to take it', () => {
  // Right on its first day, a question is due two days on. These have waited since then.
  const waiting = [right('v1:spellChord:C:1', 20), right('v1:findNote:C:2', 15), right('v1:nameChord:C:5:see', 10)];

  it('is the longest overdue first when nothing was missed last, as it always was', () => {
    expect(inTurn(waiting)).toEqual(['v1:spellChord:C:1', 'v1:findNote:C:2', 'v1:nameChord:C:5:see']);
    expect(dueQuestionIds(waiting, TODAY)).toEqual(['v1:spellChord:C:1', 'v1:findNote:C:2', 'v1:nameChord:C:5:see']);
  });

  it('has a question missed yesterday first, however long the rest have waited', () => {
    expect(inTurn([...waiting, miss('v1:spellChord:C:4', 1)])).toEqual(['v1:spellChord:C:4', 'v1:spellChord:C:1', 'v1:findNote:C:2', 'v1:nameChord:C:5:see']);
  });

  it('has the newest miss first among the misses', () => {
    expect(inTurn([...waiting, miss('v1:findNote:C:7', 6), miss('v1:spellChord:C:4', 1), miss('v1:spellChord:C:5', 3)])).toEqual(['v1:spellChord:C:4', 'v1:spellChord:C:5', 'v1:findNote:C:7', 'v1:spellChord:C:1', 'v1:findNote:C:2', 'v1:nameChord:C:5:see']);
  });

  it('counts a question missed and then put right at the end of the same lesson as missed, since that day had a miss', () => {
    const schedule = reviewSchedule([miss('v1:spellChord:C:4', 1), right('v1:spellChord:C:4', 1)], TODAY);
    expect(schedule.map(endedOnMiss)).toEqual([true]);
    expect(inTurn([...waiting, miss('v1:spellChord:C:4', 1), right('v1:spellChord:C:4', 1)])[0]).toBe('v1:spellChord:C:4');
  });

  it('no longer counts one that was answered right on a later day, which waits its turn by its due day', () => {
    // Missed three days ago, right two days ago when it was due: in the two-day box, due today, behind what has waited longer.
    const righted = [miss('v1:spellChord:C:4', 3), right('v1:spellChord:C:4', 2)];
    expect(reviewSchedule(righted, TODAY).map(endedOnMiss)).toEqual([false]);
    expect(inTurn([...waiting, ...righted])).toEqual(['v1:spellChord:C:1', 'v1:findNote:C:2', 'v1:nameChord:C:5:see', 'v1:spellChord:C:4']);
  });

  it('leaves out what is not due yet, missed or not', () => {
    expect(inTurn([right('v1:spellChord:C:1', 1), miss('v1:spellChord:C:4', 0)])).toEqual([]);
  });
});

describe('a lesson and the daily review take it in that order', () => {
  const [first, second, third] = THEORY.sections;
  if (!first || !second || !third) throw new Error('the course has fewer than three sections');
  /** Twelve of section 1's questions by sight, each right once and due long ago. */
  const waiting = ['v1:spellChord:C:1', 'v1:spellChord:C:5', 'v1:nameChord:C:1:see', 'v1:nameChord:C:5:see', 'v1:findNote:C:2', 'v1:findNote:C:3', 'v1:findNote:C:6', 'v1:findNote:C:7', 'v1:nameNote:C:2', 'v1:nameNote:C:3', 'v1:nameNote:C:6', 'v1:nameNote:C:7'].map((id, index) => right(id, 30 - index));
  const reviews = (items: readonly { readonly question: { readonly id: string }; readonly review: boolean }[]) => items.filter(({ review }) => review).map(({ question }) => question.id);

  it('in section 1: yesterday\'s miss is in the first review place, where oldest first would have left it out', () => {
    const history = [...waiting, miss('v1:spellChord:C:4', 1)];
    for (const seed of ['a', 'b', 'c']) expect(reviews(buildLesson(first, 'low-note', history, TODAY, seed).items)[0], seed).toBe('v1:spellChord:C:4');
  });

  it('in a later section too, for a miss from an earlier one', () => {
    const history = [...waiting, miss('v1:spellChord:C:4', 1)];
    for (const [section, lesson] of [[second, 'move-a-chart'], [third, 'loops']] as const) {
      expect(reviews(buildLesson(section, lesson, history, TODAY, 'a', sectionsBefore(THEORY, section)).items)[0], lesson).toBe('v1:spellChord:C:4');
    }
  });

  it('in the daily review: the miss is in it, though more had waited longer than it has places', () => {
    const built = buildDailyReview(third, [...waiting, miss('v1:spellChord:C:4', 1)], TODAY, 'a', sectionsBefore(THEORY, third));
    expect(reviews(built.items)).toContain('v1:spellChord:C:4');
    expect(reviews(built.items)).toHaveLength(9);
  });

  it('with nothing missed, a lesson\'s reviews are the three that have waited longest, as before', () => {
    expect(reviews(buildLesson(first, 'low-note', waiting, TODAY, 'a').items).sort()).toEqual(['v1:nameChord:C:1:see', 'v1:spellChord:C:1', 'v1:spellChord:C:5']);
  });
});
