/**
 * What the songbook holds, read from the log. Pure. There is a slot for the first visit's
 * tune and one for every section, written or not, in order. A section's tune is the
 * learner's once every lesson in it is done, the checkpoint last.
 */
import { sectionTune } from '../cards/section';
import type { CardTune } from '../cards/tune';
import type { ProgressEvent } from '../core/events';
import type { CourseSpec } from '../engine/course';
import { stopNotes } from '../home/ridge';
import { sectionNow } from '../lesson/next';
import { lessonsDone } from '../progress/path';

/** A tune the learner has. */
export interface EarnedSlot extends CardTune {
  readonly kind: 'earned';
  readonly key: string;
  readonly title: string;
  readonly words: string;
}
/** Seconds a beat of the first visit's tune lasts here. It is quicker than on its own card, where it is heard for the first time. */
const WARMUP_BEAT = 0.42;

/** The tune of a section the learner is in, face down. Nothing here names it. */
export interface TurningSlot {
  readonly kind: 'turning';
  readonly key: string;
  readonly section: number;
  readonly shape: readonly number[];
  readonly done: number;
  readonly total: number;
}
/** The tune of a section still to come. Nothing here names it. */
export interface EmptySlot {
  readonly kind: 'empty';
  readonly key: string;
  readonly section: number;
  readonly teaches: string;
  readonly shape: readonly number[];
}
export type Slot = EarnedSlot | TurningSlot | EmptySlot;

/** Every slot, for a learner whose first visit is over, whether they played it or were here before there was one. */
export function slotsOf(events: readonly ProgressEvent[], course: CourseSpec): readonly Slot[] {
  const { warmup, sections, planned } = course;
  const now = sectionNow(events, course);
  const first: readonly Slot[] = warmup ? [{ kind: 'earned', key: warmup.tune.key, title: warmup.tune.title, words: warmup.tune.words, notes: warmup.tune.notes, beat: WARMUP_BEAT }] : [];
  return [
    ...first,
    ...sections.map((section, i): Slot => {
      const done = lessonsDone(events, section).size;
      const total = section.lessons.length;
      if (done === total) return { kind: 'earned', key: section.key, ...sectionTune(section) };
      // Written, and not reached yet.
      if (section !== now) return { kind: 'empty', key: section.key, section: i + 1, teaches: section.teaches, shape: stopNotes(section) };
      return { kind: 'turning', key: section.key, section: i + 1, shape: stopNotes(section), done, total };
    }),
    ...planned.map(({ key, teaches, shape }, i): Slot => ({ kind: 'empty', key, section: sections.length + i + 1, teaches, shape })),
  ];
}
