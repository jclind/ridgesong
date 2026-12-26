/** What a learner has saved, in the three numbers they know it by. You, Settings, and the offer of an account all count it the same way. */
import type { Ctx } from '../core/controller';
import type { CourseSpec } from '../engine/course';
import { firstVisitOver, lessonsDone } from '../progress/path';
import { streakOn } from '../progress/streak';
import { slotsOf } from '../songbook/slots';

export interface Saved {
  readonly lessons: number;
  readonly cards: number;
  readonly streak: number;
}

export function savedOf(ctx: Pick<Ctx, 'store'>, course: CourseSpec): Saved {
  const events = ctx.store.events(course.id);
  const today = ctx.store.today();
  const lessons = course.sections.reduce((sum, section) => sum + lessonsDone(events, section).size, 0);
  // Before the first visit ends there is no card, though the songbook's list starts with its tune.
  const cards = course.warmup && !firstVisitOver(events) ? 0 : slotsOf(events, course, today).filter((slot) => slot.kind === 'earned').length;
  return { lessons, cards, streak: streakOn(events, today).current };
}

export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** A streak with its article: `a 12 day streak`, and `an 8`, `an 11`, or `an 18 day streak`, as it is said aloud. */
export const aStreak = (days: number): string => `${/^(8|11(\d{3})*$|18(\d{3})*$)/.test(String(days)) ? 'an' : 'a'} ${days} day streak`;
/** The three numbers as words, for the line after a restore and for a screen reader. */
export const savedSaid = ({ lessons, cards, streak }: Saved): string => `${count(lessons, 'lesson')}, ${count(cards, 'card')}, ${aStreak(streak)}`;
