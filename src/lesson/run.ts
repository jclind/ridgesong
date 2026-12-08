/**
 * One sitting of a lesson, read from the log: its questions, the answers it already holds,
 * and whether it has ended. Pure. The screen's mount hands it the events and today.
 */
import type { LocalDate } from '../core/day';
import type { AnswerEvent, LessonId, ListedQuestion, ProgressEvent, RunStartEvent } from '../core/events';
import type { SectionSpec } from '../engine/course';
import { buildLesson } from '../engine/lesson';
import type { LessonItem } from '../engine/lesson';
import { questionById } from '../engine/questions';
import { inputsForRun } from '../engine/review';
import { eventsForReview } from '../progress/checkpoint';

export interface OpenedRun {
  readonly items: readonly LessonItem[];
  /** The list to save when the first question shows, or `null` when the log already holds it. */
  readonly toSave: readonly ListedQuestion[] | null;
  /** The run's answers so far, oldest first. */
  readonly answers: readonly boolean[];
  /** True once the run's first question has been shown. */
  readonly started: boolean;
  readonly ended: boolean;
}

const sameRun = (event: ProgressEvent, runId: string) => event.run.id === runId;

/** The saved list as lesson items, or `null` when this build can't rebuild one of its questions. */
function fromSaved(start: RunStartEvent): readonly LessonItem[] | null {
  const items: LessonItem[] = [];
  for (const listed of start.questions) {
    const question = questionById(listed.id);
    if (!question) return null;
    items.push(listed.choices ? { question, choices: listed.choices, review: false } : { question, review: false });
  }
  return items.length ? items : null;
}

/**
 * Opens a run. A run whose list was saved asks that list again, whatever the day, the
 * clock, or the build has done since. A run with no saved list builds one from its ID and
 * the log, and the screen saves it when the first question shows.
 */
export function openRun(events: readonly ProgressEvent[], section: SectionSpec, lesson: LessonId, runId: string, today: LocalDate): OpenedRun {
  const own = events.filter((event) => sameRun(event, runId));
  const start = own.find((event): event is RunStartEvent => event.type === 'start');
  const answers = own.filter((event): event is AnswerEvent => event.type === 'answer').sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((event) => event.correct);
  const ended = own.some((event) => event.type === 'end');
  const saved = start ? fromSaved(start) : null;
  if (saved) return { items: saved, toSave: null, answers, started: true, ended };
  const inputs = inputsForRun(eventsForReview(events), runId, today);
  const items = buildLesson(section, lesson, inputs.answers, inputs.today, runId).items;
  const toSave = items.map((item): ListedQuestion => (item.choices ? { id: item.question.id, choices: item.choices } : { id: item.question.id }));
  // A run that has answers and no readable list was started by an older build. It keeps going unsaved.
  return { items, toSave: start ? null : toSave, answers, started: answers.length > 0, ended };
}
