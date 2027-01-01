/**
 * One sitting of a lesson, read from the log: its questions, the answers it already holds,
 * and whether it has ended. Pure. The screen's mount hands it the events and today.
 */
import type { LocalDate } from '../core/day';
import type { LessonId, ListedQuestion, ProgressEvent, RunStartEvent } from '../core/events';
import type { QuestionId } from '../core/question-id';
import type { SectionSpec } from '../engine/course';
import { buildLesson, FEWEST_CHOICES } from '../engine/lesson';
import type { LessonItem } from '../engine/lesson';
import { DEGREES, diatonicChords } from '../engine/chords';
import { answerMode, questionById } from '../engine/questions';
import { inputsForRun } from '../engine/review';
import { eventsForReview } from '../progress/checkpoint';

export interface OpenedRun {
  readonly items: readonly LessonItem[];
  /** The list to save when the first question shows, or `null` when the log already holds it. */
  readonly toSave: readonly ListedQuestion[] | null;
  /**
   * The run's answers so far, by question: its misses, then its right answer if it has one.
   * Keyed by question and not by time, because a merged log orders a day by the device
   * clock, which can run backward between two answers.
   */
  readonly answers: ReadonlyMap<QuestionId, readonly boolean[]>;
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
    // A shown chord is drawn from its root, which the screen can do only for a triad.
    if (question.kind === 'nameChord' && question.presentation === 'see' && !diatonicChords(question.key).some((chord) => chord.number === question.chord)) return null;
    const mode = answerMode(question);
    if (mode === 'label' || mode === 'labels') {
      const choices = listed.choices;
      if (!choices || choices.length < FEWEST_CHOICES || new Set(choices).size !== choices.length) return null;
      const legal: readonly string[] = question.kind === 'moveChart'
        ? diatonicChords(question.targetKey).map((chord) => chord.name)
        : question.kind === 'nameNote' || question.kind === 'hearNote' || question.kind === 'hearBass'
          ? DEGREES.map(String)
          : question.kind === 'findHomeChord' ? question.endings
          : question.kind === 'feelChord' ? question.feelings
            : 'key' in question ? [...diatonicChords(question.key), ...(question.kind === 'nameChord' && question.presentation === 'compare' ? [] : diatonicChords(question.key, 4))].map((chord) => chord.number) : [];
      if (question.kind === 'findHomeChord' && !question.endings.every((ending) => choices.includes(ending))) return null;
      if (question.kind === 'feelChord' && !question.feelings.every((feeling) => choices.includes(feeling))) return null;
      const answers = typeof question.answer === 'string' ? [question.answer] : question.answer;
      if (!choices.every((choice) => legal.includes(choice)) || !answers.every((answer) => choices.includes(answer as string))) return null;
    } else if (listed.choices !== undefined) return null;
    const review = listed.review === true;
    items.push(listed.choices ? { question, choices: listed.choices, review } : { question, review });
  }
  return items.length ? items : null;
}

/**
 * Opens a run of any kind. A run whose list was saved asks that list again, whatever the
 * day, the clock, or the build has done since. One with no saved list asks what `build`
 * gives, and the screen saves it when the first question shows.
 */
export function openList(events: readonly ProgressEvent[], runId: string, build: () => readonly LessonItem[]): OpenedRun {
  const own = events.filter((event) => sameRun(event, runId));
  const start = own.find((event): event is RunStartEvent => event.type === 'start');
  const answers = new Map<QuestionId, boolean[]>();
  for (const event of own) {
    if (event.type !== 'answer') continue;
    const tries = answers.get(event.questionId) ?? [];
    // A question is asked again only after a miss, so its misses come before its right answer.
    if (event.correct) tries.push(true);
    else tries.unshift(false);
    answers.set(event.questionId, tries);
  }
  const ended = own.some((event) => event.type === 'end');
  const saved = start ? fromSaved(start) : null;
  if (saved) return { items: saved, toSave: null, answers, started: true, ended };
  const items = build();
  const toSave = items.map((item): ListedQuestion => ({ id: item.question.id, ...(item.choices ? { choices: item.choices } : {}), ...(item.review ? { review: true } : {}) }));
  // A run that has answers and no readable list was started by an older build. It keeps going unsaved.
  return { items, toSave: start ? null : toSave, answers, started: answers.size > 0, ended };
}

/** Opens a lesson's run, which is built from its ID and the log. `earlier` is the sections finished before this one. */
export function openRun(events: readonly ProgressEvent[], section: SectionSpec, lesson: LessonId, runId: string, today: LocalDate, earlier: readonly SectionSpec[] = []): OpenedRun {
  return openList(events, runId, () => {
    const inputs = inputsForRun(eventsForReview(events), runId, today);
    return buildLesson(section, lesson, inputs.answers, inputs.today, runId, earlier).items;
  });
}
