/**
 * What the songbook holds, read from the log. Pure. There is a slot for the first visit's
 * tune and one for every section, written or not, in order. A section's tune is the
 * learner's once every lesson in it is done, the checkpoint last.
 */
import type { CardFace } from '../cards/face';
import { sectionFace } from '../cards/section';
import type { LocalDate } from '../core/day';
import type { ProgressEvent, SectionId } from '../core/events';
import { coursesOf, everyEvent, hasFirstVisit } from '../engine/course';
import type { CourseSpec, SectionSpec } from '../engine/course';
import { stopNotes } from '../home/ridge';
import { sectionNow } from '../lesson/next';
import { masteredSection, testStatus, testWaits } from '../progress/mastery';
import { firstVisitOver, lessonsDone } from '../progress/path';
import { POLICY } from '../progress/policy';

/**
 * Where a card's mastery test stands. `waiting`: it opens in `days` days, some days after the
 * checkpoint. `ready`: today's try is free. `open`: it's under way, with `answered` of
 * `questions` behind it. `missed`: it's used. `mastered`: the test was passed.
 */
export type Mastery =
  | { readonly state: 'ready' | 'missed' | 'mastered' }
  | { readonly state: 'waiting'; readonly days: number }
  | { readonly state: 'open'; readonly answered: number; readonly questions: number };

/** A tune the learner has. The first visit's has no test, and neither has a section's that is won for good. `won` says how it was come by. */
export interface EarnedSlot extends CardFace {
  readonly kind: 'earned';
  readonly won?: string;
  /** The section it is from, for a card with no test to say so. */
  readonly from?: SectionId;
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

/** How many questions a run saved when it started, or `undefined` for a run that saved none. */
function listOf(events: readonly ProgressEvent[], run: string): number | undefined {
  for (const event of events) if (event.type === 'start' && event.run.id === run && event.questions.length > 0) return event.questions.length;
  return undefined;
}

function masteryOf(events: readonly ProgressEvent[], section: SectionSpec, today: LocalDate): Mastery {
  if (masteredSection(events, section, today)) return { state: 'mastered' };
  const status = testStatus(events, section.id, today);
  // A try begun under an older rule has that rule's count of questions, which its saved list holds.
  if (status.state === 'resume') return { state: 'open', answered: status.try.answered, questions: listOf(events, status.try.runId) ?? POLICY.test.questions };
  const days = testWaits(events, section, today);
  if (days > 0) return { state: 'waiting', days };
  return { state: status.state === 'used' ? 'missed' : 'ready' };
}

/** Every slot, for a learner whose first visit is over, whether they played it or were here before there was one. */
export function slotsOf(events: readonly ProgressEvent[], course: CourseSpec, today: LocalDate): readonly Slot[] {
  const { warmup, sections, planned } = course;
  const now = sectionNow(events, course);
  const first: readonly Slot[] = warmup ? [{ kind: 'earned', key: warmup.tune.key, title: warmup.tune.title, words: warmup.tune.words, notes: warmup.tune.notes, beat: WARMUP_BEAT, won: 'Your first tune' }] : [];
  return [
    ...first,
    ...sections.map((section, i): Slot => {
      const done = lessonsDone(events, section).size;
      const total = section.lessons.length;
      if (done === total) {
        if (section.test === false) return { kind: 'earned', ...sectionFace(section, false), won: 'You played this one from the page', from: section.id };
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

/** A slot of a songbook that holds every course's: the course it is in, and its section as a line says it, such as `section 2`. */
export type ShelfSlot = Slot & { readonly course: string; readonly where: string };

/** Every course's slots, one course after another. With more than one, a section is said with its course, since each has a section 1. */
export function allSlots(store: { events(course: string): readonly ProgressEvent[] }, course: CourseSpec, today: LocalDate): readonly ShelfSlot[] {
  const courses = coursesOf(course);
  const where = (slot: Slot, title: string) => ('section' in slot ? `${courses.length > 1 ? `${title} ` : ''}section ${slot.section}` : '');
  return courses.flatMap((one) => slotsOf(store.events(one.id), one, today).map((slot) => ({ ...slot, course: one.id, where: where(slot, one.title) })));
}

/** The cards a learner has. Before the first visit ends there is none, though the songbook's list starts with its tune. */
export function earnedSlots(store: { events(course: string): readonly ProgressEvent[] }, course: CourseSpec, today: LocalDate): readonly (EarnedSlot & ShelfSlot)[] {
  if (hasFirstVisit(course) && !firstVisitOver(everyEvent(store, course))) return [];
  return allSlots(store, course, today).filter((slot): slot is EarnedSlot & ShelfSlot => slot.kind === 'earned');
}
