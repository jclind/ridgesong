/**
 * A section's mastery test and its practice lesson, as screens the host can mount. The
 * card of a section with every lesson done is where they start, and where they lead back.
 *
 * A try is used as its first question is answered, and settled as the answer that decides
 * it is saved. So the log alone says where a test stands, and every page here asks it: a
 * reload, Back, a second tab, or an address from yesterday lands on the page that's true now.
 */
import type { Ctx, Dispose, Mount } from '../core/controller';
import { daysBetween } from '../core/day';
import type { LocalDate } from '../core/day';
import { newId } from '../core/events';
import type { ProgressEvent, Run, RunId } from '../core/events';
import type { Handoff } from '../core/handoff';
import { everyEvent } from '../engine/course';
import type { CourseSpec, SectionSpec } from '../engine/course';
import { buildPractice, buildTest } from '../engine/mastery';
import { isHeardId, questionById } from '../engine/questions';
import { PICKED_LOOK, TEST_LOOK, askFor } from '../lesson/asks';
import type { Ask } from '../lesson/asks';
import type { Finished } from '../lesson/next';
import { openList } from '../lesson/run';
import type { OpenedRun } from '../lesson/run';
import { lessonScreen } from '../lesson/screen';
import { lastMissed, masteredSection, mayAnswer, testStatus, testWaits, testTries, testTry, tryAnswers } from '../progress/mastery';
import { lessonsDone } from '../progress/path';
import { POLICY } from '../progress/policy';
import { keepsTheDay } from '../progress/streak';
import { moveToSongbook } from '../shell/carry';
import { HOME } from '../shell/routes';
import type { AppRoute, PracticeRoute, TestEndRoute, TestRoute } from '../shell/routes';
import { introPage } from './intro';
import { missPage } from './miss';
import { passPage } from './pass';

/** A test that just ended on the screen, left for the page after it. Without it that page stands still. */
export interface TestEnded {
  readonly run: RunId;
}

export interface MasteryOptions {
  readonly course: CourseSpec;
  /** What a test leaves as it ends. */
  readonly tested: Handoff<TestEnded>;
  /** What a practice lesson leaves as it ends, as any lesson does. */
  readonly finished: Handoff<Finished>;
  /** Sends a learner's report about a question, and says whether it went. With none, the sheet has no flag. */
  readonly report?: (ask: Ask, text: string) => Promise<boolean> | undefined;
}

/** A button takes no tap this soon after its page opens, in ms. It's the second half of a double tap on the button before. */
const DOUBLE_TAP = 450;

const passOn: Dispose = () => {};
const card = (section: SectionSpec): AppRoute => ({ name: 'songbook', params: { section: section.id } });
const testOf = (section: SectionSpec, run?: RunId): AppRoute => ({ name: 'test', params: { section: section.id, ...(run === undefined ? {} : { run }) } });
const endOf = (run: RunId, streak?: RunId): AppRoute => ({ name: 'test-end', params: { run, ...(streak === undefined ? {} : { streak }) } });
const practiceOf = (section: SectionSpec, streak?: RunId): AppRoute => ({ name: 'practice', params: { section: section.id, ...(streak === undefined ? {} : { streak }) } });
/** The streak page a run still owes. */
const streakOf = (run: RunId): AppRoute => ({ name: 'lesson-end', params: { run, day: 'first', page: 'streak' } });

/** True when the test `streak` names still owes its streak page on `day`: its end is that day's only lesson so far. An address from another day, or one whose page a practice lesson already paid, owes nothing. */
function owedBy(events: readonly ProgressEvent[], streak: RunId | undefined, day: LocalDate): boolean {
  if (streak === undefined) return false;
  const ended = events.find((event) => event.type === 'end' && event.run.id === streak);
  return ended !== undefined && ended.day === day && keptTheDay(events, streak);
}

/** True when the run's `end` is the one that gave its day a lesson. */
function keptTheDay(events: readonly ProgressEvent[], run: RunId): boolean {
  const ended = events.find((event) => event.type === 'end' && event.run.id === run);
  return ended !== undefined && keepsTheDay(events.filter((event) => event.id !== ended.id), ended);
}

/** A section of the course with every lesson done, which is when its card can be mastered. A section with no test has nothing to take or to practice for. */
function finishedSection(events: readonly ProgressEvent[], course: CourseSpec, id: string | undefined): SectionSpec | null {
  const section = course.sections.find((item) => item.id === id);
  return section && section.test !== false && lessonsDone(events, section).size === section.lessons.length ? section : null;
}

/** Saves the result of a try today that its answers decided and that was closed before that was saved. */
function settle({ store }: Pick<Ctx, 'store'>, course: CourseSpec, section: SectionSpec): void {
  for (const one of testTries(store.events(course.id), section.id, store.today(), POLICY.test, isHeardId)) {
    if (one.day !== store.today() || one.recorded || one.verdict === 'open') continue;
    store.record(course.id, { type: 'end', run: { kind: 'test', id: one.runId, section: section.id }, result: one.verdict });
  }
}

/** A key held down from the page before presses nothing, and neither does the second half of a double tap. */
function guardArrival(el: HTMLElement, { clock, signal }: Pick<Ctx, 'clock' | 'signal'>): void {
  const opened = clock.elapsed();
  const drop = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  el.addEventListener('keydown', (event) => {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) drop(event);
  }, { capture: true, signal });
  el.addEventListener('click', (event) => {
    if (clock.elapsed() - opened < DOUBLE_TAP) drop(event);
  }, { capture: true, signal });
}

/** A run's questions as the lesson's screen asks them. */
const asksOf = (opened: OpenedRun, section: SectionSpec, course: CourseSpec) => opened.items.map((item) => askFor(item, { section, course }));

export function testMount({ course, tested, report }: MasteryOptions): Mount<TestRoute, AppRoute> {
  return (el, ctx) => {
    const log = () => ctx.store.events(course.id);
    const today = () => ctx.store.today();
    const go = (to: AppRoute) => ctx.nav.go(to, { replace: true });
    /** The run itself, when its end gave the day a lesson, so the end page still leads to the streak page. */
    const owes = (id: RunId) => (keptTheDay(everyEvent(ctx.store, course), id) ? id : undefined);
    const { section: id, run: runId } = ctx.route.params ?? {};
    const section = finishedSection(log(), course, id);
    if (section) settle(ctx, course, section);
    const to = !section ? HOME : whereNow(section, runId);
    if (!section || to) {
      if (to) go(to);
      return passOn;
    }

    /** The page a learner with this address belongs on, or `null` for this one. */
    function whereNow(of: SectionSpec, open: RunId | undefined): AppRoute | null {
      const mine = open === undefined ? null : testTry(log(), of.id, open, today());
      // A try that's over has its own page, whatever day it was on.
      // A miss page still owes the streak page, through its X and its practice lesson. A pass plays once, so an address back to it is the card.
      if (mine && mine.verdict !== 'open') return endOf(mine.runId, mine.verdict === 'failed' ? owes(mine.runId) : undefined);
      if (masteredSection(log(), of, today())) return card(of);
      // The test opens some days after the checkpoint. Until then the card is where to wait, and to practice.
      if (testWaits(log(), of, today()) > 0) return card(of);
      const status = testStatus(log(), of.id, today());
      if (status.state === 'used') return endOf(status.try.runId, owes(status.try.runId));
      if (status.state === 'resume' && status.try.runId !== open) return testOf(of, status.try.runId);
      return null;
    }

    if (runId === undefined) {
      guardArrival(el, ctx);
      introPage(el, section, { songbook: ctx.nav.href(card(section)), practice: ctx.nav.href(practiceOf(section)) });
      el.addEventListener('click', (event) => {
        if (!(event.target instanceof Element) || !event.target.closest('#start')) return;
        // Inside the tap, so a question heard by ear is heard.
        ctx.sound.wake();
        go(testOf(section, newId()));
      }, { signal: ctx.signal });
      return passOn;
    }

    const run: Run = { kind: 'test', id: runId, section: section.id };
    const opened = openList(log(), run.id, () => buildTest(section, run.id, POLICY.test.questions, POLICY.test.byEar));
    let answered = opened.answers.size;
    const over = () => {
      const now = testTry(log(), section.id, run.id, today(), POLICY.test, isHeardId);
      return !now || now.verdict === 'open' ? null : now.verdict;
    };
    /** Whether this screen may save its next answer. When it may not, it goes where the learner now belongs. */
    const mayGoOn = () => {
      if (over() === null && mayAnswer(log(), section.id, run.id, today(), answered)) return true;
      // The same try, further on in another tab, opens again from where that one is.
      go(whereNow(section, run.id) ?? testOf(section));
      return false;
    };
    let ended = false;
    el.addEventListener('click', (event) => {
      if (ended || mayGoOn()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, { capture: true, signal: ctx.signal });

    const leave = () => {
      tested.leave({ run: run.id });
      // A test that was finished keeps the streak, so the day's first ends on the streak page, as a lesson does.
      go(endOf(run.id, owes(run.id)));
    };
    lessonScreen(el, ctx, {
      asks: asksOf(opened, section, course), look: TEST_LOOK, again: false, resume: opened.answers, started: opened.started,
      test: { misses: POLICY.test.missesToFail, over },
      onStart: () => {
        if (opened.toSave) ctx.store.record(course.id, { type: 'start', run, questions: opened.toSave });
      },
      onAnswer: (ask, correct, detail) => {
        if (ended || ask.id === null || !mayGoOn()) return;
        ctx.store.record(course.id, { type: 'answer', run, questionId: ask.id, correct, ...detail });
        answered += 1;
        settle(ctx, course, section);
        ended = over() !== null;
      },
      onDone: leave,
      onClose: () => (ended ? leave() : go(card(section))),
      ...(report ? { report } : {}),
    });
    return () => el.classList.remove('lift');
  };
}

export function testEndMount({ course, tested, finished }: MasteryOptions): Mount<TestEndRoute, AppRoute> {
  return (el, ctx) => {
    const log = () => ctx.store.events(course.id);
    const today = () => ctx.store.today();
    const go = (to: AppRoute) => ctx.nav.go(to, { replace: true });
    const { run = '', streak: owing } = ctx.route.params ?? {};
    // Owed only while the test's end is still the day's one lesson. Once a practice lesson has ended that day, it was paid.
    const streak = owing !== undefined && keptTheDay(everyEvent(ctx.store, course), owing) ? owing : undefined;
    const plays = tested.take()?.run === run;
    /** On to the streak page this test owes, which plays once it is reached from here. */
    const toStreak = (owed: RunId) => {
      finished.leave({ run: owed, firstToday: true });
      go(streakOf(owed));
    };
    const spot = log().find((event) => event.run.id === run && event.run.kind === 'test')?.run;
    const section = finishedSection(log(), course, spot?.kind === 'test' ? spot.section : undefined);
    if (section) settle(ctx, course, section);
    const one = section ? testTry(log(), section.id, run, today()) : null;
    if (!section || !one) {
      go(section ? card(section) : HOME);
      return passOn;
    }
    // The celebration plays once. After it, and after a miss from long ago, the card says how things stand.
    const stale = daysBetween(one.day, today()) > 1;
    // Reloaded before the way on was taken, a pass still owes its streak page, drawn at rest.
    if (one.verdict === 'passed' && !plays && streak !== undefined && !stale) {
      go(streakOf(streak));
      return passOn;
    }
    if (one.verdict === 'open' || stale || (one.verdict === 'passed' && !plays)) {
      go(one.verdict === 'open' && one.day === today() ? testOf(section, run) : card(section));
      return passOn;
    }
    guardArrival(el, ctx);
    const answers = tryAnswers(log(), one);
    if (one.verdict === 'passed') {
      passPage(el, ctx, { section, right: one.answered - one.misses, total: one.answered, ...(streak === undefined ? {} : { goes: 'Continue' }), onLeave: () => {
        // The card waits in the songbook, gold, while the streak page takes its notes home.
        if (streak !== undefined) return toStreak(streak);
        const open = () => go(card(section));
        const held = el.querySelector<HTMLElement>('.songcard14');
        if (held) moveToSongbook(el, held, open);
        else open();
      } });
      return () => el.classList.remove('dimmed48');
    }
    const start = log().find((event) => event.type === 'start' && event.run.id === run);
    const asked = start?.type === 'start' ? start.questions.map(({ id }) => id) : answers.map(({ questionId }) => questionId);
    missPage(el, ctx, {
      questions: asked.flatMap((id) => questionById(id) ?? []), answers, plays,
      // A streak still owed comes on the way out, as after a checkpoint that failed. The practice lesson carries it to its own end.
      songbook: ctx.nav.href(streak === undefined ? card(section) : streakOf(streak)), practice: ctx.nav.href(practiceOf(section, streak)), test: ctx.nav.href(testOf(section)),
      // A try from before the test had a day to open on can sit inside the wait. Then the practice lesson is the way on.
      ready: () => !masteredSection(log(), section, today()) && testStatus(log(), section.id, today()).state !== 'used' && testWaits(log(), section, today()) === 0,
    });
    const close = el.querySelector('#close');
    if (streak !== undefined && close) {
      // The way out is the streak page, and home after it.
      close.setAttribute('aria-label', 'Close');
      close.addEventListener('click', (event) => {
        event.preventDefault();
        toStreak(streak);
      }, { signal: ctx.signal });
    }
    return passOn;
  };
}

export function practiceMount({ course, finished, report }: MasteryOptions): Mount<PracticeRoute, AppRoute> {
  return (el, ctx) => {
    const log = () => ctx.store.events(course.id);
    const go = (to: AppRoute) => ctx.nav.go(to, { replace: true });
    const { section: id, run: runId, streak } = ctx.route.params ?? {};
    const section = finishedSection(log(), course, id);
    if (!section || log().some((event) => event.type === 'end' && event.run.id === runId)) {
      go(section ? card(section) : HOME);
      return passOn;
    }
    // The run's ID goes in the address, so a reload picks this sitting back up.
    if (runId === undefined) {
      go({ name: 'practice', params: { section: section.id, run: newId(), ...(streak === undefined ? {} : { streak }) } });
      return passOn;
    }
    const run: Run = { kind: 'practice', id: runId, section: section.id };
    const opened = openList(log(), run.id, () => buildPractice(section, run.id, lastMissed(log(), section.id, ctx.store.today()).flatMap((missed) => questionById(missed) ?? [])));
    lessonScreen(el, ctx, {
      asks: asksOf(opened, section, course), look: PICKED_LOOK, again: true, resume: opened.answers, started: opened.started,
      onStart: () => {
        if (opened.toSave) ctx.store.record(course.id, { type: 'start', run, questions: opened.toSave });
      },
      onAnswer: (ask, correct, detail) => {
        if (ask.id !== null) ctx.store.record(course.id, { type: 'answer', run, questionId: ask.id, correct, ...detail });
      },
      onDone: () => {
        const before = everyEvent(ctx.store, course);
        const ended = ctx.store.record(course.id, { type: 'end', run, result: 'completed' });
        // A test that failed earlier today and gave the day its lesson still owes the streak page, and it comes here, after the stats.
        const firstToday = keepsTheDay(before, ended) || owedBy(before, streak, ended.day);
        finished.leave({ run: run.id, firstToday });
        go({ name: 'lesson-end', params: firstToday ? { run: run.id, day: 'first' } : { run: run.id } });
      },
      onClose: () => {
        if (streak === undefined) return go(card(section));
        finished.leave({ run: streak, firstToday: true });
        go(streakOf(streak));
      },
      ...(report ? { report } : {}),
    });
    return () => el.classList.remove('lift');
  };
}
