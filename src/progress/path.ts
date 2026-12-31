/**
 * Where a learner is on the path: which lessons are done, which comes next, and whether
 * the daily review lesson is on offer. The course's shape comes in as an argument, so
 * these rules hold for any section and any order of lessons.
 */
import type { LessonId, ProgressEvent, Replaced, SectionId } from '../core/events';
import { POLICY } from './policy';
import type { ProgressPolicy } from './policy';
import { endsIn, runOfKind } from './runs';

/** As much of a section as the path needs. The engine's section data fits. */
export interface SectionOutline {
  readonly id: SectionId;
  /** The lessons in the order they are taken. */
  readonly lessons: readonly { readonly id: LessonId }[];
  /** The sections this one was rewritten from, whose finished lessons count here. */
  readonly replaces?: readonly Replaced[];
  /** False for a section with no mastery test. */
  readonly test?: false;
}

/**
 * True once the first visit is behind the learner: its warm-up was finished, or anything
 * else was. Someone who played lessons before there was a first visit is never sent to it.
 */
export function firstVisitOver(events: readonly ProgressEvent[]): boolean {
  return endsIn(events).length > 0;
}

/**
 * The lessons of a section that are done, which is to say the stops that are inked.
 * A lesson is done when a run of it ended `completed`, and a checkpoint when one ended
 * `passed`. A failed checkpoint inks its stop only if the policy says so.
 *
 * Runs of a section this one replaces count too: an old lesson inks the new lesson it
 * names, and when the replacement is `whole`, an old checkpoint passed inks every stop.
 */
export function lessonsDone(events: readonly ProgressEvent[], section: SectionOutline, policy: ProgressPolicy = POLICY): ReadonlySet<LessonId> {
  const inSection = new Set(section.lessons.map((lesson) => lesson.id));
  const done = new Set<LessonId>();
  const old = new Map((section.replaces ?? []).map((item) => [item.section, item]));
  for (const event of endsIn(events)) {
    const run = runOfKind(event, 'lesson') ?? runOfKind(event, 'checkpoint');
    if (!run) continue;
    const inked = run.kind === 'checkpoint' ? event.result === 'passed' || (event.result === 'failed' && policy.failedCheckpoint.inksStop) : event.result === 'completed';
    if (!inked) continue;
    if (run.section === section.id) {
      if (inSection.has(run.lesson)) done.add(run.lesson);
      continue;
    }
    const replaced = old.get(run.section);
    if (!replaced) continue;
    if (replaced.whole && run.kind === 'checkpoint' && event.result === 'passed') for (const id of inSection) done.add(id);
    const now = Object.hasOwn(replaced.lessons, run.lesson) ? replaced.lessons[run.lesson] : undefined;
    if (now && inSection.has(now)) done.add(now);
  }
  return done;
}

/** The sections a section stands in for whole: a passed checkpoint or a mastered card in one of them counts as this section's own. */
export function wholeFrom(section: SectionOutline): readonly SectionId[] {
  return (section.replaces ?? []).filter((item) => item.whole).map((item) => item.section);
}

/** The first lesson in the section's order that isn't done, or `null` when none is left. */
export function nextLesson(events: readonly ProgressEvent[], section: SectionOutline, policy: ProgressPolicy = POLICY): LessonId | null {
  const done = lessonsDone(events, section, policy);
  return section.lessons.find((lesson) => !done.has(lesson.id))?.id ?? null;
}

/** True when the section has no lesson left. */
export function sectionDone(events: readonly ProgressEvent[], section: SectionOutline, policy: ProgressPolicy = POLICY): boolean {
  return section.lessons.length > 0 && nextLesson(events, section, policy) === null;
}

/** The daily review is offered on home once the course has no lesson left. Until then its lessons hold the review. */
export function reviewOffered(events: readonly ProgressEvent[], sections: readonly SectionOutline[], policy: ProgressPolicy = POLICY): boolean {
  return sections.length > 0 && sections.every((section) => sectionDone(events, section, policy));
}
