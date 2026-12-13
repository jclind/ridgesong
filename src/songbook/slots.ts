/**
 * What the songbook holds, read from the log. Pure. There is a slot for the first visit's
 * tune and one for every section, written or not, in order. A section's tune is the
 * learner's once every lesson in it is done, the checkpoint last.
 */
import type { CardFace } from '../cards/face';
import { sectionFace } from '../cards/section';
import type { LocalDate } from '../core/day';
import type { ProgressEvent, SectionId } from '../core/events';
import type { CourseSpec, SectionSpec } from '../engine/course';
import { stopNotes } from '../home/ridge';
import { sectionNow } from '../lesson/next';
import { masteredSection, testStatus } from '../progress/mastery';
import { lessonsDone } from '../progress/path';

/**
 * Where a card's mastery test stands. `ready`: today's try is free. `open`: it's under way,
 * with `answered` questions behind it. `missed`: it's used. `mastered`: the test was passed.
 */
export type Mastery = { readonly state: 'ready' | 'missed' | 'mastered' } | { readonly state: 'open'; readonly answered: number };

/** A tune the learner has. The first visit's has no section, and no test. */
export interface EarnedSlot extends CardFace {
  readonly kind: 'earned';
  readonly test?: { readonly section: SectionId; readonly mastery: Mastery };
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

function masteryOf(events: readonly ProgressEvent[], section: SectionSpec, today: LocalDate): Mastery {
  if (masteredSection(events, section, today)) return { state: 'mastered' };
  const status = testStatus(events, section.id, today);
  if (status.state === 'resume') return { state: 'open', answered: status.try.answered };
  return { state: status.state === 'used' ? 'missed' : 'ready' };
}

/** Every slot, for a learner whose first visit is over, whether they played it or were here before there was one. */
export function slotsOf(events: readonly ProgressEvent[], course: CourseSpec, today: LocalDate): readonly Slot[] {
  const { warmup, sections, planned } = course;
  const now = sectionNow(events, course);
  const first: readonly Slot[] = warmup ? [{ kind: 'earned', key: warmup.tune.key, title: warmup.tune.title, words: warmup.tune.words, notes: warmup.tune.notes, beat: WARMUP_BEAT }] : [];
  return [
    ...first,
    ...sections.map((section, i): Slot => {
      const done = lessonsDone(events, section).size;
      const total = section.lessons.length;
      if (done === total) {
        const mastery = masteryOf(events, section, today);
        return { kind: 'earned', ...sectionFace(section, mastery.state === 'mastered'), test: { section: section.id, mastery } };
      }
      // Written, and not reached yet.
      if (section !== now) return { kind: 'empty', key: section.key, section: i + 1, teaches: section.teaches, shape: stopNotes(section) };
      return { kind: 'turning', key: section.key, section: i + 1, shape: stopNotes(section), done, total };
    }),
    ...planned.map(({ key, teaches, shape }, i): Slot => ({ kind: 'empty', key, section: sections.length + i + 1, teaches, shape })),
  ];
}
