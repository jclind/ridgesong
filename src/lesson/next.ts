/**
 * What the learner plays next, and where that leaves the path. Pure. Home, the streak page,
 * and the lesson's own address all ask this, so they can't disagree.
 */
import type { LessonId, ProgressEvent, RunId } from '../core/events';
import { lessonNumber } from '../engine/course';
import type { CourseSpec, LessonSpec, SectionSpec } from '../engine/course';
import { lessonsDone, nextLesson } from '../progress/path';
import type { LessonRoute } from '../shell/routes';

/** A lesson that was just finished, left by the lesson for the pages after it. */
export interface Finished {
  readonly run: RunId;
  /** True when it gave its day a lesson, which no other run had. */
  readonly firstToday: boolean;
}

export interface NextUp {
  /** The section home shows. */
  readonly section: SectionSpec;
  /** Its lessons that are done. */
  readonly done: ReadonlySet<LessonId>;
  /** The first stop of the section that isn't done, counting from 0, or `null` when all are. */
  readonly stop: number | null;
  /** The lesson a tap on Start plays. */
  readonly lesson: LessonSpec;
  /** That lesson's place in its section, counting from 1. */
  readonly number: number;
  /**
   * `null` when the lesson is a new one. Otherwise everything that can be played is done,
   * and the lesson is the last one, offered again so the day can still have a lesson. The
   * value is what the learner is waiting for: the section's checkpoint, or the next section.
   */
  readonly waitingFor: null | 'checkpoint' | 'section';
  readonly route: LessonRoute;
}

/** The section the learner is in: the first with a stop left, or the last one there is. */
export function sectionNow(events: readonly ProgressEvent[], course: CourseSpec): SectionSpec {
  const section = course.sections.find((item) => nextLesson(events, item) !== null) ?? course.sections.at(-1);
  if (!section) throw new Error(`course ${course.id} has no section`);
  return section;
}

export function nextUp(events: readonly ProgressEvent[], course: CourseSpec): NextUp {
  const section = sectionNow(events, course);
  const done = lessonsDone(events, section);
  const next = section.lessons.find((lesson) => !done.has(lesson.id)) ?? null;
  const stop = next ? section.lessons.indexOf(next) : null;
  if (next?.kind === 'lesson') return { section, done, stop, lesson: next, number: lessonNumber(section, next.id), waitingFor: null, route: { name: 'lesson' } };
  // The checkpoint has no screen yet, and neither has the daily review. The last lesson done stands in for both.
  const last = section.lessons.filter((lesson) => lesson.kind === 'lesson' && done.has(lesson.id)).at(-1) ?? section.lessons.find((lesson) => lesson.kind === 'lesson');
  if (!last) throw new Error(`section ${section.id} has no lesson to play`);
  return {
    section, done, stop, lesson: last, number: lessonNumber(section, last.id),
    waitingFor: next ? 'checkpoint' : 'section',
    route: { name: 'lesson', params: { section: section.id, lesson: last.id } },
  };
}

/** What a button that plays it says. */
export const playLabel = (up: NextUp): string => (up.waitingFor === null ? `Start lesson ${up.number}` : `Play lesson ${up.number} again`);
