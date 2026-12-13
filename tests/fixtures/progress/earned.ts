/**
 * What a learner has earned, worked out from a log under one course. The recorder saves it
 * beside each log, and the lineage test checks that a later course takes none of it away.
 */
import type { LocalDate } from '../../../src/core/day';
import type { ProgressEvent } from '../../../src/core/events';
import type { CourseSpec } from '../../../src/engine/course';
import { lessonsDone, masteredSection, sectionDone, streakOn } from '../../../src/progress';

export interface Earned {
  /** Every finished stop, as `section/lesson`. */
  readonly lessons: readonly string[];
  /** The sections whose every stop is finished, which is the card that section earns. */
  readonly cards: readonly string[];
  /** The sections whose mastery test was passed. */
  readonly mastered: readonly string[];
  readonly streak: { readonly current: number; readonly best: number; readonly freezes: number; readonly coveredDays: readonly LocalDate[] };
  /** Every question ID with an answer, which review counts. */
  readonly answered: readonly string[];
}

export function earnedFrom(events: readonly ProgressEvent[], course: CourseSpec, today: LocalDate): Earned {
  const { current, best, freezes, coveredDays } = streakOn(events, today);
  return {
    lessons: course.sections.flatMap((section) => [...lessonsDone(events, section)].map((lesson) => `${section.id}/${lesson}`)).sort(),
    cards: course.sections.filter((section) => sectionDone(events, section)).map((section) => section.id),
    mastered: course.sections.filter((section) => masteredSection(events, section, today)).map((section) => section.id),
    streak: { current, best, freezes, coveredDays },
    answered: [...new Set(events.flatMap((event) => (event.type === 'answer' ? [event.questionId] : [])))].sort(),
  };
}
