/**
 * The settings the progress rules read. Every default a person might want to change is a
 * value here, so changing a rule is a one-line edit and its test says what moved.
 */
import type { RunKind } from '../core/events';

/** What a checkpoint asks for a pass: enough right, and no more than a few missed by ear. A miss that puts either out of reach ends the try. */
export interface CheckpointRule {
  readonly questions: number;
  readonly right: number;
  /** The most questions by ear a pass may miss. Half a checkpoint is by ear, so a learner who reads well and doesn't listen can't pass on sight alone. */
  readonly earMisses: number;
}

export interface TestRule {
  /** How many questions a test asks. A try that saved its own list has that list's count, whatever this says by then. */
  readonly questions: number;
  /** How many of them are answered by ear, where the section has that many to ask. */
  readonly byEar: number;
  /** The miss that ends the test. */
  readonly missesToFail: number;
  /** The most questions by ear a pass may miss, as a checkpoint has. One more ends the test. */
  readonly earMisses: number;
  /** Tries a card allows in one local day. */
  readonly triesPerDay: number;
  /** Days from the day the checkpoint was passed to the first day the test can be taken. */
  readonly opensAfterDays: number;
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
  /** Whether it counts as the day's lesson for the streak. */
  readonly countsAsDayLesson: boolean;
  /** Whether its misses go into review like any others. */
  readonly missesGoToReview: boolean;
}

/** What a finished run earns. A failed run earns nothing. */
export interface XpRule {
  /** For finishing a run of each kind. A checkpoint and a mastery test earn this only when passed. */
  readonly done: Readonly<Record<RunKind, number>>;
  /** For each question right the first time, on the kinds `countsRights` names. */
  readonly perRight: number;
  readonly countsRights: Readonly<Record<RunKind, boolean>>;
  /** More, on those kinds, when every question was right the first time. */
  readonly clean: number;
}

/** The daily reminder: when it comes, and how far ahead it is set. Times are minutes past midnight. */
export interface ReminderRule {
  /** Days set ahead, today first. Each is set again whenever the app opens, so a learner who stops opening it hears this many and then nothing. */
  readonly days: number;
  /** Automatic's time until the log has enough days to go on. */
  readonly start: number;
  /** Automatic goes by this many of the latest days with a lesson. */
  readonly lookBack: number;
  /** And waits until the log has this many days with a lesson. */
  readonly needs: number;
  /** Automatic's time is rounded down to this many minutes. */
  readonly step: number;
  /** Automatic's time is kept between these two. */
  readonly earliest: number;
  readonly latest: number;
}

export interface ProgressPolicy {
  /** Which runs, once finished, count as the day's lesson and keep the streak. */
  readonly dayLesson: Readonly<Record<RunKind, boolean>>;
  readonly failedCheckpoint: FailedCheckpointRule;
  readonly freezes: FreezeRule;
  /** The pass rule for a checkpoint that brings no rule of its own. */
  readonly checkpoint: CheckpointRule;
  readonly test: TestRule;
  readonly xp: XpRule;
  readonly reminder: ReminderRule;
}

export const POLICY: ProgressPolicy = {
  // A lesson, a review lesson, a practice lesson, or a mastery test that was finished keeps the streak. The warm-up doesn't.
  dayLesson: { lesson: true, checkpoint: true, review: true, practice: true, warmup: false, test: true },
  failedCheckpoint: { inksStop: false, retry: 'at-once', countsAsDayLesson: true, missesGoToReview: true },
  freezes: { atStart: 2, most: 2, lessonDaysToEarn: 7 },
  checkpoint: { questions: 10, right: 8, earMisses: 1 },
  // Half by ear, and four days after the checkpoint, so the card is mastered on what stayed and not on what was just played.
  test: { questions: 12, byEar: 6, missesToFail: 3, earMisses: 1, triesPerDay: 1, opensAfterDays: 4 },
  // Settled 2026-12-19. Nothing extra for the day's first lesson, and no boosts. A mastery test earns its 50 alone: its page has no ledger to say rights on.
  xp: {
    done: { lesson: 10, review: 10, practice: 10, checkpoint: 25, test: 50, warmup: 0 },
    perRight: 1,
    countsRights: { lesson: true, review: true, practice: true, checkpoint: true, test: false, warmup: false },
    clean: 5,
  },
  // Settled 2026-12-21. Automatic by default: 5 PM, then the middle of when the day's first lesson ended over the last 14 days with one, once there are 7.
  reminder: { days: 7, start: 17 * 60, lookBack: 14, needs: 7, step: 15, earliest: 9 * 60, latest: 21 * 60 },
};
