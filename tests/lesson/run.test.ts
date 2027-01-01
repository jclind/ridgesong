/**
 * A run's question list is saved once, when its first question shows, and a run that has
 * one asks it again whatever happens to the day, the clock, the log, or the build.
 */
import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/day';
import type { LocalDate } from '../../src/core/day';
import type { AnswerEvent, ListedQuestion, ProgressEvent, Run, RunStartEvent } from '../../src/core/events';
import type { QuestionId } from '../../src/core/question-id';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { choicesFor } from '../../src/engine/lesson';
import { seededRandom } from '../../src/engine/random';
import { ALL_KEYS, DEGREES, answerMode, buildLesson, createQuestion, diatonicChords, sectionPool } from '../../src/engine';
import { askFor } from '../../src/lesson/asks';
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
    expect(opened.items).toHaveLength(15);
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
    expect(later.items).toHaveLength(15);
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


describe('saved lists the screen can draw', () => {
  const fallback = openRun([], section, 'five-chord', 'fallback', DAY).items;
  for (const kind of ['lesson', 'checkpoint', 'test', 'practice', 'review'] as const) {
    it(`rebuilds compared chords with seventh choices in a ${kind}`, () => {
      const run: Run = { kind, id: 'saved', section: section.id, lesson: 'one-chord' };
      const saved = start(run, DAY, [{ id: 'v1:nameChord:C:1:compare', choices: ['1', '5-7'] }]);
      expect(openList([saved], run.id, () => fallback).items).toBe(fallback);
    });
    it(`rebuilds incomplete or repeated tiles in a ${kind}`, () => {
      const run: Run = { kind, id: 'saved', section: section.id, lesson: 'one-chord' };
      for (const listed of [
        { id: 'v1:nameChord:C:1:hear', choices: ['1'] },
        { id: 'v1:nameChord:C:1:hear', choices: Array(5000).fill('1') },
        { id: 'v1:findHomeChord:C:1-4-5:1', choices: ['1', '1'] },
        { id: 'v1:findHomeChord:C:1-4-5:1', choices: ['1'] },
        { id: 'v1:feelChord:C:5', choices: ['moving', 'sad'] },
      ] satisfies ListedQuestion[]) {
        expect(openList([start(run, DAY, [listed])], run.id, () => fallback).items, listed.id).toBe(fallback);
      }
    });
    it(`draws every accepted tile for a ${kind}`, () => {
      const run: Run = { kind, id: 'saved', section: section.id, lesson: 'one-chord' };
      const listed: ListedQuestion = { id: 'v1:nameChord:C:1:compare', choices: ['1', '4', '5'] };
      const opened = openList([start(run, DAY, [listed])], run.id, () => fallback);
      expect(opened.items[0]?.choices).toEqual(listed.choices);
      expect(() => opened.items.map((item) => askFor(item))).not.toThrow();
    });
  }
});

it('rebuilds a saved seventh chord shown by a screen that draws rooted triads', () => {
  const run = lessonRun('shown-seventh');
  const fallback = openRun([], section, 'five-chord', run.id, DAY).items;
  const saved = start(run, DAY, [{ id: 'v1:nameChord:C:5-7:see', choices: ['1', '5-7'] }]);
  expect(openList([saved], run.id, () => fallback).items).toBe(fallback);
});


it('keeps every built course list drawable after it is saved', () => {
  for (const section of THEORY.sections) for (const lesson of section.lessons) {
    const run: Run = { kind: 'lesson', id: `saved-${lesson.id}`, section: section.id, lesson: lesson.id };
    const first = openRun([], section, lesson.id, run.id, DAY);
    const opened = openRun([start(run, DAY, first.toSave ?? [])], section, lesson.id, run.id, DAY);
    expect(opened.items.map((item) => item.question.id)).toEqual(first.items.map((item) => item.question.id));
    expect(() => opened.items.map((item) => askFor(item, { section, course: THEORY }))).not.toThrow();
  }
});

it('checks each legal chord and degree tile in every key and presentation', () => {
  const run = lessonRun('all-tiles');
  const fallback = openRun([], section, 'five-chord', run.id, DAY).items;
  for (const key of ALL_KEYS) {
    const triads = diatonicChords(key).map((chord) => chord.number);
    const chords = [...triads, ...diatonicChords(key, 4).map((chord) => chord.number)];
    const questions = [
      ...(['see', 'hear', 'compare'] as const).flatMap((presentation) => triads.map((chord) => createQuestion({ kind: 'nameChord', key, chord, presentation }))),
      ...DEGREES.flatMap((degree) => [
        createQuestion({ kind: 'nameNote', key, degree }),
        createQuestion({ kind: 'hearNote', key, degree }),
        createQuestion({ kind: 'hearNote', key, degree, presentation: 'compare' }),
      ]),
      ...triads.map((chord) => createQuestion({ kind: 'hearBass', key, chord })),
    ];
    for (const question of questions) {
      const candidates = question.kind === 'nameChord' ? chords : DEGREES.map(String);
      for (const tile of [...candidates, 'bad']) {
        const choices = [...new Set([question.answer as string, tile])];
        const opened = openList([start(run, DAY, [{ id: question.id, choices }])], run.id, () => fallback);
        const valid = choices.length >= 2 && tile !== 'bad' && !(question.kind === 'nameChord' && question.presentation === 'compare' && !triads.includes(tile as typeof triads[number]));
        expect(opened.items === fallback, `${question.id}: ${tile}`).toBe(!valid);
        if (valid) for (const item of opened.items) expect(() => askFor(item)).not.toThrow();
      }
      expect(answerMode(question)).toBe('label');
    }
  }
});


it('checks all tile modes in the course, including charts, changes, tunes, and endings', () => {
  const fallback = openRun([], section, 'five-chord', 'fallback', DAY).items;
  const covered = new Set<string>();
  for (const section of THEORY.sections) for (const question of sectionPool(section)) {
    covered.add(question.kind);
    const choices = choicesFor(section, Infinity, question, seededRandom(question.id));
    const run = lessonRun(`pool-${question.id}`);
    const listed: ListedQuestion = { id: question.id, ...(choices ? { choices } : {}) };
    const opened = openList([start(run, DAY, [listed])], run.id, () => fallback);
    expect(opened.items === fallback, question.id).toBe(false);
    expect(() => opened.items.map((item) => askFor(item, { section, course: THEORY }))).not.toThrow();
    const badLists: ListedQuestion[] = choices ? [
      { id: question.id, choices: [] },
      { id: question.id, choices: choices.slice(0, 1) },
      { id: question.id, choices: [...choices, ...choices] },
      { id: question.id, choices: [...choices, 'bad'] },
      { id: question.id },
    ] : [{ id: question.id, choices: ['1', '4'] }];
    if (choices) {
      const answer = typeof question.answer === 'string' ? question.answer : question.answer[0];
      badLists.push({ id: question.id, choices: choices.filter((choice) => choice !== answer) });
    }
    for (const bad of badLists) expect(openList([start(run, DAY, [bad])], run.id, () => fallback).items === fallback, question.id).toBe(true);
  }
  expect([...covered].sort()).toEqual(['feelChord', 'fillChange', 'findHome', 'findHomeChord', 'findNote', 'followChange', 'hearBass', 'hearNote', 'moveChart', 'nameChord', 'nameNote', 'pickChange', 'readChart', 'spellChord', 'transposeChord', 'tuneChord']);
});
