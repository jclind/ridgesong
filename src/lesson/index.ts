/**
 * The lesson, as a screen the host can mount. It finds the learner's lesson, opens or
 * picks up its run, hands the screen its questions, and writes what happens to the log. A
 * checkpoint is a lesson with its own way of ending.
 */
import type { Dispose, Mount } from '../core/controller';
import { newId } from '../core/events';
import type { Handoff } from '../core/handoff';
import type { ProgressEvent, Run, RunEndEvent, RunId } from '../core/events';
import { everyEvent, sectionsBefore } from '../engine/course';
import type { CourseSpec, SectionSpec } from '../engine/course';
import { isHeardId } from '../engine/questions';
import { checkpointScore, checkpointVerdict } from '../progress/checkpoint';
import { nextLesson } from '../progress/path';
import { POLICY } from '../progress/policy';
import { keepsTheDay } from '../progress/streak';
import { stillness } from '../shell/parts';
import type { AppRoute, LessonRoute } from '../shell/routes';
import { PICKED_LOOK, askFor, keyName } from './asks';
import type { Ask, LessonLook, TeachSpec } from './asks';
import type { Finished, TryEnded } from './next';
import { openRun } from './run';
import { lessonScreen } from './screen';
import type { AnswerDetail } from './screen';

/** A fixed lesson that is never saved, for the checks that compare the screen with its design. */
export interface SampleLesson {
  readonly teach?: TeachSpec;
  readonly asks: readonly Ask[];
  readonly look: LessonLook;
  readonly again: boolean;
  /** True when the sample's sheets carry the report flag. A sample's report goes nowhere. */
  readonly report: boolean;
}

export interface LessonMountOptions {
  readonly course: CourseSpec;
  /** Sample lessons by name. A production build passes none. */
  readonly samples?: (name: string) => SampleLesson | null;
  /** Sends a learner's report about a question, and says whether it went. With none, the sheet has no flag. */
  readonly report?: (ask: Ask, text: string) => Promise<boolean> | undefined;
  /** Where the lesson says it was finished, for the pages after it. */
  readonly finished?: Handoff<Finished>;
  /** Where a checkpoint says it just ended, for the page after it, which plays only then. */
  readonly tried?: Handoff<TryEnded>;
}

const HOME = { name: 'home' } as const;
/** How long the last question of a passed checkpoint takes to leave, in ms. */
const LEAVE = 200;

export function lessonMount({ course, samples, report, finished, tried }: LessonMountOptions): Mount<LessonRoute, AppRoute> {
  return (el, ctx) => {
    // Only a mount that drew the lesson takes its class off. A mount that only sends the
    // learner on returns before drawing, and the host may dispose it after the next one drew.
    const dispose: Dispose = () => el.classList.remove('lift', 'leave58b');
    const passOn: Dispose = () => {};
    const home = () => ctx.nav.go(HOME, { replace: true });
    /** Leaves the page after a checkpoint the bar's place and a copy of the question. */
    const leaveNote = (screen: HTMLElement, id: RunId) => {
      const bar = screen.querySelector('.fill60')?.getBoundingClientRect();
      if (!bar) return;
      const corner = screen.getBoundingClientRect();
      const question = screen.cloneNode(true) as HTMLElement;
      question.removeAttribute('id');
      // Nothing finds its own button by a name the copy also has.
      for (const named of question.querySelectorAll('[id]')) named.removeAttribute('id');
      tried?.leave({ run: id, bar: { x: bar.left - corner.left, y: bar.top - corner.top, width: bar.width }, question });
    };
    const params = ctx.route.params ?? {};

    const sample = params.sample !== undefined ? (samples?.(params.sample) ?? null) : null;
    if (sample) {
      lessonScreen(el, ctx, {
        ...(sample.teach ? { teach: sample.teach } : {}),
        asks: sample.asks, look: sample.look, again: sample.again,
        onDone: home, onClose: home,
        ...(sample.report ? { report: () => undefined } : {}),
      });
      return dispose;
    }

    const events = ctx.store.events(course.id);
    const section: SectionSpec | undefined = params.section !== undefined ? course.sections.find((item) => item.id === params.section) : course.sections.find((item) => nextLesson(events, item) !== null);
    const lessonId = params.lesson ?? (section ? nextLesson(events, section) : null);
    const spec = section?.lessons.find((item) => item.id === lessonId);
    if (!section || !spec) {
      home();
      return passOn;
    }
    // The run's ID goes in the address, so a reload picks this sitting back up.
    if (params.run === undefined) {
      ctx.nav.go({ name: 'lesson', params: { section: section.id, lesson: spec.id, run: newId(), ...(params.streak === undefined ? {} : { streak: params.streak }) } }, { replace: true });
      return passOn;
    }
    const run: Run = { kind: spec.kind, id: params.run, section: section.id, lesson: spec.id };
    const log = () => ctx.store.events(course.id);
    const isEnd = (event: ProgressEvent): event is RunEndEvent => event.type === 'end' && event.run.id === run.id;
    const opened = openRun(events, section, spec.id, run.id, ctx.store.today(), sectionsBefore(course, section));
    // The section's keys are what a chord can be right for by mistake. A lesson asks nothing about the tune.
    const asks = opened.items.map((item) => askFor(item, { section, course }));
    const basics = {
      ...(spec.teach ? { teach: spec.teach } : {}),
      asks, look: PICKED_LOOK, resume: opened.answers, started: opened.started, from: keyName(section.key),
      onStart: () => {
        if (opened.toSave) ctx.store.record(course.id, { type: 'start', run, questions: opened.toSave });
      },
      ...(report ? { report } : {}),
    };
    const answered = (ask: Ask, correct: boolean, detail: AnswerDetail) => {
      if (ask.id !== null) ctx.store.record(course.id, { type: 'answer', run, questionId: ask.id, correct, ...detail });
    };

    if (run.kind === 'checkpoint') {
      // A try ends the moment its last answer is settled, so a tab closed on that answer loses nothing.
      const settle = () => {
        const { complete, passed } = checkpointVerdict(checkpointScore(log(), run.id, isHeardId));
        if (complete && !log().some(isEnd)) ctx.store.record(course.id, { type: 'end', run, result: passed ? 'passed' : 'failed' });
      };
      const over = () => {
        const ended = log().find(isEnd);
        return ended === undefined ? null : ended.result === 'failed' ? 'failed' : 'passed';
      };
      const pages = (): AppRoute => {
        const ended = log().find(isEnd);
        // Still this run's day if no other run gave the day a lesson.
        const first = ended !== undefined && keepsTheDay(everyEvent(ctx.store, course).filter((event) => event.id !== ended.id), ended);
        const streak = first ? run.id : params.streak;
        return { name: 'checkpoint-end', params: { run: run.id, ...(streak === undefined ? {} : { streak }) } };
      };
      settle();
      if (over()) {
        ctx.nav.go(pages(), { replace: true });
        return passOn;
      }
      const goOn = () => {
        leaveNote(el, run.id);
        // Lanterns begins once the question has gone. The climb takes the question with it.
        if (over() !== 'passed' || stillness(el.ownerDocument)()) return ctx.nav.go(pages(), { replace: true });
        if (el.classList.contains('leave58b')) return;
        el.classList.add('leave58b');
        ctx.clock.after(LEAVE, () => ctx.nav.go(pages(), { replace: true }));
      };
      lessonScreen(el, ctx, {
        ...basics,
        again: false,
        checkpoint: { goal: POLICY.checkpoint.right, over },
        onAnswer: (ask, correct, detail) => {
          // Another tab may have ended this try already.
          if (over()) return;
          answered(ask, correct, detail);
          settle();
        },
        onDone: goOn,
        // Once the try is over there is no closing it, only going on.
        onClose: () => {
          if (over()) goOn();
          else if (params.streak === undefined) home();
          else {
            // The streak page an earlier try still owes.
            finished?.leave({ run: params.streak, firstToday: true });
            ctx.nav.go({ name: 'lesson-end', params: { run: params.streak, day: 'first', page: 'streak' } }, { replace: true });
          }
        },
      });
      return dispose;
    }

    if (opened.ended) {
      home();
      return passOn;
    }
    lessonScreen(el, ctx, {
      ...basics,
      again: true,
      onAnswer: answered,
      onDone: () => {
        const before = everyEvent(ctx.store, course);
        const ended = ctx.store.record(course.id, { type: 'end', run, result: 'completed' });
        const firstToday = keepsTheDay(before, ended);
        finished?.leave({ run: run.id, firstToday });
        ctx.nav.go({ name: 'lesson-end', params: firstToday ? { run: run.id, day: 'first' } : { run: run.id } }, { replace: true });
      },
      onClose: home,
    });
    return dispose;
  };
}
