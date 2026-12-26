/**
 * The events the progress log is made of. The log is the only thing stored; the streak,
 * the freezes, and test attempts are worked out from it. CONTRACTS.md has the rules.
 */
import type { LocalDate } from './day';
import type { QuestionId } from './question-id';

/** Unique across tabs, browsers, and devices. Merging two logs goes by this. */
export type EventId = string;
/** One sitting: a lesson, a test try, a review lesson. Made with `newId` when the sitting starts. */
export type RunId = string;
/** A section's ID in the course data, unique within the course and never reused. */
export type SectionId = string;
/** A lesson's ID in the course data, unique within the course and never reused. */
export type LessonId = string;

/**
 * How a rewritten section keeps the progress made in the one it replaced. Saved events are
 * never changed, so the new section says what the old IDs count as, and the progress rules
 * read that when they work out the path. CONTRACTS.md, "Course changes", has the rules.
 */
/** One section a new section stands in for. */
export interface Replaced {
  /** The old section's ID, which the log's events still name. */
  readonly section: SectionId;
  /**
   * What each old lesson counts as: a lesson of the new section, finished when the old one
   * was, or `null` for an old lesson the new section has nothing like. Every lesson the old
   * section shipped with is listed, so none is left out by accident.
   */
  readonly lessons: Readonly<Record<LessonId, LessonId | null>>;
  /** True when passing the old section's checkpoint finishes the whole new section, and a mastered old card is a mastered new one. */
  readonly whole?: boolean;
}

const ID_BYTES = 9;

/** True for the exact shape of an ID made by `newId`. Used for IDs from addresses. */
export function isNewId(value: string): boolean {
  return /^[A-Za-z0-9_-]{12}$/.test(value);
}

/**
 * A new event or run ID: 72 random bits as 12 URL-safe characters.
 * `fill` exists so a test can make IDs it can predict.
 */
export function newId(fill: (bytes: Uint8Array<ArrayBuffer>) => void = (bytes) => void crypto.getRandomValues(bytes)): string {
  const bytes = new Uint8Array(new ArrayBuffer(ID_BYTES));
  fill(bytes);
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
}

/**
 * What the learner was doing when an event happened.
 * A checkpoint is a section's last lesson. A test and a practice lesson belong to a
 * section's card. The warm-up and the daily review lesson belong to the course as a whole.
 */
export type Run =
  | { readonly kind: 'warmup'; readonly id: RunId }
  | { readonly kind: 'lesson'; readonly id: RunId; readonly section: SectionId; readonly lesson: LessonId }
  | { readonly kind: 'checkpoint'; readonly id: RunId; readonly section: SectionId; readonly lesson: LessonId }
  | { readonly kind: 'review'; readonly id: RunId }
  | { readonly kind: 'practice'; readonly id: RunId; readonly section: SectionId }
  | { readonly kind: 'test'; readonly id: RunId; readonly section: SectionId };

export type RunKind = Run['kind'];

/** Every run kind this build writes. A log can hold others, written by a newer build. */
export const RUN_KINDS = ['warmup', 'lesson', 'checkpoint', 'review', 'practice', 'test'] as const satisfies readonly RunKind[];

/** True for a run kind this build knows. A rule that reads by run kind skips the rest. */
export function isRunKind(kind: unknown): kind is RunKind {
  return (RUN_KINDS as readonly unknown[]).includes(kind);
}

/** What the store adds to every event at the moment it happens. */
export interface EventStamp {
  readonly id: EventId;
  /** The effective local date, from `dayOf`. Rules read this and never recompute it. */
  readonly day: LocalDate;
  /** The device clock in epoch milliseconds, kept as it was, even when `day` was held at the last stored date. */
  readonly at: number;
}

/**
 * What the learner gave for a question: the tile or name they picked, the tiles they picked
 * for a change named by ear, one for each chord in order, or the keys they pressed, as MIDI
 * numbers in the order pressed, one list for each chord of a change. For a change built on
 * the keys, the list holds each chord as first checked, and stops at the chord that settled
 * the question.
 */
export type Given = { readonly label: string } | { readonly labels: readonly string[] } | { readonly keys: readonly (readonly number[])[] };

/** One question settled. Written the moment the answer is given, not at the end of the run. */
export interface AnswerEvent extends EventStamp {
  readonly type: 'answer';
  readonly run: Run;
  readonly questionId: QuestionId;
  /** False for a miss, whatever the screen then lets the learner do to fix it. */
  readonly correct: boolean;
  /** What was given, when the screen knows. Older builds wrote none, so read it with `givenOf`. */
  readonly given?: Given;
  /** Milliseconds from the question showing to its answer, when the screen knows. */
  readonly ms?: number;
}

/**
 * The answer's `given`, or `null` when it has none or holds a shape this build can't read.
 * Events are kept as they were written, so a newer build's shape can turn up here.
 */
export function givenOf(event: AnswerEvent): Given | null {
  const given: unknown = event.given;
  if (typeof given !== 'object' || given === null) return null;
  if ('label' in given && typeof given.label === 'string') return { label: given.label };
  if ('labels' in given && Array.isArray(given.labels) && given.labels.every((label: unknown) => typeof label === 'string')) return { labels: given.labels as string[] };
  const keys = 'keys' in given ? given.keys : undefined;
  if (Array.isArray(keys) && keys.every((chord: unknown) => Array.isArray(chord) && chord.every((midi: unknown) => Number.isInteger(midi)))) return { keys: keys as number[][] };
  return null;
}

/**
 * `completed` is for runs nobody can fail: warm-up, lesson, review, practice.
 * `passed` and `failed` are for a checkpoint and a test.
 */
export type RunResult = 'completed' | 'passed' | 'failed';

/**
 * A run reached its end. A test with no end event by the end of its day counts as failed;
 * nothing is written for that.
 */
export interface RunEndEvent extends EventStamp {
  readonly type: 'end';
  readonly run: Run;
  readonly result: RunResult;
}

/** One question on a run's saved list. `choices` are a label question's answer tiles, in the order shown. */
export interface ListedQuestion {
  readonly id: QuestionId;
  readonly choices?: readonly string[];
  /** True for one that comes back from an earlier lesson. */
  readonly review?: boolean;
}

/**
 * The questions a run asks, in order. Written once, when the run shows its first question,
 * so a reload, a clock change, or a new build asks the same ones. A run with no such event
 * builds its list the older way, from its ID and the log.
 */
export interface RunStartEvent extends EventStamp {
  readonly type: 'start';
  readonly run: Run;
  readonly questions: readonly ListedQuestion[];
}

export type ProgressEvent = AnswerEvent | RunEndEvent | RunStartEvent;

/** An event before the store stamps it. Screens hand these to `Store.record`. */
export type EventDraft = Omit<AnswerEvent, keyof EventStamp> | Omit<RunEndEvent, keyof EventStamp> | Omit<RunStartEvent, keyof EventStamp>;
