/**
 * The calendar the streak page and the streak build draw: weeks of seven days, Monday
 * first. Pure. Which days were played and which a freeze covered come from the progress
 * rules; nothing here decides a streak.
 */
import { addDays, daysBetween } from '../core/day';
import type { LocalDate } from '../core/day';
import type { ProgressEvent } from '../core/events';
import { lessonDays, streakOn } from '../progress/streak';

/**
 * How a day is drawn. `today` is today with its lesson still to play. `blank` is a day that
 * can't be missed: one to come, or one before the learner's first lesson.
 */
export type Mark = 'done' | 'freeze' | 'miss' | 'today' | 'blank';
export type Week = readonly Mark[];

/** Any Monday. Weeks are counted from it. */
const A_MONDAY: LocalDate = '2024-01-01';

/** A day's place in its week: 0 for Monday, 6 for Sunday. */
export function weekday(day: LocalDate): number {
  return ((daysBetween(A_MONDAY, day) % 7) + 7) % 7;
}

/** The last `count` weeks, oldest first, as they stand on `today`. The last one is this week. */
export function weeksTo(events: readonly ProgressEvent[], today: LocalDate, count: number): readonly Week[] {
  const played = new Set(lessonDays(events).filter((day) => day <= today));
  const covered = new Set(streakOn(events, today).coveredDays);
  const first = [...played].sort()[0];
  const markOf = (day: LocalDate): Mark => {
    if (played.has(day)) return 'done';
    if (day === today) return 'today';
    if (day > today || first === undefined || day < first) return 'blank';
    return covered.has(day) ? 'freeze' : 'miss';
  };
  const monday = addDays(today, -weekday(today));
  return Array.from({ length: count }, (_, week) => Array.from({ length: 7 }, (_, at) => markOf(addDays(monday, (week - count + 1) * 7 + at))));
}

export const playedIn = (week: Week): number => week.filter((mark) => mark === 'done').length;

const WHEN = ['This week', 'Last week', 'Two weeks ago', 'Three weeks ago'] as const;
/** What a week is called. `back` is how many weeks ago it was. */
export const weekName = (back: number): string => WHEN[back] ?? `${back} weeks ago`;

/** A week in words. `days` is how many of its days have come: all seven, but for this week. */
export function weekSaid(week: Week, back: number, days = 7): string {
  const freezes = week.filter((mark) => mark === 'freeze').length;
  const parts = [`${weekName(back)}: ${playedIn(week)} of ${days} ${days === 1 ? 'day' : 'days'} played`];
  // A learner knows a freeze as a rest day: the legend's words beside the rest.
  if (freezes) parts.push(`${freezes} ${freezes === 1 ? 'rest day' : 'rest days'}`);
  if (week.includes('today')) parts.push('today to go');
  return parts.join(', ');
}
