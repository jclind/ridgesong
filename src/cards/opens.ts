/**
 * When a section's mastery test opens, as the songbook and the end of a checkpoint both say
 * it: the test button's star, hollow, and the day by its name. And which card's win is
 * followed by the page that says what the test is.
 */
import { addDays } from '../core/day';
import type { LocalDate } from '../core/day';
import { weekday } from '../streak/weeks';

/** The test button's star, hollow while there's no try to take. */
export const HOLLOW = '<svg class="star88" width="20" height="20" viewBox="0 0 22 22" aria-hidden="true"><path d="M11 2.2l2.7 5.5 6 .9-4.35 4.25 1 6L11 16l-5.35 2.85 1-6L2.3 8.6l6-.9z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
/** True for the card whose win is followed by the page that says what a mastery test is. It is the course's first, so a learner is told once, and a section with no test tells of none. */
export const tellsOfTest = (course: { readonly sections: readonly { readonly id: string }[] }, section: { readonly id: string; readonly test?: false }): boolean => section.test !== false && course.sections[0]?.id === section.id;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
/** The day a test opens, `days` after `today`, by its name. The wait is shorter than a week, so the name says which day. */
export function opensOn(today: LocalDate, days: number): string {
  if (days === 1) return 'tomorrow';
  return WEEKDAYS[weekday(addDays(today, days))] ?? 'soon';
}
