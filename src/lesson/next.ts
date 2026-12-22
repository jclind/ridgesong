/**
 * What the learner plays next, and where that leaves the path. Pure. Home, the streak page,
 * and the lesson's own address all ask this, so they can't disagree.
 */
import type { TimeOfDay } from '../core/controller';
import type { LessonId, ProgressEvent, RunId } from '../core/events';
import { lessonNumber } from '../engine/course';
import type { CourseSpec, LessonSpec, SectionSpec } from '../engine/course';
import { lessonsDone, nextLesson } from '../progress/path';
import type { ReminderDay } from '../progress/reminder';
import type { LessonRoute, ReviewRoute } from '../shell/routes';

/** A lesson that was just finished, left by the lesson for the pages after it. */
export interface Finished {
  readonly run: RunId;
  /** True when it gave its day a lesson, which no other run had. */
  readonly firstToday: boolean;
  /** Set when the streak page's notes fly home with the learner: how long after home is drawn the last one lands, in ms. */
  readonly lands?: number;
}

/** A checkpoint that just ended on the screen, left by the lesson for the page after it. Without one, that page doesn't play. */
export interface TryEnded {
  readonly run: RunId;
  /** Where the bar stood on the last question, in px from the screen's corner. */
  readonly bar: { readonly x: number; readonly y: number; readonly width: number };
  /** A copy of that question, for the page after to clear away. */
  readonly question: HTMLElement;
}

export interface NextUp {
  /** The section home shows. */
  readonly section: SectionSpec;
  /** Its lessons that are done. */
  readonly done: ReadonlySet<LessonId>;
  /** The first stop of the section that isn't done, counting from 0, or `null` when all are. */
  readonly stop: number | null;
  /** The lesson a tap on home's button plays, or `null` when it plays the review. */
  readonly lesson: LessonSpec | null;
  /** That lesson's place in its section, counting from 1. For the review, the last one's. */
  readonly number: number;
  /**
   * `null` when there is a lesson to do, the checkpoint included. `section` when everything
   * written is done and the learner waits for the next section. Until then each day has a review.
   */
  readonly waitingFor: null | 'section';
  /** True when the lesson was left partway. The button then picks that sitting back up. */
  readonly partway: boolean;
  readonly route: LessonRoute | ReviewRoute;
}

/** The section the learner is in: the first with a stop left, or the last one there is. */
export function sectionNow(events: readonly ProgressEvent[], course: CourseSpec): SectionSpec {
  const section = course.sections.find((item) => nextLesson(events, item) !== null) ?? course.sections.at(-1);
  if (!section) throw new Error(`course ${course.id} has no section`);
  return section;
}

/**
 * The section a run finished, when that moved the learner on to a section they have done
 * nothing in. `null` for any other run, a lesson or a checkpoint played again included.
 */
export function movedOnFrom(events: readonly ProgressEvent[], course: CourseSpec, run: RunId): SectionSpec | null {
  const ended = events.find((event) => event.type === 'end' && event.run.id === run);
  if (!ended || (ended.run.kind !== 'lesson' && ended.run.kind !== 'checkpoint')) return null;
  const { section: id } = ended.run;
  const at = course.sections.findIndex((item) => item.id === id);
  const section = course.sections[at];
  const now = sectionNow(events, course);
  if (!section || now !== course.sections[at + 1] || lessonsDone(events, now).size > 0) return null;
  const before = events.filter((event) => event !== ended);
  return nextLesson(events, section) === null && nextLesson(before, section) !== null ? section : null;
}

/** The sitting of a lesson that was left partway: its latest one, if that has an answer and no end. A try that failed has ended. */
function leftPartway(events: readonly ProgressEvent[], section: SectionSpec, lesson: LessonSpec): RunId | null {
  const own = events.filter(({ run }) => (run.kind === 'lesson' || run.kind === 'checkpoint') && run.section === section.id && run.lesson === lesson.id);
  return lastOpen(own);
}

/** The latest sitting among some events, if it has an answer and no end. */
function lastOpen(own: readonly ProgressEvent[]): RunId | null {
  const last = own.filter((event) => event.type === 'answer').at(-1)?.run.id;
  return last === undefined || own.some((event) => event.type === 'end' && event.run.id === last) ? null : last;
}

export function nextUp(events: readonly ProgressEvent[], course: CourseSpec): NextUp {
  const section = sectionNow(events, course);
  const done = lessonsDone(events, section);
  const next = section.lessons.find((lesson) => !done.has(lesson.id)) ?? null;
  const stop = next ? section.lessons.indexOf(next) : null;
  if (next) {
    const run = leftPartway(events, section, next);
    const route: LessonRoute = run === null ? { name: 'lesson' } : { name: 'lesson', params: { section: section.id, lesson: next.id, run } };
    return { section, done, stop, lesson: next, number: lessonNumber(section, next.id), waitingFor: null, partway: run !== null, route };
  }
  const run = lastOpen(events.filter((event) => event.run.kind === 'review'));
  return {
    section, done, stop, lesson: null, number: section.lessons.length,
    waitingFor: 'section',
    partway: run !== null,
    route: run === null ? { name: 'review' } : { name: 'review', params: { run } },
  };
}

/**
 * What the button that plays it says on home and on the course, where the lesson is named
 * beside it. `todayDone` is whether today has its lesson, and `headStart` whether the
 * first visit has lit two of the streak's keys. Nothing here may depend on how a
 * checkpoint went.
 */
export function startWords(up: NextUp, { todayDone, headStart }: { readonly todayDone: boolean; readonly headStart: boolean }): string {
  if (up.partway) return 'Resume';
  if (up.lesson === null) return todayDone ? 'Keep going' : 'Start';
  if (up.lesson.kind === 'checkpoint') return 'Take the checkpoint';
  if (up.number === 1) return headStart && !todayDone ? 'Complete your streak' : 'Start';
  return todayDone ? 'Keep going' : 'Continue';
}

/** What it says on the streak page, where nothing else names the lesson. */
export const playLabel = (up: NextUp): string => `${up.partway ? 'Resume' : 'Start'} ${up.lesson === null ? 'the review' : `lesson ${up.number}`}`;

/**
 * What a day's reminder says, under the app's name. It names a section and never a tune,
 * and the streak's number is the one going into the day.
 */
export function reminderSays(day: ReminderDay, events: readonly ProgressEvent[], course: CourseSpec): string {
  const streak = `${day.streak}-day streak`;
  if (day.kind === 'test') {
    const title = course.sections.find(({ id }) => id === day.section)?.title ?? '';
    return day.streak > 0 ? `The mastery test for ${title} is open, and taking it keeps your ${streak}.` : `The mastery test for ${title} is open.`;
  }
  if (day.kind === 'ends') return `Your ${streak} ends at midnight. One lesson keeps it.`;
  if (day.kind === 'keeps') return `One lesson keeps your ${streak} going.`;
  const up = nextUp(events, course);
  if (up.lesson === null) return "Today's review is ready.";
  if (up.lesson.kind === 'checkpoint') return `The checkpoint for ${up.section.title} is next.`;
  return `Lesson ${up.number} of ${up.section.title} is next.`;
}

/** A time of day as the reminder's settings say it, such as `7:30 PM`. */
export const timeSaid = ({ hour, minute }: TimeOfDay): string => `${((hour + 11) % 12) + 1}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;

/** Minutes past midnight as a time of day. */
export const timeOf = (minute: number): TimeOfDay => ({ hour: Math.floor(minute / 60) % 24, minute: minute % 60 });
