/**
 * The daily reminder: which of the coming days get one, at what time, and what each is
 * about. Worked out from the log every time, like the streak, so nothing records what was
 * sent. The shell sets the days this hands back, and sets them again whenever the app
 * opens or the log changes.
 *
 * A day that has its lesson gets nothing, and nothing comes before the first lesson. Each
 * later day is read as if no lesson comes before it, so day 3 knows the freezes days 1 and
 * 2 would use.
 */
import { addDays, minuteOfDay } from '../core/day';
import type { LocalDate } from '../core/day';
import type { ProgressEvent, SectionId } from '../core/events';
import { testFree, testOpens } from './mastery';
import { lessonsDone } from './path';
import type { SectionOutline } from './path';
import { POLICY } from './policy';
import type { ProgressPolicy } from './policy';
import { countsAsDayLesson, lessonDays, streakOn } from './streak';
import { endsIn } from './runs';

/**
 * What a day's reminder is about. `ends`: the streak ends at midnight without a lesson,
 * since no freeze is left to cover the day. `keeps`: there is a streak and a freeze. `next`:
 * there is no streak. `test`: a mastery test is open, said on the first day without a
 * lesson since it opened.
 */
export type ReminderKind = 'ends' | 'keeps' | 'next' | 'test';

export interface ReminderDay {
  readonly day: LocalDate;
  /** Minutes past midnight. */
  readonly minute: number;
  readonly kind: ReminderKind;
  /** The streak going into the day, 0 when there is none. */
  readonly streak: number;
  /** For `test`, the section whose test is open. Otherwise `null`. */
  readonly section: SectionId | null;
}

/**
 * The time Automatic works out to, in minutes past midnight: when the day's first lesson
 * usually ends. It takes the latest days with a lesson, the earlier middle one of their
 * times so a late night doesn't move it, rounds it down, and keeps it in the day's hours.
 * Until the log has enough days, the rule's starting time. `timeZone` is for tests.
 */
export function automaticMinute(events: readonly ProgressEvent[], policy: ProgressPolicy = POLICY, timeZone?: string): number {
  const rule = policy.reminder;
  const first = new Map<LocalDate, number>();
  for (const end of endsIn(events)) {
    if (!countsAsDayLesson(end, policy)) continue;
    const seen = first.get(end.day);
    if (seen === undefined || end.at < seen) first.set(end.day, end.at);
  }
  if (first.size < rule.needs) return rule.start;
  const times = [...first.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(-rule.lookBack)
    .map(([, at]) => minuteOfDay(at, timeZone))
    .sort((a, b) => a - b);
  const middle = times[Math.floor((times.length - 1) / 2)] ?? rule.start;
  const rounded = middle - (middle % rule.step);
  return Math.min(rule.latest, Math.max(rule.earliest, rounded));
}

/**
 * The first day a section's test is said in a reminder: the day it opens, or the first day
 * after that without a lesson. `null` when the log holds no opening.
 */
function testSaidOn(events: readonly ProgressEvent[], section: SectionOutline, days: ReadonlySet<LocalDate>, policy: ProgressPolicy): LocalDate | null {
  let day = testOpens(events, section, policy.test);
  while (day !== null && days.has(day)) day = addDays(day, 1);
  return day;
}

/**
 * The reminders to set, the rule's number of them, today first when today gets one. `now` is the minute past midnight it is today, so a
 * time already gone skips today. `minute` is the time each comes at: the one the learner
 * set, or `automaticMinute`. `sections` are the course's, for the mastery test.
 */
export function reminderDays(events: readonly ProgressEvent[], today: LocalDate, now: number, minute: number, sections: readonly SectionOutline[], policy: ProgressPolicy = POLICY): readonly ReminderDay[] {
  const played = lessonDays(events, policy);
  if (played.length === 0) return [];
  const days = new Set(played);
  // A card is won when every lesson of its section is done, and only a won card has a test.
  const won = sections.filter((section) => lessonsDone(events, section, policy).size === section.lessons.length);
  const said = new Map(won.map((section) => [section.id, testSaidOn(events, section, days, policy)]));
  const out: ReminderDay[] = [];
  // Usually only today can already have its lesson. A clock set back can leave days ahead with one too, so look on until the week is full.
  for (let i = 0; out.length < policy.reminder.days && i < policy.reminder.days + 366; i += 1) {
    const day = addDays(today, i);
    if (days.has(day) || (i === 0 && now >= minute)) continue;
    const { current, freezes } = streakOn(events, day, policy);
    const test = won.find((section) => said.get(section.id) === day && testFree(events, section, day, policy.test));
    const kind: ReminderKind = test ? 'test' : current === 0 ? 'next' : freezes === 0 ? 'ends' : 'keeps';
    out.push({ day, minute, kind, streak: current, section: test?.id ?? null });
  }
  return out;
}
