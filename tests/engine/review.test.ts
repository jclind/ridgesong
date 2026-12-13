import { describe, expect, it } from 'vitest';
import { dayOf } from '../../src/core/day';
import type { LocalDate } from '../../src/core/day';
import type { ProgressEvent, Run } from '../../src/core/events';
import { REVIEW_DAYS, answersIn, createQuestion, dueQuestionIds, questionById, reviewSchedule } from '../../src/engine';
import type { ReviewAnswer } from '../../src/engine';

const answer = (questionId: string, correct: boolean, day: LocalDate): ReviewAnswer => ({ questionId, correct, day });
const standing = (answers: readonly ReviewAnswer[], today: LocalDate) => reviewSchedule(answers, today).map(({ questionId, box, dueDay }) => ({ questionId, box, dueDay }));

describe('the boxes', () => {
  it('are 1, 2, 4, 8, 16, 32, and 64 days', () => {
    expect(REVIEW_DAYS).toEqual([1, 2, 4, 8, 16, 32, 64]);
  });

  it('bring a miss back the next day and a first right answer in two days', () => {
    const history = [answer('miss', false, '2026-12-01'), answer('hit', true, '2026-12-01')];
    expect(standing(history, '2026-12-01')).toEqual([
      { questionId: 'miss', box: 0, dueDay: '2026-12-02' },
      { questionId: 'hit', box: 1, dueDay: '2026-12-03' },
    ]);
    expect(dueQuestionIds(history, '2026-12-01')).toEqual([]);
    expect(dueQuestionIds(history, '2026-12-02')).toEqual(['miss']);
    expect(dueQuestionIds(history, '2026-12-03')).toEqual(['miss', 'hit']);
    expect(dueQuestionIds(history, '2026-12-20')).toEqual(['miss', 'hit']);
  });

  it('move up on right days, stop at 64 days, and start over on a miss', () => {
    const history = [answer('q', false, '2026-01-01')];
    const rounds = [
      ['2026-01-02', 1, '2026-01-04'], ['2026-01-04', 2, '2026-01-08'],
      ['2026-01-08', 3, '2026-01-16'], ['2026-01-16', 4, '2026-02-01'],
      ['2026-02-01', 5, '2026-03-05'], ['2026-03-05', 6, '2026-05-08'],
      ['2026-05-08', 6, '2026-07-11'],
    ] as const;
    for (const [day, box, dueDay] of rounds) {
      history.push(answer('q', true, day));
      expect(standing(history, day)).toEqual([{ questionId: 'q', box, dueDay }]);
      expect(dueQuestionIds(history, day)).toEqual([]);
      expect(dueQuestionIds(history, dueDay)).toEqual(['q']);
    }
    history.push(answer('q', false, '2026-07-11'));
    expect(standing(history, '2026-07-11')).toEqual([{ questionId: 'q', box: 0, dueDay: '2026-07-12' }]);
    history.push(answer('q', true, '2026-07-12'));
    expect(standing(history, '2026-07-12')).toEqual([{ questionId: 'q', box: 1, dueDay: '2026-07-14' }]);
  });

  it('bring a question that is right every time it is due back on days 2, 6, 14, 30, 62, and then 126', () => {
    const history: ReviewAnswer[] = [];
    const due = [];
    for (const day of ['2026-01-01', '2026-01-03', '2026-01-07', '2026-01-15', '2026-01-31', '2026-03-04'] as const) {
      history.push(answer('q', true, day));
      due.push(standing(history, day)[0]?.dueDay);
    }
    expect(due).toEqual(['2026-01-03', '2026-01-07', '2026-01-15', '2026-01-31', '2026-03-04', '2026-05-07']);
  });
});

describe('the miss rule: a day counts as a miss if any answer that day was a miss', () => {
  it('a miss then a right answer the same day is due the next day', () => {
    const history = [answer('q', false, '2026-12-01'), answer('q', true, '2026-12-01')];
    expect(standing(history, '2026-12-01')).toEqual([{ questionId: 'q', box: 0, dueDay: '2026-12-02' }]);
    expect(dueQuestionIds(history, '2026-12-02')).toEqual(['q']);
  });

  it('a right answer then a miss in a later lesson that day is due the next day', () => {
    const lesson = (id: string): Run => ({ kind: 'lesson', id, section: 'c', lesson: id });
    const event = (run: Run, correct: boolean, at: number): ProgressEvent => ({ id: `${run.id}-${at}`, day: '2026-12-01', at, type: 'answer', run, questionId: 'v1:spellChord:C:5', correct });
    const log = [event(lesson('morning'), true, 1), event(lesson('evening'), false, 2), event(lesson('evening'), true, 3)];
    expect(dueQuestionIds(answersIn(log), '2026-12-02')).toEqual(['v1:spellChord:C:5']);
    expect(reviewSchedule(answersIn(log), '2026-12-01')[0]).toMatchObject({ box: 0, dueDay: '2026-12-02', missDays: 1 });
  });

  it('gives the same answer whatever order the day\'s answers arrive in', () => {
    const day = [answer('q', true, '2026-12-01'), answer('q', false, '2026-12-01'), answer('q', true, '2026-12-01')];
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 0, 2], [1, 2, 0]]) {
      expect(standing(order.map((index) => day[index] as ReviewAnswer), '2026-12-05')).toEqual([{ questionId: 'q', box: 0, dueDay: '2026-12-02' }]);
    }
  });

  it('a miss day resets a question that had climbed, even with a right answer after it', () => {
    const history = [answer('q', true, '2026-12-01'), answer('q', true, '2026-12-03'), answer('q', true, '2026-12-07'), answer('q', false, '2026-12-15'), answer('q', true, '2026-12-15')];
    expect(standing(history, '2026-12-14')).toEqual([{ questionId: 'q', box: 3, dueDay: '2026-12-15' }]);
    expect(standing(history, '2026-12-15')).toEqual([{ questionId: 'q', box: 0, dueDay: '2026-12-16' }]);
  });

  it('a day of only right answers moves a question up one box, however many times it was asked', () => {
    const history = [answer('q', true, '2026-12-01'), answer('q', true, '2026-12-01'), answer('q', true, '2026-12-01')];
    expect(standing(history, '2026-12-01')).toEqual([{ questionId: 'q', box: 1, dueDay: '2026-12-03' }]);
  });

  it('counts the miss days', () => {
    const history = [answer('q', false, '2026-12-01'), answer('q', false, '2026-12-01'), answer('q', true, '2026-12-02'), answer('q', false, '2026-12-04')];
    expect(reviewSchedule(history, '2026-12-04')[0]).toMatchObject({ missDays: 2, lastDay: '2026-12-04' });
  });
});

describe('days are the learner\'s local days, as stored on the answer', () => {
  it('schedules an evening answer from its local date, not the UTC date', () => {
    // 11:30 pm on March 8 in New York is already March 9 in UTC.
    const at = Date.parse('2026-03-09T03:30:00Z');
    const day = dayOf(at, null, 'America/New_York');
    expect(day).toBe('2026-03-08');
    expect(new Date(at).toISOString().slice(0, 10)).toBe('2026-03-09');
    const history = [answer('q', false, day)];
    expect(standing(history, '2026-03-08')).toEqual([{ questionId: 'q', box: 0, dueDay: '2026-03-09' }]);
    expect(dueQuestionIds(history, '2026-03-09')).toEqual(['q']);
  });

  it('schedules a morning answer east of UTC from its local date too', () => {
    // 8 am on March 9 in Auckland is still March 8 in UTC.
    const at = Date.parse('2026-03-08T19:00:00Z');
    const day = dayOf(at, null, 'Pacific/Auckland');
    expect(day).toBe('2026-03-09');
    expect(dueQuestionIds([answer('q', false, day)], '2026-03-09')).toEqual([]);
    expect(dueQuestionIds([answer('q', false, day)], '2026-03-10')).toEqual(['q']);
  });

  it('reads the stored day and never the clock time beside it', () => {
    const run: Run = { kind: 'lesson', id: 'r', section: 'c', lesson: 'l' };
    // The clock was set back: `at` says March 1, the stored day says March 8.
    const held: ProgressEvent = { id: 'e', day: '2026-03-08', at: Date.parse('2026-03-01T12:00:00Z'), type: 'answer', run, questionId: 'v1:findHome:C', correct: false };
    expect(reviewSchedule(answersIn([held]), '2026-03-08')[0]).toMatchObject({ lastDay: '2026-03-08', dueDay: '2026-03-09' });
  });

  it.each([
    ['2026-12-31', '2027-01-01'], ['2028-02-28', '2028-02-29'], ['2028-02-29', '2028-03-01'],
    ['2027-02-28', '2027-03-01'], ['2026-03-08', '2026-03-09'], ['2026-11-01', '2026-11-02'],
  ] as const)('the day after %s is %s', (day, dueDay) => {
    expect(reviewSchedule([answer('q', false, day)], day)[0]?.dueDay).toBe(dueDay);
  });
});

describe('replay', () => {
  it('takes answers in any order and does not change its input', () => {
    const history = Object.freeze([
      Object.freeze(answer('q', true, '2026-12-03')),
      Object.freeze(answer('q', false, '2026-12-01')),
      Object.freeze(answer('q', true, '2026-12-02')),
      Object.freeze(answer('q', true, '2026-12-04')),
    ]);
    expect(standing(history, '2026-12-04')).toEqual([{ questionId: 'q', box: 2, dueDay: '2026-12-08' }]);
    expect(history[0]?.day).toBe('2026-12-03');
  });

  it('leaves out answers dated after the day asked about', () => {
    const history = [answer('q', false, '2026-12-01'), answer('q', true, '2026-12-04'), answer('future', true, '2026-12-10')];
    expect(dueQuestionIds(history, '2026-12-03')).toEqual(['q']);
    expect(dueQuestionIds(history, '2026-12-04')).toEqual([]);
    expect(dueQuestionIds(history, '2026-12-06')).toEqual(['q']);
  });

  it('a right answer before the question is due changes nothing but the day it was last seen', () => {
    const history = [answer('q', true, '2026-12-01'), answer('q', true, '2026-12-02')];
    expect(standing(history, '2026-12-02')).toEqual([{ questionId: 'q', box: 1, dueDay: '2026-12-03' }]);
    expect(reviewSchedule(history, '2026-12-02')[0]?.lastDay).toBe('2026-12-02');
    // Right every day for four days, it has been due twice.
    const daily = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((day) => answer('q', true, day as LocalDate));
    expect(standing(daily, '2026-12-04')).toEqual([{ questionId: 'q', box: 2, dueDay: '2026-12-07' }]);
  });

  it('a miss before the question is due brings it back the next day', () => {
    const history = [answer('q', true, '2026-12-01'), answer('q', true, '2026-12-03'), answer('q', false, '2026-12-04')];
    expect(standing(history, '2026-12-04')).toEqual([{ questionId: 'q', box: 0, dueDay: '2026-12-05' }]);
  });

  it('sorts by due day, then by ID', () => {
    const history = [answer('z', false, '2026-12-01'), answer('a', false, '2026-12-01'), answer('m', true, '2026-12-01')];
    expect(dueQuestionIds(history, '2026-12-03')).toEqual(['a', 'z', 'm']);
  });

  it('has nothing due for a learner who has answered nothing, and can rebuild a due question', () => {
    expect(dueQuestionIds([], '2026-12-01')).toEqual([]);
    const question = createQuestion({ kind: 'spellChord', key: 'Bb', chord: '2m' });
    const ids = dueQuestionIds([answer(question.id, false, '2026-12-01')], '2026-12-02');
    expect(ids.map(questionById)).toEqual([question]);
  });

  it('counts an answer whatever kind of run it came from, a kind this build has never heard of included', () => {
    const odd = { kind: 'duel', id: 'r', rival: 'x' } as unknown as Run;
    const event: ProgressEvent = { id: 'e', day: '2026-12-01', at: 1, type: 'answer', run: odd, questionId: 'v1:findHome:C', correct: false };
    expect(dueQuestionIds(answersIn([event]), '2026-12-02')).toEqual(['v1:findHome:C']);
  });

  it('leaves run-end events out', () => {
    const run: Run = { kind: 'lesson', id: 'r', section: 'c', lesson: 'l' };
    const end: ProgressEvent = { id: 'e', day: '2026-12-01', at: 1, type: 'end', run, result: 'completed' };
    expect(answersIn([end])).toEqual([]);
  });

  it('skips an answer that is not laid out as one, as a restored backup might hold', () => {
    const junk = [
      { questionId: 'q', correct: 'yes', day: '2026-12-01' }, { questionId: 'q', correct: false, day: '2026-02-30' },
      { questionId: '', correct: false, day: '2026-12-01' }, { questionId: 7, correct: false, day: '2026-12-01' }, null,
    ] as unknown as ReviewAnswer[];
    expect(reviewSchedule(junk, '2026-12-05')).toEqual([]);
    expect(standing([...junk, answer('q', true, '2026-12-01')], '2026-12-05')).toEqual([{ questionId: 'q', box: 1, dueDay: '2026-12-03' }]);
  });

  it.each(['2026-02-30', '2026-13-01', '2026-2-01', 'invalid', ''])('refuses to answer for a day that is not a date: %j', (day) => {
    expect(() => dueQuestionIds([], day as LocalDate)).toThrow(RangeError);
  });
});
