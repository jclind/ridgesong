/**
 * What the songbook holds, read from the log. Pure. There is a slot for the first visit's
 * tune and one for every section, written or not, in order.
 */
import type { ProgressEvent } from '../core/events';
import type { CourseSpec } from '../engine/course';
import { stopNotes } from '../home/ridge';
import { lessonsDone } from '../progress/path';

/** A tune the learner has. */
export interface EarnedSlot {
  readonly kind: 'earned';
  readonly key: string;
  readonly title: string;
  readonly words: string;
  /** The tune as `[midi, beats]` pairs. */
  readonly notes: readonly (readonly [midi: number, beats: number])[];
}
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
  const first: readonly Slot[] = warmup ? [{ kind: 'earned', key: warmup.tune.key, title: warmup.tune.title, words: warmup.tune.words, notes: warmup.tune.notes }] : [];
  return [
    ...first,
    ...sections.map((section, i): Slot => ({ kind: 'turning', key: section.key, section: i + 1, shape: stopNotes(section), done: lessonsDone(events, section).size, total: section.lessons.length })),
    ...planned.map(({ key, teaches, shape }, i): Slot => ({ kind: 'empty', key, section: sections.length + i + 1, teaches, shape })),
  ];
}
