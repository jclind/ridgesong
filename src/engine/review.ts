/**
 * Review. Each question the learner has met sits in a box, and the box says how many days
 * pass before it comes back: 1, 2, 4, 8, then 16.
 *
 * The unit is a day, the learner's local day as stored on each answer. If any answer to a
 * question on a day was a miss, that day is a miss day for the question, and the question
 * is due the next day. It doesn't matter whether the miss came first or last, or which
 * lesson it was in. A day with only right answers moves the question up one box, once.
 */
import { addDays, isLocalDate } from '../core/day';
import type { LocalDate } from '../core/day';
import type { AnswerEvent, ProgressEvent } from '../core/events';

export const REVIEW_DAYS = [1, 2, 4, 8, 16] as const;
export type ReviewBox = 0 | 1 | 2 | 3 | 4;

/**
 * What review reads from an answer. An `AnswerEvent` fits. Review never looks at the run,
 * so an answer from any kind of run counts, a kind this build doesn't know included.
 */
export interface ReviewAnswer {
  readonly questionId: string;
  readonly correct: boolean;
  readonly day: LocalDate;
}

/** The answers in a course's log, for the builders. Run-end events are left out. */
export function answersIn(events: readonly ProgressEvent[]): readonly AnswerEvent[] {
  return events.filter((event) => event.type === 'answer');
}

export interface ReviewItem {
  readonly questionId: string;
  readonly box: ReviewBox;
  readonly dueDay: LocalDate;
  /** The last day the question was answered. */
  readonly lastDay: LocalDate;
  /** How many days were miss days. */
  readonly missDays: number;
}

function usable(answer: ReviewAnswer): boolean {
  return typeof answer?.questionId === 'string' && answer.questionId !== '' && typeof answer.correct === 'boolean' && isLocalDate(answer.day);
}

/**
 * Where every met question stands at the end of `today`.
 * Answers dated after `today` are left out. An answer that isn't laid out as one is skipped,
 * since a restored backup can hold anything. The input is never changed, and its order
 * doesn't matter. The result is sorted by due day, then by ID.
 */
export function reviewSchedule(answers: readonly ReviewAnswer[], today: LocalDate): readonly ReviewItem[] {
  if (!isLocalDate(today)) throw new RangeError(`Not a calendar date: ${String(today)}`);
  const days = new Map<string, Map<LocalDate, boolean>>();
  for (const answer of answers) {
    if (!usable(answer) || answer.day > today) continue;
    let byDay = days.get(answer.questionId);
    if (!byDay) days.set(answer.questionId, (byDay = new Map()));
    byDay.set(answer.day, (byDay.get(answer.day) ?? false) || !answer.correct);
  }
  const items: ReviewItem[] = [];
  for (const [questionId, byDay] of days) {
    let box: ReviewBox = 0;
    let lastDay: LocalDate | null = null;
    let missDays = 0;
    for (const day of [...byDay.keys()].sort()) {
      const missed = byDay.get(day) === true;
      if (missed) missDays += 1;
      box = (missed ? 0 : Math.min(box + 1, REVIEW_DAYS.length - 1)) as ReviewBox;
      lastDay = day;
    }
    if (lastDay) items.push({ questionId, box, dueDay: addDays(lastDay, REVIEW_DAYS[box]), lastDay, missDays });
  }
  return items.sort((a, b) => (a.dueDay < b.dueDay ? -1 : a.dueDay > b.dueDay ? 1 : a.questionId < b.questionId ? -1 : a.questionId > b.questionId ? 1 : 0));
}

/** The questions due on `today`, most overdue first. A question never met is never due. */
export function dueQuestionIds(answers: readonly ReviewAnswer[], today: LocalDate): readonly string[] {
  return reviewSchedule(answers, today).filter((item) => item.dueDay <= today).map((item) => item.questionId);
}
