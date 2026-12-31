/**
 * The first visit: the opening page, a keyboard to try, a few questions, three keys that
 * start a tune, and the tune's card. Each page is its own mount, and the log says which one the learner is on. Nothing
 * about the place is kept anywhere else, so a reload lands where it left off, and a visit
 * that is over always lands on home. The opening page and the keyboard are one place to
 * the log, as neither saves anything, and a reload of either opens on the first.
 */
import type { Dispose, Mount } from '../core/controller';
import { newId } from '../core/events';
import type { Run } from '../core/events';
import { createHandoff } from '../core/handoff';
import type { Handoff } from '../core/handoff';
import type { QuestionId } from '../core/question-id';
import { tryProgress } from '../core/storage';
import { everyEvent } from '../engine/course';
import type { CourseSpec } from '../engine/course';
import { PICKED_LOOK } from '../lesson/asks';
import type { Ask } from '../lesson/asks';
import type { Finished } from '../lesson/next';
import { lessonScreen } from '../lesson/screen';
import type { AnswerDetail } from '../lesson/screen';
import { firstVisitOver } from '../progress/path';
import { dropInTab } from '../shell/carry';
import { HOME } from '../shell/routes';
import type { AppRoute, FirstRoute } from '../shell/routes';
import { slideOn } from '../shell/slide';
import { cardPage } from './card';
import { helloPage } from './hello';
import { openingPage } from './opening';
import { firstVisit, nameTuneId, startTuneId, warmupAsks, warmupList } from './place';
import type { Page } from './place';
import { tunePage } from './tune';

export interface FirstOptions {
  readonly course: CourseSpec;
  /** Words left by Settings after an erase. */
  readonly said?: Handoff<string>;
  /** Sends a learner's report about a question, and says whether it went. With none, the sheet has no flag. */
  readonly report?: (ask: Ask, text: string) => Promise<boolean> | undefined;
  /** Where Finish leaves word for the card, which plays only then. Left out, the first visit keeps its own. */
  readonly finished?: Handoff<true>;
  /** Where Get started leaves word for the keyboard, which shows only then. Left out, the first visit keeps its own. */
  readonly begun?: Handoff<true>;
  /** Where the last Continue leaves word for home, which plays the visit's end only then. */
  readonly over?: Handoff<Finished>;
}

type Shown = Page | 'opening';
const routeTo = (page: Shown): FirstRoute => (page === 'opening' ? { name: 'first' } : { name: 'first', params: { page } });

export function firstMount({ course, report, finished = createHandoff<true>(), begun = createHandoff<true>(), over, said }: FirstOptions): Mount<FirstRoute, AppRoute> {
  return (el, ctx): Dispose => {
    const { store } = ctx;
    const passOn: Dispose = () => {};
    // Every move replaces the one before, so Back never steps through a visit again.
    const home = () => ctx.nav.go(HOME, { replace: true });
    const { warmup } = course;
    if (!warmup) {
      home();
      return passOn;
    }
    const visit = () => firstVisit(store.events(course.id), warmup);
    const go = () => {
      const { page } = visit();
      if (page === null) home();
      else ctx.nav.go(routeTo(page === 'hello' ? 'opening' : page), { replace: true });
    };
    /** On to the next page, from a tap. */
    const onward = () => slideOn(el, ctx.clock, go);
    const { page: place, run, answers, guessedWrong } = visit();
    const page: Shown | null = place === 'hello' && begun.take() === null ? 'opening' : place;
    if (page === null || page !== (ctx.route.params?.page ?? 'opening')) {
      go();
      return passOn;
    }

    // A key held down presses a button once, and never the one on the page after it.
    el.addEventListener('keydown', (event) => {
      if (!event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      event.stopPropagation();
    }, { capture: true, signal: ctx.signal });

    // A visit finished in another tab is over in this one too.
    let claimed = false;
    const unsubscribe = store.subscribe(() => {
      if (!claimed && firstVisitOver(everyEvent(store, course))) home();
    });
    const dispose: Dispose = () => {
      unsubscribe();
      el.classList.remove('lift', 'waking61');
    };
    const answer = (questionId: QuestionId, correct: boolean, detail: Partial<AnswerDetail> = {}) => {
      if (run) store.record(course.id, { type: 'answer', run, questionId, correct, ...detail });
    };

    switch (page) {
      case 'opening': {
        const arrived = said?.take();
        if (arrived) ctx.live.say(arrived);
        openingPage(el, ctx, () => {
          // Another tab may have started the visit while this one sat here.
          if (visit().page !== 'hello') return go();
          begun.leave(true);
          slideOn(el, ctx.clock, () => ctx.nav.go(routeTo('hello'), { replace: true }));
        });
        break;
      }
      case 'hello':
        helloPage(el, ctx, () => tryProgress(() => {
          // Another tab may have started the visit while this one sat here.
          if (visit().page === 'hello') {
            const started: Run = { kind: 'warmup', id: newId() };
            store.record(course.id, { type: 'start', run: started, questions: warmupList(warmup) });
          }
          onward();
        }));
        break;
      case 'questions':
        lessonScreen(el, ctx, {
          asks: warmupAsks(warmup), look: PICKED_LOOK, again: true, resume: answers, started: true,
          onAnswer: (ask, correct, detail) => {
            if (ask.id !== null) answer(ask.id, correct, detail);
          },
          onDone: onward,
          ...(report ? { report } : {}),
        });
        break;
      case 'tune':
        tunePage(el, ctx, warmup.tune, () => {
          tryProgress(() => {
            answer(startTuneId(warmup.tune), true);
            finished.leave(true);
            onward();
          });
        });
        break;
      case 'card':
        cardPage(el, ctx, {
          tune: warmup.tune, plays: finished.take() === true, guessedWrong,
          onGuess: (right, name) => {
            claimed = right;
            answer(nameTuneId(warmup.tune), right, { given: { label: name } });
            if (right && run) store.record(course.id, { type: 'end', run, result: 'completed' });
          },
          onDone: () => {
            if (run) over?.leave({ run: run.id, firstToday: false });
            const slide = () => slideOn(el, ctx.clock, home);
            const card = el.querySelector<HTMLElement>('.songcard14');
            if (card) dropInTab(el, card, slide);
            else slide();
          },
        });
        break;
    }
    return dispose;
  };
}
