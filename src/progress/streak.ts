/**
 * The streak and its freezes, worked out from the log every time. Nothing here is stored.
 *
 * A day with a finished lesson raises the streak by one. A missed day uses a freeze, which
 * keeps the number and doesn't raise it. With no freeze left, a missed day ends the streak.
 * A freeze comes back after seven days with a lesson, counted only while fewer than two
 * are held. A missed day doesn't reset that count. It adds nothing to it.
 */
import { addDays } from '../core/day';
import type { LocalDate } from '../core/day';
import type { ProgressEvent } from '../core/events';
import { POLICY } from './policy';
import type { ProgressPolicy } from './policy';
import { endsIn, knownRun } from './runs';

/** True when a finished run counts as the day's lesson. */
export function countsAsDayLesson(event: ProgressEvent, policy: ProgressPolicy = POLICY): boolean {
  if (event.type !== 'end') return false;
  const run = knownRun(event);
  if (!run || !policy.dayLesson[run.kind]) return false;
  if (run.kind === 'checkpoint') return event.result === 'passed' || (event.result === 'failed' && policy.failedCheckpoint.countsAsDayLesson);
  // A test ends passed or failed. If the policy ever counts one, a finished try counts either way.
  if (run.kind === 'test') return event.result !== 'completed';
  return event.result === 'completed';
}

/** The days that have a lesson, oldest first. They are read from each event's stored day and nothing else. */
export function lessonDays(events: readonly ProgressEvent[], policy: ProgressPolicy = POLICY): readonly LocalDate[] {
  const days = new Set<LocalDate>();
  for (const event of endsIn(events)) if (countsAsDayLesson(event, policy)) days.add(event.day);
  return [...days].sort();
}

/**
 * True when a run's `end` is the one that gave its day a lesson. `before` is the log as it
 * stood when the run ended. Ask at that moment: later, two ends on one day can't be put in
 * order, because the device's clock may have been set back between them.
 */
export function keepsTheDay(before: readonly ProgressEvent[], ended: ProgressEvent, policy: ProgressPolicy = POLICY): boolean {
  return countsAsDayLesson(ended, policy) && !lessonDays(before, policy).includes(ended.day);
}

/** True when no day before `day` has ever had a lesson, so the learner's first is still to come, or was on `day`. */
export function firstDay(events: readonly ProgressEvent[], day: LocalDate): boolean {
  return lessonDays(events).every((one) => one >= day);
}

export interface Streak {
  /** The streak's number. 0 when there is none. */
  readonly current: number;
  /** True when today already has its lesson. When false, `current` stands as of yesterday and today can still extend it. */
  readonly todayDone: boolean;
  /** Freezes held now. */
  readonly freezes: number;
  /** Days with a lesson still needed for the next freeze, or `null` while the most are held. */
  readonly nextFreezeIn: number | null;
  /** The missed days a freeze covered in the current streak, oldest first. */
  readonly frozenDays: readonly LocalDate[];
  /** Every missed day a freeze has ever covered, streaks that later ended included. For a calendar. */
  readonly coveredDays: readonly LocalDate[];
  /** The longest the streak has been. */
  readonly best: number;
}

/**
 * The streak as it stands on `today`. Missed days are taken in date order, from the first
 * day with a lesson up to yesterday. Today isn't missed until it is over. Events dated
 * after `today` are left out.
 */
export function streakOn(events: readonly ProgressEvent[], today: LocalDate, policy: ProgressPolicy = POLICY): Streak {
  const rule = policy.freezes;
  const days = lessonDays(events, policy).filter((day) => day <= today);
  const withLesson = new Set(days);
  let current = 0;
  let best = 0;
  let freezes = Math.min(rule.atStart, rule.most);
  let earned = 0;
  let frozenDays: LocalDate[] = [];
  const coveredDays: LocalDate[] = [];
  const first = days[0];
  // Once a streak ends, skip empty dates straight to the next lesson day.
  let next = 0;
  for (let day = first; day !== undefined && day <= today; day = current === 0 ? days[next] : addDays(day, 1)) {
    if (withLesson.has(day)) {
      next += 1;
      current += 1;
      best = Math.max(best, current);
      if (freezes < rule.most) {
        earned += 1;
        if (earned >= rule.lessonDaysToEarn) {
          freezes += 1;
          earned = 0;
        }
      }
    } else if (day < today && current > 0) {
      if (freezes > 0) {
        freezes -= 1;
        frozenDays.push(day);
        coveredDays.push(day);
      } else {
        current = 0;
        frozenDays = [];
      }
    }
  }
  return {
    current,
    todayDone: withLesson.has(today),
    freezes,
    nextFreezeIn: freezes < rule.most ? rule.lessonDaysToEarn - earned : null,
    frozenDays,
    coveredDays,
    best,
  };
}
