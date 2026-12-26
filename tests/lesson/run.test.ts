/**
 * A run's question list is saved once, when its first question shows, and a run that has
 * one asks it again whatever happens to the day, the clock, the log, or the build.
 */
import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/day';
import type { LocalDate } from '../../src/core/day';
import type { AnswerEvent, ListedQuestion, ProgressEvent, Run, RunStartEvent } from '../../src/core/events';
import type { QuestionId } from '../../src/core/question-id';
import { SECTION_1 } from '../../src/courses/theory';
import { buildLesson, sectionPool } from '../../src/engine';
import { openList, openRun } from '../../src/lesson/run';

const DAY: LocalDate = '2026-12-07';
const section = SECTION_1;
let made = 0;
const stamp = (on: LocalDate) => ({ id: `e${++made}`, day: on, at: Date.parse(`${on}T17:00:00Z`) + made });
const lessonRun = (id: string, lesson = 'five-chord'): Run => ({ kind: 'lesson', id, section: '1', lesson });
const answer = (run: Run, on: LocalDate, questionId: QuestionId, correct: boolean): AnswerEvent => ({ ...stamp(on), type: 'answer', run, questionId, correct });
const start = (run: Run, on: LocalDate, questions: readonly ListedQuestion[]): RunStartEvent => ({ ...stamp(on), type: 'start', run, questions });
const ids = (items: readonly { question: { id: string } }[]) => items.map((item) => item.question.id);

/** Every question of the section missed on a day, so that review is due the day after. */
const missedAll = (on: LocalDate): ProgressEvent[] => sectionPool(section).map((question) => answer(lessonRun(`old-${question.id}`, 'one-chord'), on, question.id, false));

describe('a run with no saved list', () => {
  it('builds its list from its ID and the log, and hands it over to be saved, choices and all', () => {
    const opened = openRun([], section, 'five-chord', 'run-a', DAY);
    expect(opened.items).toHaveLength(10);
    expect(opened.started).toBe(false);
    expect(opened.ended).toBe(false);
    expect(opened.toSave?.map((item) => item.id)).toEqual(ids(opened.items));
    for (const [index, item] of opened.items.entries()) {
      expect(opened.toSave?.[index]?.choices).toEqual(item.choices);
    }
    // The same as the engine builds for that run.
    expect(ids(opened.items)).toEqual(ids(buildLesson(section, 'five-chord', [], DAY, 'run-a').items));
  });

  it('builds a different list on a different day when review comes due, which is the gap the saved list closes', () => {
    const log = missedAll(DAY);
    const before = openRun(log, section, 'five-chord', 'run-b', DAY);
    const after = openRun(log, section, 'five-chord', 'run-b', addDays(DAY, 1));
    expect(ids(before.items)).not.toEqual(ids(after.items));
  });

  it('is not saved by a build that finds answers and no list: an older build started it', () => {
    const run = lessonRun('run-c');
    const opened = openRun([answer(run, DAY, 'v1:spellChord:C:5', true)], section, 'five-chord', 'run-c', DAY);
    expect(opened.started).toBe(true);
    expect(opened.answers).toEqual(new Map([['v1:spellChord:C:5', [true]]]));
  });
});

describe('a question that comes back from an earlier lesson', () => {
  it('is marked on the saved list, so a reload says so too', () => {
    const run = lessonRun('run-r');
    const log = missedAll(DAY);
    const next = addDays(DAY, 1);
    const opened = openRun(log, section, 'five-chord', 'run-r', next);
    const back = opened.items.map((item) => item.review);
    expect(back.filter(Boolean)).toHaveLength(3);
    expect(opened.toSave?.map((item) => item.review === true)).toEqual(back);
    const again = openRun([...log, start(run, next, opened.toSave ?? [])], section, 'five-chord', 'run-r', next);
    expect(again.items.map((item) => item.review)).toEqual(back);
  });
});

describe('a run with a saved list', () => {
  const run = lessonRun('run-s');
  const first = openRun(missedAll(DAY), section, 'five-chord', 'run-s', DAY);
  const saved = start(run, DAY, first.toSave ?? []);

  it('asks the saved list on a later day, when the same build would now build another', () => {
    const log = [...missedAll(DAY), saved];
    const later = openRun(log, section, 'five-chord', 'run-s', addDays(DAY, 1));
    const rebuilt = openRun(missedAll(DAY), section, 'five-chord', 'run-s', addDays(DAY, 1));
    expect(ids(later.items)).toEqual(ids(first.items));
    expect(ids(rebuilt.items)).not.toEqual(ids(first.items));
    expect(later.toSave).toBeNull();
    expect(later.started).toBe(true);
  });

  it('asks the saved list after the log has changed under it, such as a review answered in another tab', () => {
    const other = sectionPool(section).slice(0, 30).map((question) => answer(lessonRun('other-tab'), DAY, question.id, false));
    const later = openRun([...missedAll(DAY), saved, ...other], section, 'five-chord', 'run-s', DAY);
    expect(ids(later.items)).toEqual(ids(first.items));
  });

  it('keeps the tiles in the order first shown', () => {
    const shuffled: ListedQuestion[] = (first.toSave ?? []).map((item) => (item.choices ? { id: item.id, choices: [...item.choices].reverse() } : item));
    const later = openRun([start(run, DAY, shuffled)], section, 'five-chord', 'run-s', DAY);
    expect(later.items.map((item) => item.choices)).toEqual(shuffled.map((item) => item.choices));
  });

  it('hands back its answers by question, misses first, and says when it has ended', () => {
    const [q1, q2] = first.toSave ?? [];
    const a = q1?.id ?? ('v1:x' as QuestionId), b = q2?.id ?? ('v1:y' as QuestionId);
    const log: ProgressEvent[] = [saved, answer(run, DAY, a, true), answer(run, DAY, b, false), answer(run, DAY, b, true)];
    expect(openRun(log, section, 'five-chord', 'run-s', DAY).answers).toEqual(new Map([[a, [true]], [b, [false, true]]]));
    const ended = [...log, { ...stamp(DAY), type: 'end' as const, run, result: 'completed' as const }];
    expect(openRun(ended, section, 'five-chord', 'run-s', DAY).ended).toBe(true);
  });

  it('keeps each answer with its question when the device clock ran backward between them', () => {
    const [q1, q2] = first.toSave ?? [];
    const a = q1?.id ?? ('v1:x' as QuestionId), b = q2?.id ?? ('v1:y' as QuestionId);
    // Right on A, a miss on B, then the clock goes back an hour, then B again, right.
    const right = answer(run, DAY, a, true);
    const missed = { ...answer(run, DAY, b, false), at: right.at + 1000 };
    const again = { ...answer(run, DAY, b, true), at: right.at - 3_600_000 };
    // The merged log orders a day by the clock, so B's second try comes first of all.
    const log: ProgressEvent[] = [saved, again, right, missed];
    expect(openRun(log, section, 'five-chord', 'run-s', DAY).answers).toEqual(new Map([[a, [true]], [b, [false, true]]]));
  });

  it('builds the list again when this build cannot read one of the saved questions, and does not save over it', () => {
    const odd = start(run, DAY, [{ id: 'v9:somethingNew:X' as QuestionId }, ...(first.toSave ?? []).slice(1)]);
    const later = openRun([odd], section, 'five-chord', 'run-s', DAY);
    expect(later.items).toHaveLength(10);
    expect(later.toSave).toBeNull();
  });

  it('is read only for its own run', () => {
    const elsewhere = openRun([saved], section, 'five-chord', 'run-other', DAY);
    expect(elsewhere.toSave).not.toBeNull();
    expect(elsewhere.started).toBe(false);
  });
});


describe('saved choices', () => {
  for (const kind of ['lesson', 'checkpoint', 'test', 'practice', 'review'] as const) {
    it(`rebuilds unreadable choices for ${kind} without changing the start`, () => {
      const run: Run = { kind, id: 'saved-run', section: section.id, lesson: 'one-chord' };
      const fallback = openRun([], section, 'five-chord', run.id, DAY).items;
      for (const listed of [
        { id: 'v1:nameChord:C:1:hear', choices: ['not-a-chord'] },
        { id: 'v1:nameChord:C:1:hear', choices: ['4', '5'] },
        { id: 'v1:nameNote:C:1', choices: ['1', '99'] },
        { id: 'v1:moveChart:C:G:1-4-5-1', choices: ['"'] },
      ] as const) {
        const saved = start(run, DAY, [listed]);
        const before = JSON.stringify(saved);
        const opened = openList([saved], run.id, () => fallback);
        expect(opened.items).toEqual(fallback);
        expect(opened.toSave).toBeNull();
        expect(JSON.stringify(saved)).toBe(before);
      }
    });
  }
});
