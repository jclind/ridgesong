/**
 * The settings the progress rules read. Every default a person might want to change is a
 * value here, so changing a rule is a one-line edit and its test says what moved.
 */
import type { RunKind } from '../core/events';

/** What a checkpoint asks for a pass: enough right overall, and enough right in each named part. */
export interface CheckpointRule {
  readonly questions: number;
  readonly right: number;
  /** The least right answers in a part, by the part's name. A part not named here has no floor. */
  readonly parts: Readonly<Record<string, number>>;
}

export interface TestRule {
  readonly questions: number;
  /** The miss that ends the test. */
  readonly missesToFail: number;
  /** Tries a card allows in one local day. */
  readonly triesPerDay: number;
}

export interface FreezeRule {
  /** Freezes a learner starts with. */
  readonly atStart: number;
  /** The most a learner can hold. */
  readonly most: number;
  /** Days with a lesson that earn one back. */
  readonly lessonDaysToEarn: number;
}

/** What happens when a checkpoint is failed. */
export interface FailedCheckpointRule {
  /** Whether the checkpoint's stop on the path is inked anyway. */
  readonly inksStop: boolean;
  /** When it can be taken again. */
  readonly retry: 'at-once' | 'next-day';
  /** Whether its missed questions come back at the end, as a lesson's do. */
  readonly missesReturnAtEnd: boolean;
  /** Whether it counts as the day's lesson for the streak. */
  readonly countsAsDayLesson: boolean;
  /** Whether its misses go into review like any others. */
  readonly missesGoToReview: boolean;
}

export interface ProgressPolicy {
  /** Which runs, once finished, count as the day's lesson and keep the streak. */
  readonly dayLesson: Readonly<Record<RunKind, boolean>>;
  readonly failedCheckpoint: FailedCheckpointRule;
  readonly freezes: FreezeRule;
  /** The pass rule for a checkpoint that brings no rule of its own. */
  readonly checkpoint: CheckpointRule;
  readonly test: TestRule;
}

export const POLICY: ProgressPolicy = {
  // A lesson, a review lesson, or a practice lesson keeps the streak. The warm-up and a test don't.
  dayLesson: { lesson: true, checkpoint: true, review: true, practice: true, warmup: false, test: false },
  failedCheckpoint: { inksStop: false, retry: 'at-once', missesReturnAtEnd: false, countsAsDayLesson: true, missesGoToReview: true },
  freezes: { atStart: 2, most: 2, lessonDaysToEarn: 7 },
  checkpoint: { questions: 10, right: 8, parts: { spelling: 4, listening: 2 } },
  test: { questions: 20, missesToFail: 2, triesPerDay: 1 },
};
