/**
 * Review. Each thing the learner has met sits in a box, and the box says how many days
 * pass before it comes back: 1, 2, 4, 8, 16, 32, then 64.
 *
 * What sits in a box is a family of questions. Most families are one question. A chord
 * heard is one family whatever its key and its spacing, and so is a note heard, because
 * the ear is asked the same thing each time. So an answer to any of them moves them all,
 * and a family that is due can come back as a member not asked before.
 *
 * The unit is a day, the learner's local day as stored on each answer. If any answer to a
 * question on a day was a miss, that day is a miss day for the question, and the question
 * is due the next day. It doesn't matter whether the miss came first or last, or which
 * lesson it was in. A day with only right answers moves the question up one box, once, and
 * only when the question was due. A right answer before that changes nothing, so asking a
 * question early can't put off its review.
 */
import { addDays, isLocalDate } from '../core/day';
import type { LocalDate } from '../core/day';
import type { AnswerEvent, ProgressEvent } from '../core/events';
import { parseQuestionId } from '../core/question-id';

export const REVIEW_DAYS = [1, 2, 4, 8, 16, 32, 64] as const;
export type ReviewBox = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** How the families that hold more than one question start. */
export const HEARD_CHORD = 'hear';
export const HEARD_NOTE = 'hearNote';
export const HEARD_BASS = 'hearBass';

/**
 * The family a question is reviewed in. A chord heard is `hear:4`, in any key and any
 * spacing. A note heard is `hearNote:5` and a chord's low note is `hearBass:4`, each in any
 * key. A chord compared with its answers is not in `hear:4`. Every other question is a family of
 * its own, named by its ID. So is text that isn't laid out as an ID, and an ID at a version
 * or in a shape this build doesn't write, which may not mean what it looks like.
 */
export function reviewKey(questionId: string): string {
  const parsed = parseQuestionId(questionId);
  if (!parsed) return questionId;
  const { version, kind, parts } = parsed;
  const [, second, third] = parts;
  const heardChord = kind === 'nameChord' && third === 'hear' && ((version === 1 && parts.length === 3) || (version === 2 && parts.length === 4));
  if (heardChord && second) return `${HEARD_CHORD}:${second}`;
  if (version === 1 && kind === 'hearNote' && second && parts.length === 2) return `${HEARD_NOTE}:${second}`;
  if (version === 1 && kind === 'hearBass' && second && parts.length === 2) return `${HEARD_BASS}:${second}`;
  return questionId;
}

/**
 * What review reads from an answer. An `AnswerEvent` fits. Review never looks at the run,
 * so an answer from any kind of run counts, a kind this build doesn't know included.
 */
export interface ReviewAnswer {
  readonly questionId: string;
  readonly correct: boolean;
  readonly day: LocalDate;
}

/** What a builder is given: the answers to build on, and the day to build for. */
export interface BuildInputs {
  readonly answers: readonly AnswerEvent[];
  readonly today: LocalDate;
}

/**
 * The inputs that build a run's questions, and build the same ones again after a reload.
 *
 * A run that has no answers yet builds on the whole log and on today. Once it has one, it
 * builds on the log as it stood when that first answer was given, and on that answer's
 * day. Its own answers, and anything answered since, are left out. Otherwise each answer
 * would change what is due, and a run picked up at question six would find a different
 * question six.
 *
 * "Since" goes by the stored day, then the clock time. A clock that was changed in the
 * middle of a run can put a same-day answer on the wrong side of that line, and so can an
 * answer from another run stamped in the same millisecond as this run's first. The run
 * still builds, and may differ from what was first shown.
 *
 * A run built on one day and first answered on the next is the screen's to handle: it
 * builds again when the day changes and no answer is in. CONTRACTS.md has the rule.
 */
export function inputsForRun(events: readonly ProgressEvent[], runId: string, today: LocalDate): BuildInputs {
  const answers = answersIn(events);
  let first: AnswerEvent | null = null;
  for (const answer of answers) {
    if (answer.run.id !== runId) continue;
    if (!first || answer.day < first.day || (answer.day === first.day && answer.at < first.at)) first = answer;
  }
  if (!first) return { answers, today };
  const start = first;
  const before = answers.filter((answer) => answer.run.id !== runId && (answer.day < start.day || (answer.day === start.day && answer.at < start.at)));
  return { answers: before, today: start.day };
}

/** The answers in a course's log, for the builders. Run-end events are left out. */
export function answersIn(events: readonly ProgressEvent[]): readonly AnswerEvent[] {
  return events.filter((event) => event.type === 'answer');
}

export interface ReviewItem {
  /** The family, as `reviewKey` names it. */
  readonly family: string;
  /** The family's question answered on the latest day. When two were, the one whose ID sorts first. */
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
 * Where every met family stands at the end of `today`.
 * Answers dated after `today` are left out. An answer that isn't laid out as one is skipped,
 * since a restored backup can hold anything. The input is never changed, and its order
 * doesn't matter. The result is sorted by due day, then by family.
 */
export function reviewSchedule(answers: readonly ReviewAnswer[], today: LocalDate): readonly ReviewItem[] {
  if (!isLocalDate(today)) throw new RangeError(`Not a calendar date: ${String(today)}`);
  const days = new Map<string, Map<LocalDate, boolean>>();
  const latest = new Map<string, { day: LocalDate; id: string }>();
  for (const answer of answers) {
    if (!usable(answer) || answer.day > today) continue;
    const family = reviewKey(answer.questionId);
    let byDay = days.get(family);
    if (!byDay) days.set(family, (byDay = new Map()));
    byDay.set(answer.day, (byDay.get(answer.day) ?? false) || !answer.correct);
    const last = latest.get(family);
    if (!last || answer.day > last.day || (answer.day === last.day && answer.questionId < last.id)) latest.set(family, { day: answer.day, id: answer.questionId });
  }
  const items: ReviewItem[] = [];
  for (const [family, byDay] of days) {
    const questionId = latest.get(family)?.id ?? family;
    let box: ReviewBox = 0;
    let dueDay: LocalDate | null = null;
    let lastDay: LocalDate | null = null;
    let missDays = 0;
    for (const day of [...byDay.keys()].sort()) {
      const missed = byDay.get(day) === true;
      if (missed) missDays += 1;
      if (missed || dueDay === null || day >= dueDay) {
        box = (missed ? 0 : Math.min(box + 1, REVIEW_DAYS.length - 1)) as ReviewBox;
        dueDay = addDays(day, REVIEW_DAYS[box]);
      }
      lastDay = day;
    }
    if (lastDay && dueDay) items.push({ family, questionId, box, dueDay, lastDay, missDays });
  }
  return items.sort((a, b) => (a.dueDay < b.dueDay ? -1 : a.dueDay > b.dueDay ? 1 : a.family < b.family ? -1 : a.family > b.family ? 1 : 0));
}

/** The questions due on `today`, most overdue first, one for each family that is due: the one answered last. A question never met is never due. */
export function dueQuestionIds(answers: readonly ReviewAnswer[], today: LocalDate): readonly string[] {
  return reviewSchedule(answers, today).filter((item) => item.dueDay <= today).map((item) => item.questionId);
}
