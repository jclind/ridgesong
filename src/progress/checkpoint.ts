/**
 * The checkpoint: a section's last lesson, which can be failed.
 *
 * The score counts each question once. A question is right when no answer to it in the run
 * was a miss, so a missed question that comes back and is then answered right stays a miss.
 * The screen works out the verdict with these functions and writes it in the run's `end`
 * event. Every later rule reads that event, so a change to the pass rule never rewrites a
 * result a learner was shown.
 */
import type { LocalDate } from '../core/day';
import type { LessonId, ProgressEvent, RunEndEvent, RunId, SectionId } from '../core/events';
import type { QuestionId, SkillOf } from '../core/question-id';
import { POLICY } from './policy';
import type { CheckpointRule, ProgressPolicy } from './policy';
import { answersIn, endsIn, runOfKind } from './runs';

export interface PartScore {
  readonly asked: number;
  readonly right: number;
}

export interface CheckpointScore {
  /** Different questions answered so far. */
  readonly asked: number;
  readonly right: number;
  /** The same two counts for each part a question was sorted into. A question no part claims is in none. */
  readonly parts: Readonly<Record<string, PartScore>>;
}

/** A run's score. `partOf` sorts a question into a part, such as spelling or listening; the engine supplies it. */
export function checkpointScore(events: readonly ProgressEvent[], runId: RunId, partOf: SkillOf): CheckpointScore {
  const missed = new Map<QuestionId, boolean>();
  for (const answer of answersIn(events)) {
    if (answer.run.id !== runId) continue;
    missed.set(answer.questionId, (missed.get(answer.questionId) ?? false) || !answer.correct);
  }
  const parts: Record<string, { asked: number; right: number }> = {};
  let right = 0;
  for (const [questionId, wasMissed] of missed) {
    if (!wasMissed) right += 1;
    const part = partOf(questionId);
    if (part === null) continue;
    const score = (parts[part] ??= { asked: 0, right: 0 });
    score.asked += 1;
    if (!wasMissed) score.right += 1;
  }
  return { asked: missed.size, right, parts };
}

export interface CheckpointVerdict {
  /** True once every question has been answered. A verdict before that is not final. */
  readonly complete: boolean;
  readonly passed: boolean;
}

/** Whether a score passes: enough right overall, and enough right in every part the rule names. */
export function checkpointVerdict(score: CheckpointScore, rule: CheckpointRule = POLICY.checkpoint): CheckpointVerdict {
  const complete = score.asked >= rule.questions;
  const parts = Object.entries(rule.parts).every(([part, least]) => (score.parts[part]?.right ?? 0) >= least);
  return { complete, passed: complete && score.right >= rule.right && parts };
}

/** Whether a finished checkpoint brings its missed questions back at the end. A passed one does, as a lesson does. */
export function missesReturn(passed: boolean, policy: ProgressPolicy = POLICY): boolean {
  return passed || policy.failedCheckpoint.missesReturnAtEnd;
}

/** The `end` events of one checkpoint, oldest first. */
export function checkpointEnds(events: readonly ProgressEvent[], section: SectionId, lesson: LessonId): readonly RunEndEvent[] {
  return endsIn(events).filter((event) => {
    const run = runOfKind(event, 'checkpoint');
    return run !== null && run.section === section && run.lesson === lesson;
  });
}

/** Whether a checkpoint can be started on `today`. A passed one always can. A failed one follows the retry setting. */
export function mayTakeCheckpoint(events: readonly ProgressEvent[], section: SectionId, lesson: LessonId, today: LocalDate, policy: ProgressPolicy = POLICY): boolean {
  if (policy.failedCheckpoint.retry === 'at-once') return true;
  const ends = checkpointEnds(events, section, lesson);
  if (ends.some((event) => event.result === 'passed')) return true;
  return !ends.some((event) => event.result === 'failed' && event.day === today);
}

/**
 * The events review should read. With the default policy that is every event. If a failed
 * checkpoint's misses are set to stay out of review, the answers of every failed
 * checkpoint run are left out.
 */
export function eventsForReview(events: readonly ProgressEvent[], policy: ProgressPolicy = POLICY): readonly ProgressEvent[] {
  if (policy.failedCheckpoint.missesGoToReview) return events;
  const failed = new Set<RunId>();
  for (const event of endsIn(events)) if (runOfKind(event, 'checkpoint') && event.result === 'failed') failed.add(event.run.id);
  return events.filter((event) => !(event.type === 'answer' && failed.has(event.run.id)));
}
