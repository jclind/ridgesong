/** Makers of events for the rule tests. Every event gets a different ID and a later clock time than the one before. */
import { addDays } from '../../src/core/day';
import type { LocalDate } from '../../src/core/day';
import type { AnswerEvent, LessonId, ProgressEvent, Run, RunEndEvent, RunResult, SectionId } from '../../src/core/events';
import type { QuestionId } from '../../src/core/question-id';

export const DAY: LocalDate = '2026-12-07';
/** The day `count` days after `DAY`. */
export const day = (count: number): LocalDate => addDays(DAY, count);

let made = 0;
const next = () => ++made;
const noon = (on: LocalDate) => Date.parse(`${on}T17:00:00Z`);

export const runs = {
  warmup: (): Run => ({ kind: 'warmup', id: `warm-${next()}` }),
  lesson: (lesson: LessonId = 'chord-1', section: SectionId = '1'): Run => ({ kind: 'lesson', id: `lesson-${next()}`, section, lesson }),
  checkpoint: (lesson: LessonId = 'checkpoint', section: SectionId = '1'): Run => ({ kind: 'checkpoint', id: `check-${next()}`, section, lesson }),
  review: (): Run => ({ kind: 'review', id: `review-${next()}` }),
  practice: (section: SectionId = '1'): Run => ({ kind: 'practice', id: `practice-${next()}`, section }),
  test: (section: SectionId = '1'): Run => ({ kind: 'test', id: `test-${next()}`, section }),
};

export function answer(run: Run, on: LocalDate, correct = true, questionId: QuestionId = 'v1:spellChord:C:1'): AnswerEvent {
  const count = next();
  return { id: `e${count}`, day: on, at: noon(on) + count, type: 'answer', run, questionId, correct };
}

export function end(run: Run, on: LocalDate, result: RunResult = 'completed'): RunEndEvent {
  const count = next();
  return { id: `e${count}`, day: on, at: noon(on) + count, type: 'end', run, result };
}

/** A finished run of each kind on a day, as one `end` event. */
export const done = {
  lesson: (on: LocalDate, lesson: LessonId = 'chord-1'): ProgressEvent => end(runs.lesson(lesson), on),
  review: (on: LocalDate): ProgressEvent => end(runs.review(), on),
  practice: (on: LocalDate): ProgressEvent => end(runs.practice(), on),
  warmup: (on: LocalDate): ProgressEvent => end(runs.warmup(), on),
  checkpoint: (on: LocalDate, result: RunResult): ProgressEvent => end(runs.checkpoint(), on, result),
  test: (on: LocalDate, result: RunResult): ProgressEvent => end(runs.test(), on, result),
};

/** One finished lesson on each of the days numbered in `counts`. */
export const lessonsOn = (...counts: number[]): ProgressEvent[] => counts.map((count) => done.lesson(day(count)));

/** Whole numbers from `from` to `to`, both included. */
export const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index);
