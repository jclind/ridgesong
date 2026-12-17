/**
 * The checkpoint: a section's last lesson, which can be failed.
 *
 * A try ends when every question has been asked, or at the miss that puts a pass out of
 * reach, whichever comes first. With ten questions and eight to pass, that is the third miss,
 * or the second miss by ear. No miss comes back at the end, pass or fail.
 *
 * The score counts each question once. A question is right when no answer to it in the run
 * was a miss. The screen works out the verdict with these functions and writes it in the
 * run's `end` event the moment the try is over. Every later rule reads that event, so a
 * change to the pass rule never rewrites a result a learner was shown.
 */
import type { LocalDate } from '../core/day';
import type { LessonId, ProgressEvent, RunEndEvent, RunId, SectionId } from '../core/events';
import type { QuestionId } from '../core/question-id';
import { POLICY } from './policy';
import type { CheckpointRule, ProgressPolicy } from './policy';
import { answersIn, endsIn, runOfKind } from './runs';

export interface CheckpointScore {
  /** Different questions answered so far. */
  readonly asked: number;
  readonly right: number;
  /** Questions by ear that were missed. 0 when nobody said which questions are by ear. */
  readonly earMissed: number;
}

/** A run's score. `byEar` says which questions are answered by ear. The rules here don't know a question's kind, so the screen hands that in. */
export function checkpointScore(events: readonly ProgressEvent[], runId: RunId, byEar: (id: QuestionId) => boolean = () => false): CheckpointScore {
  const missed = new Map<QuestionId, boolean>();
  for (const answer of answersIn(events)) {
    if (answer.run.id !== runId) continue;
    missed.set(answer.questionId, (missed.get(answer.questionId) ?? false) || !answer.correct);
  }
  const wrong = [...missed].filter(([, wasMissed]) => wasMissed).map(([id]) => id);
  return { asked: missed.size, right: missed.size - wrong.length, earMissed: wrong.filter(byEar).length };
}

export interface CheckpointVerdict {
  /** True once the try is over: every question asked, or too many missed. A verdict before that is not final. */
  readonly complete: boolean;
  readonly passed: boolean;
}

/** Whether a try is over, and whether it passed. Where the misses fall makes one difference: only so many may be by ear. */
export function checkpointVerdict(score: CheckpointScore, rule: CheckpointRule = POLICY.checkpoint): CheckpointVerdict {
  const asked = score.asked >= rule.questions;
  const byEar = score.earMissed > rule.earMisses;
  const outOfReach = byEar || score.asked - score.right > rule.questions - rule.right;
  return { complete: asked || outOfReach, passed: asked && !byEar && score.right >= rule.right };
}

/** Whether a failed try was lost by ear: more missed by ear than a pass allows, with the count of rights still in reach. */
export function lostByEar(score: CheckpointScore, rule: CheckpointRule = POLICY.checkpoint): boolean {
  return score.earMissed > rule.earMisses && score.asked - score.right <= rule.questions - rule.right;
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
