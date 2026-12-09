/**
 * The lesson, as a screen the host can mount. It finds the learner's lesson, opens or
 * picks up its run, hands the screen its questions, and writes what happens to the log.
 */
import type { Dispose, Mount } from '../core/controller';
import { newId } from '../core/events';
import type { Handoff } from '../core/handoff';
import type { Run } from '../core/events';
import type { CourseSpec, SectionSpec } from '../engine/course';
import { nextLesson } from '../progress/path';
import { keepsTheDay } from '../progress/streak';
import type { AppRoute, LessonRoute } from '../shell/routes';
import { PICKED_LOOK, askFor } from './asks';
import type { Ask, LessonLook, TeachSpec } from './asks';
import type { Finished } from './next';
import { openRun } from './run';
import { lessonScreen } from './screen';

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
  /** Sends a learner's report about a question. With none, the sheet has no flag. */
  readonly report?: (ask: Ask, text: string) => void;
  /** Where the lesson says it was finished, for the pages after it. */
  readonly finished?: Handoff<Finished>;
}

const HOME = { name: 'home' } as const;

export function lessonMount({ course, samples, report, finished }: LessonMountOptions): Mount<LessonRoute, AppRoute> {
  return (el, ctx) => {
    // Only a mount that drew the lesson takes its class off. A mount that only sends the
    // learner on returns before drawing, and the host may dispose it after the next one drew.
    const dispose: Dispose = () => el.classList.remove('lift');
    const passOn: Dispose = () => {};
    const home = () => ctx.nav.go(HOME, { replace: true });
    const params = ctx.route.params ?? {};

    const sample = params.sample !== undefined ? (samples?.(params.sample) ?? null) : null;
    if (sample) {
      lessonScreen(el, ctx, {
        ...(sample.teach ? { teach: sample.teach } : {}),
        asks: sample.asks, look: sample.look, again: sample.again,
        onDone: home, onClose: home,
        ...(sample.report ? { report: () => {} } : {}),
      });
      return dispose;
    }

    const events = ctx.store.events(course.id);
    const section: SectionSpec | undefined = params.section !== undefined ? course.sections.find((item) => item.id === params.section) : course.sections.find((item) => nextLesson(events, item) !== null);
    const lessonId = params.lesson ?? (section ? nextLesson(events, section) : null);
    const spec = section?.lessons.find((item) => item.id === lessonId);
    // A checkpoint has its own screen, which a later step builds. Until then it is not offered.
    if (!section || !spec || spec.kind !== 'lesson') {
      home();
      return passOn;
    }
    // The run's ID goes in the address, so a reload picks this sitting back up.
    if (params.run === undefined) {
      ctx.nav.go({ name: 'lesson', params: { section: section.id, lesson: spec.id, run: newId() } }, { replace: true });
      return passOn;
    }
    const run: Run = { kind: 'lesson', id: params.run, section: section.id, lesson: spec.id };
    const opened = openRun(events, section, spec.id, run.id, ctx.store.today());
    if (opened.ended) {
      home();
      return passOn;
    }
    const asks = opened.items.map(askFor);
    lessonScreen(el, ctx, {
      ...(spec.teach ? { teach: spec.teach } : {}),
      asks, look: PICKED_LOOK, again: true, resume: opened.answers, started: opened.started,
      onStart: () => {
        if (opened.toSave) ctx.store.record(course.id, { type: 'start', run, questions: opened.toSave });
      },
      onAnswer: (ask, correct) => {
        if (ask.id !== null) ctx.store.record(course.id, { type: 'answer', run, questionId: ask.id, correct });
      },
      onDone: () => {
        const before = ctx.store.events(course.id);
        const ended = ctx.store.record(course.id, { type: 'end', run, result: 'completed' });
        const firstToday = keepsTheDay(before, ended);
        finished?.leave({ run: run.id, firstToday });
        ctx.nav.go({ name: 'lesson-end', params: firstToday ? { run: run.id, day: 'first' } : { run: run.id } }, { replace: true });
      },
      onClose: home,
      ...(report ? { report } : {}),
    });
    return dispose;
  };
}
