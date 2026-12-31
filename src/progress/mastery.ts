/**
 * The mastery test's tries, worked out from the log.
 *
 * A try is one `test` run. It belongs to the day of its first answer, and it is used the
 * moment that answer is given: opening the intro writes nothing. Each answer is saved as
 * it is given, so a try that is closed or reloaded resumes at the next question the same
 * day. A try that isn't finished when its day ends has failed. Nothing is written for that.
 */
import { addDays, daysBetween } from '../core/day';
import type { LocalDate } from '../core/day';
import type { AnswerEvent, ProgressEvent, RunId, SectionId } from '../core/events';
import type { QuestionId } from '../core/question-id';
import { wholeFrom } from './path';
import type { SectionOutline } from './path';
import { POLICY } from './policy';
import type { TestRule } from './policy';
import { answersIn, byTime, endsIn, runOfKind } from './runs';

export type TryVerdict = 'passed' | 'failed' | 'open';

export interface TestTry {
  readonly runId: RunId;
  readonly section: SectionId;
  /** The day of the try's first answer. The try belongs to this day whatever happens later. */
  readonly day: LocalDate;
  /** Questions answered. The next question to ask is this number, counting from 0. */
  readonly answered: number;
  readonly misses: number;
  /** Misses that were by ear. 0 when nobody said which questions are by ear. */
  readonly earMisses: number;
  /** `open` only on the try's own day, and only while it can still go either way. */
  readonly verdict: TryVerdict;
  /** True when the run's `end` event is in the log. When false and the verdict is decided, the screen writes it, on the try's own day only. */
  readonly recorded: boolean;
}

/** The answers that count, in order. A question counts once, by its first answer: two tabs can each save one before either hears of the other's. */
function counted(answers: readonly AnswerEvent[]): readonly AnswerEvent[] {
  const seen = new Set<QuestionId>();
  return [...answers].sort(byTime).filter(({ questionId }) => !seen.has(questionId) && Boolean(seen.add(questionId)));
}

/**
 * Every try at a section's test, in the order they started.
 *
 * A try's verdict is its `end` event's result when it has one. Without one: failed at the
 * miss that ends the test, passed once every question is answered, failed when its day is
 * over, and open otherwise. Only answers given on the try's own day count toward it.
 *
 * `byEar` says which questions are answered by ear, for the limit on misses by ear. These
 * rules don't know a question's kind, so the test's screen hands it in, and writes the
 * `end` the moment an answer decides the try. Every other reader finds that `end`.
 *
 * A try has as many questions as the list it saved when it started, so one begun under an
 * older rule ends where its own list does. The rule's count stands in for a try with no list,
 * and for one with an answer its list doesn't hold: a build that can't read a saved list asks
 * its own, which is as long as the rule says.
 */
export function testTries(events: readonly ProgressEvent[], section: SectionId, today: LocalDate, rule: TestRule = POLICY.test, byEar: (id: QuestionId) => boolean = () => false): readonly TestTry[] {
  const byRun = new Map<RunId, AnswerEvent[]>();
  for (const answer of answersIn(events)) {
    const run = runOfKind(answer, 'test');
    if (!run || run.section !== section) continue;
    let answers = byRun.get(run.id);
    if (!answers) byRun.set(run.id, (answers = []));
    answers.push(answer);
  }
  const results = new Map<RunId, 'passed' | 'failed'>();
  for (const end of endsIn(events)) {
    const run = runOfKind(end, 'test');
    if (run && run.section === section && end.result !== 'completed' && !results.has(run.id)) results.set(run.id, end.result);
  }
  const lists = new Map<RunId, ReadonlySet<QuestionId>>();
  for (const event of events) {
    if (event.type !== 'start') continue;
    const run = runOfKind(event, 'test');
    if (run && run.section === section && !lists.has(run.id)) lists.set(run.id, new Set(event.questions.map(({ id }) => id)));
  }
  const tries: (TestTry & { readonly startedAt: number })[] = [];
  for (const [runId, all] of byRun) {
    const first = all.reduce((early, answer) => (answer.day < early.day || (answer.day === early.day && byTime(answer, early) < 0) ? answer : early));
    const own = counted(all.filter((answer) => answer.day === first.day));
    const misses = own.filter((answer) => !answer.correct).length;
    const earMisses = own.filter((answer) => !answer.correct && byEar(answer.questionId)).length;
    const result = results.get(runId);
    const list = lists.get(runId);
    const length = list?.size && own.every(({ questionId }) => list.has(questionId)) ? list.size : rule.questions;
    const verdict: TryVerdict = result ?? (misses >= rule.missesToFail || earMisses > rule.earMisses ? 'failed' : own.length >= length ? 'passed' : first.day < today ? 'failed' : 'open');
    tries.push({ runId, section, day: first.day, answered: own.length, misses, earMisses, verdict, recorded: result !== undefined, startedAt: first.at });
  }
  tries.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.startedAt - b.startedAt || (a.runId < b.runId ? -1 : 1)));
  return tries.map((item): TestTry => ({ runId: item.runId, section: item.section, day: item.day, answered: item.answered, misses: item.misses, earMisses: item.earMisses, verdict: item.verdict, recorded: item.recorded }));
}

export type TestStatus =
  /** Today's try is unused. The test can start. */
  | { readonly state: 'ready' }
  /** Today's try is under way. Resume it at `try.answered`. */
  | { readonly state: 'resume'; readonly try: TestTry }
  /** Today's tries are used. `try` is the last one, with its verdict. */
  | { readonly state: 'used'; readonly try: TestTry };

/**
 * Where a section's test stands on `today`: one try per card per local day, unless the rule
 * allows more. A screen with a try open asks this before it records each answer, as well as
 * `testTry`: `used` with another run's ID means the day's try was settled in another tab.
 */
export function testStatus(events: readonly ProgressEvent[], section: SectionId, today: LocalDate, rule: TestRule = POLICY.test): TestStatus {
  const todays = testTries(events, section, today, rule).filter((item) => item.day === today);
  // Two tabs can each start a try before either has answered. Once the day's tries are decided, one still open in the other tab is not a way to go on.
  const decided = todays.filter((item) => item.verdict !== 'open');
  const last = decided[decided.length - 1];
  if (last && decided.length >= rule.triesPerDay) return { state: 'used', try: last };
  const open = todays.find((item) => item.verdict === 'open');
  if (open) return { state: 'resume', try: open };
  return { state: 'ready' };
}

/**
 * One try, by its run ID, for the screen that has it open. `null` while the run has no
 * answer yet. A screen asks this before it records each answer: a try left open past
 * midnight comes back `failed` with yesterday's `day`, and the screen shows that day's
 * miss screen without recording anything, so today's try stays unused.
 */
export function testTry(events: readonly ProgressEvent[], section: SectionId, runId: RunId, today: LocalDate, rule: TestRule = POLICY.test, byEar?: (id: QuestionId) => boolean): TestTry | null {
  return testTries(events, section, today, rule, byEar).find((item) => item.runId === runId) ?? null;
}

/**
 * The first day a section's test can be taken: so many days after its checkpoint was first
 * passed, or the checkpoint of a section it replaces whole. `null` when the log holds no such
 * pass, which leaves the test to whatever else says the section is done.
 */
export function testOpens(events: readonly ProgressEvent[], section: SectionOutline, rule: TestRule = POLICY.test): LocalDate | null {
  const own = new Set<SectionId>([section.id, ...wholeFrom(section)]);
  let passed: LocalDate | null = null;
  for (const end of endsIn(events)) {
    const run = runOfKind(end, 'checkpoint');
    if (run && own.has(run.section) && end.result === 'passed' && (passed === null || end.day < passed)) passed = end.day;
  }
  return passed === null ? null : addDays(passed, rule.opensAfterDays);
}

/**
 * How many days are left before a section's test opens, and 0 once it has. A try under way
 * today goes on whatever this says: it was begun when the test was open to it.
 */
export function testWaits(events: readonly ProgressEvent[], section: SectionOutline, today: LocalDate, rule: TestRule = POLICY.test): number {
  const opens = section.test === false ? null : testOpens(events, section, rule);
  if (opens === null || opens <= today) return 0;
  return testStatus(events, section.id, today, rule).state === 'resume' ? 0 : daysBetween(today, opens);
}

/**
 * True when a try at a section's test is there to take today: the test has opened, the card
 * isn't mastered, and the day's try isn't used. A section with no test never has one. The caller says the section's card is won.
 */
export function testFree(events: readonly ProgressEvent[], section: SectionOutline, today: LocalDate, rule: TestRule = POLICY.test): boolean {
  if (section.test === false || masteredSection(events, section, today, rule) || testWaits(events, section, today, rule) > 0) return false;
  return testStatus(events, section.id, today, rule).state !== 'used';
}

/** True once any try at the section's test has passed. The card stays mastered. */
export function mastered(events: readonly ProgressEvent[], section: SectionId, today: LocalDate, rule: TestRule = POLICY.test): boolean {
  return testTries(events, section, today, rule).some((item) => item.verdict === 'passed');
}

/** True once the section's card is mastered: its own test passed, or the test of a section it replaces whole. */
export function masteredSection(events: readonly ProgressEvent[], section: SectionOutline, today: LocalDate, rule: TestRule = POLICY.test): boolean {
  return [section.id, ...wholeFrom(section)].some((id) => mastered(events, id, today, rule));
}

/**
 * Whether the try a screen has open may take its next answer. `answered` is how many the
 * screen knows of. It may not once its day is over, once another tab has begun or ended
 * the day's try, or when another tab has answered in this same try.
 */
export function mayAnswer(events: readonly ProgressEvent[], section: SectionId, runId: RunId, today: LocalDate, answered: number, rule: TestRule = POLICY.test): boolean {
  if (mastered(events, section, today, rule)) return false;
  const status = testStatus(events, section, today, rule);
  if (status.state === 'ready') return answered === 0;
  return status.state === 'resume' && status.try.runId === runId && status.try.answered === answered;
}

/** One question of a try: whether it was right, in the order answered. */
export interface TryAnswer {
  readonly questionId: QuestionId;
  readonly correct: boolean;
}

/** The answers that count toward a try: the ones given on its own day, in order. */
export function tryAnswers(events: readonly ProgressEvent[], one: Pick<TestTry, 'runId' | 'day'>): readonly TryAnswer[] {
  return counted(answersIn(events).filter((answer) => answer.run.id === one.runId && answer.day === one.day)).map(({ questionId, correct }) => ({ questionId, correct }));
}

/** The questions missed in a section's latest try, for its practice lesson. Empty with no try, and once the card is mastered. */
export function lastMissed(events: readonly ProgressEvent[], section: SectionId, today: LocalDate, rule: TestRule = POLICY.test): readonly QuestionId[] {
  if (mastered(events, section, today, rule)) return [];
  const last = testTries(events, section, today, rule).at(-1);
  return last ? tryAnswers(events, last).filter((answer) => !answer.correct).map((answer) => answer.questionId) : [];
}
