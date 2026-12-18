/**
 * What one finished lesson came to, read from its saved events. Pure, so a reload shows
 * the same numbers.
 */
import type { LocalDate } from '../core/day';
import type { LessonId, ProgressEvent, RunId, SectionId } from '../core/events';

export interface LessonStats {
  /** False for a failed checkpoint. */
  readonly passed: boolean;
  /** `null` for a review, which is about every section. */
  readonly section: SectionId | null;
  /** `null` for a practice lesson or a review, which is no one lesson of a section. */
  readonly lesson: LessonId | null;
  /** The day the lesson was finished on. */
  readonly day: LocalDate;
  /** Questions whose first try was right. */
  readonly right: number;
  readonly total: number;
  /** Seconds spent, with a long gap cut short. */
  readonly seconds: number;
}

/** The longest one question can count for, in ms. A lesson left open over lunch, or picked up the next day, isn't timed by the gap. */
export const LONGEST = 120_000;

/** The numbers for a run that finished a lesson, a checkpoint, a practice lesson, or a review, or `null` for one that didn't. */
export function statsOf(events: readonly ProgressEvent[], runId: RunId): LessonStats | null {
  const own = events.filter((event) => event.run.id === runId);
  const ended = own.find((event) => event.type === 'end');
  if (!ended || ended.run.kind === 'warmup' || ended.run.kind === 'test') return null;
  const tried = new Set<string>();
  const missed = new Set<string>();
  const listed = new Set<string>();
  for (const event of own) {
    if (event.type === 'start') for (const question of event.questions) listed.add(question.id);
    if (event.type !== 'answer') continue;
    tried.add(event.questionId);
    // A missed question comes back until it's right, so any miss means the first try was one.
    if (!event.correct) missed.add(event.questionId);
  }
  const asked = listed.size ? [...listed] : [...tried];
  const right = asked.filter((id) => tried.has(id) && !missed.has(id)).length;
  // In clock order, so a clock set back partway can't take time off. The guess at a card's
  // tune is saved on its checkpoint's run too, and isn't one of its questions.
  const times = own.filter((event) => event.type !== 'answer' || asked.includes(event.questionId)).map((event) => event.at).sort((a, b) => a - b);
  let spent = 0;
  for (let i = 1; i < times.length; i++) spent += Math.min(LONGEST, (times[i] ?? 0) - (times[i - 1] ?? 0));
  return { passed: ended.type === 'end' && ended.result !== 'failed', section: 'section' in ended.run ? ended.run.section : null, lesson: 'lesson' in ended.run ? ended.run.lesson : null, day: ended.day, right, total: asked.length, seconds: Math.round(spent / 1000) };
}

/** A mastery test that ended, as the streak page needs it: the day it ended on, and no numbers. `null` for any other run. */
export function testEnd(events: readonly ProgressEvent[], runId: RunId): LessonStats | null {
  const ended = events.find((event) => event.type === 'end' && event.run.id === runId && event.run.kind === 'test');
  if (!ended || ended.type !== 'end' || ended.run.kind !== 'test') return null;
  return { passed: ended.result !== 'failed', section: ended.run.section, lesson: null, day: ended.day, right: 0, total: 0, seconds: 0 };
}

/** Seconds as a clock shows them: `2:05`. */
export const clockTime = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
