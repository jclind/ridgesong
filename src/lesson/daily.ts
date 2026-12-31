/**
 * The daily review, as a screen the host can mount. It is what there is to play once the
 * course has no lesson left, so a day can still have its lesson. Ten questions from what
 * the course has taught, asked and saved as any lesson's are.
 */
import type { Mount } from '../core/controller';
import { newId } from '../core/events';
import type { Run } from '../core/events';
import type { Handoff } from '../core/handoff';
import { everyEvent, sectionsBefore } from '../engine/course';
import type { CourseSpec } from '../engine/course';
import { buildDailyReview } from '../engine/lesson';
import type { LessonItem } from '../engine/lesson';
import { inputsForRun } from '../engine/review';
import { eventsForReview } from '../progress/checkpoint';
import { reviewOffered } from '../progress/path';
import { keepsTheDay } from '../progress/streak';
import { HOME } from '../shell/routes';
import type { AppRoute, ReviewRoute } from '../shell/routes';
import { PICKED_LOOK, askFor, keyName } from './asks';
import type { Ask } from './asks';
import { sectionNow } from './next';
import type { Finished } from './next';
import { openList } from './run';
import { lessonScreen } from './screen';

export interface ReviewOptions {
  readonly course: CourseSpec;
  readonly finished: Handoff<Finished>;
  /** Sends a learner's report about a question, and says whether it went. With none, the sheet has no flag. */
  readonly report?: (ask: Ask, text: string) => Promise<boolean> | undefined;
}

export function reviewMount({ course, finished, report }: ReviewOptions): Mount<ReviewRoute, AppRoute> {
  return (el, ctx) => {
    const log = () => ctx.store.events(course.id);
    const go = (to: AppRoute) => ctx.nav.go(to, { replace: true });
    const { run: runId, course: named } = ctx.route.params ?? {};
    if (!reviewOffered(log(), course.sections) || log().some((event) => event.type === 'end' && event.run.id === runId)) {
      go(HOME);
      return () => {};
    }
    // The run's ID goes in the address, so a reload picks this sitting back up.
    if (runId === undefined) {
      go({ name: 'review', params: { run: newId(), ...(named === undefined ? {} : { course: named }) } });
      return () => {};
    }
    const run: Run = { kind: 'review', id: runId };
    const section = sectionNow(log(), course);
    const opened = openList(log(), run.id, () => {
      const inputs = inputsForRun(eventsForReview(log()), run.id, ctx.store.today());
      return buildDailyReview(section, inputs.answers, inputs.today, run.id, sectionsBefore(course, section)).items;
    });
    // Every question here comes back from a lesson, so none has the label that says so.
    const asked = (item: LessonItem) => {
      const { question } = item;
      const about = question.kind === 'tuneChord' ? course.sections.find(({ tune }) => tune.id === question.tune) : undefined;
      // Any other question gets the section the learner is in, whose keys are the ones a chord can be right for by mistake.
      const ask = askFor({ ...item, review: false }, { section: about ?? section, course });
      // The section is finished, so its tune is no secret, and nothing else here says which one this is.
      return about ? { ...ask, text: ask.text.replace(/\?$/, ` in ${about.tune.title}?`) } : ask;
    };
    lessonScreen(el, ctx, {
      asks: opened.items.map(asked), look: PICKED_LOOK, again: true, resume: opened.answers, started: opened.started, from: keyName(section.key),
      onStart: () => {
        if (opened.toSave) ctx.store.record(course.id, { type: 'start', run, questions: opened.toSave });
      },
      onAnswer: (ask, correct, detail) => {
        if (ask.id !== null) ctx.store.record(course.id, { type: 'answer', run, questionId: ask.id, correct, ...detail });
      },
      onDone: () => {
        const before = everyEvent(ctx.store, course);
        const ended = ctx.store.record(course.id, { type: 'end', run, result: 'completed' });
        const firstToday = keepsTheDay(before, ended);
        finished.leave({ run: run.id, firstToday });
        go({ name: 'lesson-end', params: firstToday ? { run: run.id, day: 'first' } : { run: run.id } });
      },
      onClose: () => go(HOME),
      ...(report ? { report } : {}),
    });
    return () => el.classList.remove('lift');
  };
}
